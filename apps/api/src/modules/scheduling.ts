import { Router } from 'express';
import crypto from 'node:crypto';
import type { AppDatabase, SqlParam } from '../db/database.ts';
import { withTransaction } from '../db/database.ts';
import { recordAudit } from '../lib/audit.ts';
import { createNotification, dispatchMultiChannelNotification, type NotificationRuntimeConfig } from '../lib/notifications.ts';
import { asyncRoute, authenticateSession, requirePermission, type AuthedRequest } from '../middleware/security.ts';
import {
  AppointmentStatus,
  createAppointmentSchema,
  FinancialEntryStatus,
  FinancialEntryType,
  NotificationEventType,
  updateAppointmentStatusSchema,
  UserRole,
} from '../../../../packages/shared/src/index.ts';

interface AppointmentRow {
  id: string;
  tenant_id: string;
  room_id: string | null;
  professional_id: string;
  patient_id: string;
  start_at_utc: string;
  end_at_utc: string;
  status: string;
  check_in_at: string | null;
  check_in_by: string | null;
  queue_order: number | null;
  cancellation_reason: string | null;
  updated_at?: string | null;
  created_at?: string | null;
}

export function createSchedulingRouter(db: AppDatabase, notifCfg?: NotificationRuntimeConfig): Router {
  const router = Router();
  router.use(authenticateSession(db));

  router.get(
    '/appointments',
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      if (!auth.tenantId) return res.status(403).json({ error: 'Operação restrita à clínica.' });

      const { from, to, professionalId, unitId, roomId, status } = req.query;
      const conditions: string[] = ['a.tenant_id = ?'];
      const params: SqlParam[] = [auth.tenantId];

      if (auth.activeRole === UserRole.PATIENT) {
        if (!auth.patientId) return res.json({ appointments: [] });
        conditions.push('a.patient_id = ?');
        params.push(auth.patientId);
      } else if (auth.activeRole === UserRole.PROFESSIONAL) {
        if (!auth.professionalId) return res.json({ appointments: [] });
        conditions.push('a.professional_id = ?');
        params.push(auth.professionalId);
      }

      if (typeof from === 'string' && from) {
        conditions.push('a.start_at_utc >= ?');
        params.push(from);
      }
      if (typeof to === 'string' && to) {
        conditions.push('a.start_at_utc <= ?');
        params.push(to);
      }
      if (typeof professionalId === 'string' && professionalId && auth.activeRole !== UserRole.PROFESSIONAL) {
        conditions.push('a.professional_id = ?');
        params.push(professionalId);
      }
      if (typeof unitId === 'string' && unitId) {
        conditions.push('a.unit_id = ?');
        params.push(unitId);
      }
      if (typeof roomId === 'string' && roomId) {
        conditions.push('a.room_id = ?');
        params.push(roomId);
      }
      if (typeof status === 'string' && status) {
        conditions.push('a.status = ?');
        params.push(status);
      }

      const appointments = await db.queryAll<Record<string, unknown>>(
        `SELECT a.id, a.tenant_id AS "tenantId", a.unit_id AS "unitId", u.name AS "unitName",
                a.room_id AS "roomId", r.name AS "roomName",
                a.professional_id AS "professionalId", p.full_name AS "professionalName", p.specialty,
                p.council_type AS "councilType", p.council_number AS "councilNumber", p.avatar_url AS "professionalAvatar",
                a.patient_id AS "patientId", pt.full_name AS "patientName", pt.social_name AS "patientSocialName", pt.phone AS "patientPhone",
                a.service_id AS "serviceId", s.name AS "serviceName", s.duration_minutes AS "durationMinutes", s.price_cents AS "priceCents",
                a.start_at_utc AS "startAtUtc", a.end_at_utc AS "endAtUtc", a.status,
                a.is_walk_in AS "isWalkIn", a.recurrence_group_id AS "recurrenceGroupId",
                a.check_in_at AS "checkInAt", a.queue_order AS "queueOrder", a.notes_admin AS "notesAdmin",
                a.cancellation_reason AS "cancellationReason", a.created_at AS "createdAt",
                COALESCE(a.updated_at, a.created_at) AS "updatedAt"
         FROM appointments a
         JOIN clinic_units u ON u.id = a.unit_id
         LEFT JOIN clinic_rooms r ON r.id = a.room_id
         JOIN professionals p ON p.id = a.professional_id
         JOIN patients pt ON pt.id = a.patient_id
         JOIN services s ON s.id = a.service_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY a.start_at_utc ASC`,
        params
      );

      res.json({
        appointments: appointments.map((a) => ({
          ...a,
          isWalkIn: Boolean(a.isWalkIn),
        })),
      });
    })
  );

  router.post(
    '/appointments',
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      if (!auth.tenantId) return res.status(403).json({ error: 'Operação restrita à clínica.' });

      const parsed = createAppointmentSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Dados do agendamento inválidos.', details: parsed.error.flatten().fieldErrors });
      }
      const d = parsed.data;

      if (auth.activeRole === UserRole.PATIENT) {
        if (!auth.patientId || d.patientId !== auth.patientId) {
          return res.status(403).json({ error: 'Paciente só pode agendar consultas para si mesmo.' });
        }
        if (d.isWalkIn || d.recurrenceCount > 1) {
          return res.status(403).json({ error: 'Encaixe ou recorrência devem ser solicitados pela recepção.' });
        }
      } else if (![UserRole.CLINIC_MANAGER, UserRole.RECEPTION, UserRole.PROFESSIONAL].includes(auth.activeRole as never)) {
        return res.status(403).json({ error: 'Perfil sem permissão para criar agendamentos.' });
      }

      const service = await db.queryOne<{ id: string; name: string; duration_minutes: number; price_cents: number }>(
        'SELECT id, name, duration_minutes, price_cents FROM services WHERE id = ? AND tenant_id = ? AND active = 1',
        [d.serviceId, auth.tenantId]
      );
      if (!service) return res.status(404).json({ error: 'Serviço não encontrado nesta clínica.' });

      const prof = await db.queryOne<{ id: string; full_name: string; user_id: string; verification_status: string }>(
        'SELECT id, full_name, user_id, verification_status FROM professionals WHERE id = ? AND tenant_id = ? AND active = 1',
        [d.professionalId, auth.tenantId]
      );
      if (!prof || prof.verification_status !== 'VERIFIED') {
        return res.status(400).json({ error: 'Profissional indisponível ou ainda não verificado pela clínica.' });
      }

      const patient = await db.queryOne<{ id: string; full_name: string; user_id: string | null }>(
        'SELECT id, full_name, user_id FROM patients WHERE id = ? AND tenant_id = ? AND merged_into_patient_id IS NULL',
        [d.patientId, auth.tenantId]
      );
      if (!patient) return res.status(404).json({ error: 'Paciente não encontrado nesta clínica.' });

      const unit = await db.queryOne('SELECT id FROM clinic_units WHERE id = ? AND tenant_id = ?', [
        d.unitId,
        auth.tenantId,
      ]);
      if (!unit) return res.status(404).json({ error: 'Unidade não encontrada nesta clínica.' });

      if (d.roomId) {
        const room = await db.queryOne(
          'SELECT id FROM clinic_rooms WHERE id = ? AND tenant_id = ? AND unit_id = ?',
          [d.roomId, auth.tenantId, d.unitId]
        );
        if (!room) return res.status(404).json({ error: 'Sala não encontrada na unidade selecionada.' });
      }

      const baseStart = new Date(d.startAtUtc);
      const baseEnd = d.endAtUtc
        ? new Date(d.endAtUtc)
        : new Date(baseStart.getTime() + service.duration_minutes * 60_000);

      if (baseEnd <= baseStart) {
        return res.status(400).json({ error: 'Horário final deve ser posterior ao horário inicial.' });
      }

      const recurrenceGroupId = d.recurrenceCount > 1 ? `rec-${crypto.randomUUID().slice(0, 8)}` : null;
      const createdIds: string[] = [];

      try {
        await withTransaction(db, async (tx) => {
          for (let i = 0; i < d.recurrenceCount; i++) {
            const offsetMs = i * d.recurrenceIntervalDays * 24 * 3600_000;
            const slotStart = new Date(baseStart.getTime() + offsetMs).toISOString();
            const slotEnd = new Date(baseEnd.getTime() + offsetMs).toISOString();

            if (!d.isWalkIn) {
              const profConflict = await tx.queryOne(
                `SELECT id FROM appointments
                 WHERE tenant_id = ? AND professional_id = ?
                   AND status NOT IN ('CANCELLED', 'NO_SHOW')
                   AND start_at_utc < ? AND end_at_utc > ?`,
                [auth.tenantId, d.professionalId, slotEnd, slotStart]
              );
              if (profConflict) {
                throw new Error(`CONFLICT_PROFESSIONAL:${slotStart}`);
              }

              if (d.roomId) {
                const roomConflict = await tx.queryOne(
                  `SELECT id FROM appointments
                   WHERE tenant_id = ? AND room_id = ?
                     AND status NOT IN ('CANCELLED', 'NO_SHOW')
                     AND start_at_utc < ? AND end_at_utc > ?`,
                  [auth.tenantId, d.roomId, slotEnd, slotStart]
                );
                if (roomConflict) {
                  throw new Error(`CONFLICT_ROOM:${slotStart}`);
                }
              }

              const blockConflict = await tx.queryOne<{ id: string; reason: string }>(
                `SELECT id, reason FROM professional_blocks
                 WHERE tenant_id = ? AND professional_id = ?
                   AND start_at_utc < ? AND end_at_utc > ?`,
                [auth.tenantId, d.professionalId, slotEnd, slotStart]
              );
              if (blockConflict) {
                throw new Error(`CONFLICT_BLOCK:${blockConflict.reason}`);
              }
            }

            const apptId = `appt-${crypto.randomUUID().slice(0, 8)}`;
            const nowIso = new Date().toISOString();
            await tx.execute(
              `INSERT INTO appointments (
                 id, tenant_id, unit_id, room_id, professional_id, patient_id, service_id,
                 start_at_utc, end_at_utc, status, is_walk_in, recurrence_group_id, notes_admin, created_by, created_at, updated_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                apptId,
                auth.tenantId,
                d.unitId,
                d.roomId || null,
                d.professionalId,
                d.patientId,
                d.serviceId,
                slotStart,
                slotEnd,
                AppointmentStatus.SCHEDULED,
                d.isWalkIn ? 1 : 0,
                recurrenceGroupId,
                d.notesAdmin || null,
                auth.userId,
                nowIso,
                nowIso,
              ]
            );

            if (service.price_cents > 0) {
              await tx.execute(
                `INSERT INTO financial_entries (
                   id, tenant_id, unit_id, type, status, description, gross_amount_cents, discount_cents, net_amount_cents,
                   due_date, appointment_id, professional_id, patient_id, created_at
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`,
                [
                  `fin-${crypto.randomUUID().slice(0, 8)}`,
                  auth.tenantId,
                  d.unitId,
                  FinancialEntryType.RECEIVABLE,
                  FinancialEntryStatus.PLANNED,
                  `${service.name} · ${patient.full_name}`,
                  service.price_cents,
                  service.price_cents,
                  slotStart.slice(0, 10),
                  apptId,
                  d.professionalId,
                  d.patientId,
                  nowIso,
                ]
              );
            }

            createdIds.push(apptId);
          }

          if (patient.user_id) {
            await dispatchMultiChannelNotification(
              tx,
              {
                tenantId: auth.tenantId,
                userId: patient.user_id,
                appointmentId: createdIds[0],
                eventType: NotificationEventType.APPOINTMENT_SCHEDULED,
                title: 'Consulta agendada',
                message: `Sua consulta com ${prof.full_name} em ${new Date(baseStart).toLocaleDateString('pt-BR')} foi agendada na clínica.`,
              },
              notifCfg
            );
          }

          await recordAudit(tx, {
            tenantId: auth.tenantId,
            actorUserId: auth.userId,
            actorRole: auth.activeRole,
            action: 'APPOINTMENT_CREATED',
            resourceType: 'APPOINTMENT',
            resourceId: createdIds[0],
            outcome: 'ALLOWED',
            details: { count: createdIds.length, isWalkIn: d.isWalkIn },
          });
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.startsWith('CONFLICT_PROFESSIONAL')) {
          return res.status(409).json({
            error: 'Conflito de agenda: o profissional já possui atendimento neste horário.',
            code: 'APPOINTMENT_CONFLICT_PROFESSIONAL',
          });
        }
        if (msg.startsWith('CONFLICT_ROOM')) {
          return res.status(409).json({
            error: 'Conflito de sala física: a sala selecionada já está reservada neste horário.',
            code: 'APPOINTMENT_CONFLICT_ROOM',
          });
        }
        if (msg.startsWith('CONFLICT_BLOCK')) {
          return res.status(409).json({
            error: `Horário bloqueado na agenda do profissional (${msg.split(':')[1] || 'Bloqueio'}).`,
            code: 'APPOINTMENT_CONFLICT_BLOCK',
          });
        }
        throw err;
      }

      res.status(201).json({
        ids: createdIds,
        message:
          createdIds.length > 1
            ? `${createdIds.length} agendamentos recorrentes criados com cobrança prevista.`
            : 'Agendamento criado com sucesso.',
      });
    })
  );

  router.patch(
    '/appointments/:appointmentId',
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const parsed = updateAppointmentStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Dados de atualização inválidos.' });
      }
      const d = parsed.data;

      const tenantId = auth.tenantId!;
      const appt = await db.queryOne<AppointmentRow>('SELECT * FROM appointments WHERE id = ? AND tenant_id = ?', [
        req.params.appointmentId,
        tenantId,
      ]);

      if (!appt) return res.status(404).json({ error: 'Agendamento não encontrado.' });

      if (auth.activeRole === UserRole.PATIENT && appt.patient_id !== auth.patientId) {
        return res.status(403).json({ error: 'Você só pode gerenciar seus próprios agendamentos.' });
      }

      const currentUpdatedAt = appt.updated_at || appt.created_at || null;
      if (d.expectedUpdatedAt && currentUpdatedAt && d.expectedUpdatedAt !== currentUpdatedAt) {
        return res.status(409).json({
          error: 'Conflito de sincronização: este agendamento foi alterado recentemente em outro dispositivo. Atualize os dados antes de prosseguir.',
          code: 'SYNC_CONFLICT',
          serverUpdatedAt: currentUpdatedAt,
          serverStatus: appt.status,
          serverStartAtUtc: appt.start_at_utc,
        });
      }

      const clinic = (await db.queryOne<{ settings_json: string }>('SELECT settings_json FROM clinics WHERE id = ?', [
        tenantId,
      ]))!;
      const settings = JSON.parse(clinic.settings_json);

      if (auth.activeRole === UserRole.PATIENT && [AppointmentStatus.CANCELLED].includes(d.status as never)) {
        const hoursUntil = (new Date(String(appt.start_at_utc)).getTime() - Date.now()) / 3600_000;
        if (hoursUntil < (settings.cancellationPolicyHours ?? 24)) {
          return res.status(400).json({
            error: `Cancelamentos pelo portal exigem antecedência mínima de ${settings.cancellationPolicyHours ?? 24}h. Entre em contato com a recepção.`,
            code: 'CANCELLATION_POLICY_WINDOW',
          });
        }
      }

      const nowIso = new Date().toISOString();
      const nextStart = d.startAtUtc || String(appt.start_at_utc);
      const nextEnd = d.endAtUtc || String(appt.end_at_utc);
      const isRescheduled = Boolean(d.startAtUtc && d.startAtUtc !== String(appt.start_at_utc));

      try {
        await withTransaction(db, async (tx) => {
          if (d.startAtUtc || d.roomId !== undefined) {
            const conflict = await tx.queryOne(
              `SELECT id FROM appointments
               WHERE tenant_id = ? AND id != ? AND professional_id = ?
                 AND status NOT IN ('CANCELLED', 'NO_SHOW')
                 AND start_at_utc < ? AND end_at_utc > ?`,
              [tenantId, appt.id, appt.professional_id, nextEnd, nextStart]
            );
            if (conflict) throw new Error('CONFLICT_RESCHEDULE');
          }

          let checkInAt = appt.check_in_at;
          let checkInBy = appt.check_in_by;
          let queueOrder = appt.queue_order;

          if (d.status === AppointmentStatus.CHECKED_IN && !appt.check_in_at) {
            checkInAt = nowIso;
            checkInBy = auth.userId;
            const todayPrefix = nowIso.slice(0, 10);
            const maxQ = await tx.queryOne<{ maxOrder: number }>(
              `SELECT COALESCE(MAX(queue_order), 0) AS "maxOrder" FROM appointments
               WHERE tenant_id = ? AND substr(check_in_at, 1, 10) = ?`,
              [tenantId, todayPrefix]
            );
            queueOrder = Number(maxQ?.maxOrder || 0) + 1;
          }

          await tx.execute(
            `UPDATE appointments
             SET status = ?, start_at_utc = ?, end_at_utc = ?, room_id = ?,
                 check_in_at = ?, check_in_by = ?, queue_order = ?, cancellation_reason = ?, updated_at = ?
             WHERE id = ? AND tenant_id = ?`,
            [
              d.status,
              nextStart,
              nextEnd,
              d.roomId !== undefined ? d.roomId : appt.room_id,
              checkInAt,
              checkInBy,
              queueOrder,
              d.reason || appt.cancellation_reason,
              nowIso,
              appt.id,
              tenantId,
            ]
          );

          if (d.status === AppointmentStatus.COMPLETED) {
            await tx.execute(
              'UPDATE financial_entries SET status = ? WHERE appointment_id = ? AND tenant_id = ? AND status = ?',
              [FinancialEntryStatus.ELIGIBLE, appt.id, tenantId, FinancialEntryStatus.PLANNED]
            );
          } else if (d.status === AppointmentStatus.CANCELLED) {
            await tx.execute(
              'UPDATE financial_entries SET status = ? WHERE appointment_id = ? AND tenant_id = ? AND status = ?',
              [FinancialEntryStatus.CANCELLED, appt.id, tenantId, FinancialEntryStatus.PLANNED]
            );
          } else if (d.status === AppointmentStatus.NO_SHOW) {
            const feePercent = Number(settings.noShowFeePercent ?? 0);
            if (feePercent > 0) {
              const entry = await tx.queryOne<{ id: string; gross_amount_cents: number }>(
                `SELECT id, gross_amount_cents FROM financial_entries WHERE appointment_id = ? AND tenant_id = ? AND status = 'PLANNED'`,
                [appt.id, tenantId]
              );
              if (entry) {
                const feeCents = Math.round((entry.gross_amount_cents * feePercent) / 100);
                await tx.execute(
                  `UPDATE financial_entries SET status = ?, net_amount_cents = ?, description = description || ' (Taxa de falta)' WHERE id = ?`,
                  [FinancialEntryStatus.ELIGIBLE, feeCents, entry.id]
                );
              }
            } else {
              await tx.execute(
                `UPDATE financial_entries SET status = 'CANCELLED' WHERE appointment_id = ? AND tenant_id = ? AND status = 'PLANNED'`,
                [appt.id, tenantId]
              );
            }
          }

          const patUser = await tx.queryOne<{ user_id: string | null }>(
            'SELECT user_id FROM patients WHERE id = ?',
            [appt.patient_id]
          );
          const profUser = await tx.queryOne<{ user_id: string | null; full_name: string }>(
            'SELECT user_id, full_name FROM professionals WHERE id = ?',
            [appt.professional_id]
          );

          if (patUser?.user_id) {
            const formattedDate = new Date(nextStart).toLocaleDateString('pt-BR');
            if (isRescheduled) {
              await dispatchMultiChannelNotification(
                tx,
                {
                  tenantId,
                  userId: patUser.user_id,
                  appointmentId: appt.id,
                  eventType: NotificationEventType.APPOINTMENT_RESCHEDULED,
                  title: 'Consulta reagendada',
                  message: `Seu atendimento com ${profUser?.full_name || 'seu profissional'} foi reagendado para ${formattedDate}.`,
                },
                notifCfg
              );
            } else if (d.status === AppointmentStatus.CONFIRMED) {
              await dispatchMultiChannelNotification(
                tx,
                {
                  tenantId,
                  userId: patUser.user_id,
                  appointmentId: appt.id,
                  eventType: NotificationEventType.APPOINTMENT_CONFIRMED,
                  title: 'Agendamento confirmado',
                  message: `Seu atendimento de ${formattedDate} com ${profUser?.full_name || 'seu profissional'} foi confirmado.`,
                },
                notifCfg
              );
            } else if (d.status === AppointmentStatus.CANCELLED) {
              await dispatchMultiChannelNotification(
                tx,
                {
                  tenantId,
                  userId: patUser.user_id,
                  appointmentId: appt.id,
                  eventType: NotificationEventType.APPOINTMENT_CANCELLED,
                  title: 'Agendamento cancelado',
                  message: `O atendimento previsto para ${formattedDate} foi cancelado conforme solicitação.`,
                },
                notifCfg
              );
            }
          }

          if (profUser?.user_id && (d.status === AppointmentStatus.CANCELLED || isRescheduled || d.status === AppointmentStatus.CHECKED_IN)) {
            await createNotification(tx, {
              tenantId,
              userId: profUser.user_id,
              type: isRescheduled
                ? NotificationEventType.APPOINTMENT_RESCHEDULED
                : d.status === AppointmentStatus.CANCELLED
                  ? NotificationEventType.APPOINTMENT_CANCELLED
                  : NotificationEventType.OPERATIONAL_ALERT,
              title:
                d.status === AppointmentStatus.CHECKED_IN
                  ? 'Paciente aguardando na recepção'
                  : isRescheduled
                    ? 'Horário de agenda reagendado'
                    : 'Agendamento cancelado',
              message:
                d.status === AppointmentStatus.CHECKED_IN
                  ? 'Um paciente realizou check-in e aguarda início do atendimento.'
                  : 'Houve atualização na sua agenda. Confira os horários no aplicativo.',
            });
          }

          await recordAudit(tx, {
            tenantId,
            actorUserId: auth.userId,
            actorRole: auth.activeRole,
            action: 'APPOINTMENT_STATUS_UPDATED',
            resourceType: 'APPOINTMENT',
            resourceId: String(appt.id),
            outcome: 'ALLOWED',
            details: { status: d.status, isRescheduled },
          });
        });
      } catch (err: unknown) {
        if (err instanceof Error && err.message === 'CONFLICT_RESCHEDULE') {
          return res.status(409).json({ error: 'Conflito de horário ao reagendar.' });
        }
        throw err;
      }

      res.json({ message: 'Agendamento atualizado com sucesso.', updatedAt: nowIso });
    })
  );

  router.get(
    '/appointments/:appointmentId/receipt',
    requirePermission(db, 'appointments:receipt'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const row = await db.queryOne<Record<string, unknown>>(
        `SELECT a.id, a.start_at_utc AS "startAtUtc", a.end_at_utc AS "endAtUtc", a.status, a.check_in_at AS "checkInAt",
                c.fantasy_name AS "clinicName", c.cnpj AS "clinicCnpj", c.address AS "clinicAddress", c.timezone,
                u.name AS "unitName", pt.full_name AS "patientName", pt.cpf_masked AS "patientCpfMasked",
                p.full_name AS "professionalName", p.specialty, p.council_type AS "councilType", p.council_number AS "councilNumber", p.council_uf AS "councilUf",
                s.name AS "serviceName"
         FROM appointments a
         JOIN clinics c ON c.id = a.tenant_id
         JOIN clinic_units u ON u.id = a.unit_id
         JOIN patients pt ON pt.id = a.patient_id
         JOIN professionals p ON p.id = a.professional_id
         JOIN services s ON s.id = a.service_id
         WHERE a.id = ? AND a.tenant_id = ?`,
        [req.params.appointmentId, auth.tenantId]
      );

      if (!row) return res.status(404).json({ error: 'Agendamento não encontrado.' });

      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'ADMIN_RECEIPT_ISSUED',
        resourceType: 'APPOINTMENT',
        resourceId: req.params.appointmentId,
        outcome: 'ALLOWED',
      });

      res.json({
        receipt: {
          ...row,
          issuedAtUtc: new Date().toISOString(),
          receiptNumber: `COMP-${req.params.appointmentId.slice(-6).toUpperCase()}`,
        },
      });
    })
  );

  router.get(
    '/waiting-list',
    requirePermission(db, 'waiting_list:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const rows = await db.queryAll(
        `SELECT w.id, w.preferred_window AS "preferredWindow", w.priority, w.status, w.created_at AS "createdAt",
                pt.id AS "patientId", pt.full_name AS "patientName", pt.phone AS "patientPhone",
                p.id AS "professionalId", p.full_name AS "professionalName",
                s.id AS "serviceId", s.name AS "serviceName", u.id AS "unitId", u.name AS "unitName"
         FROM waiting_list w
         JOIN patients pt ON pt.id = w.patient_id
         LEFT JOIN professionals p ON p.id = w.professional_id
         JOIN services s ON s.id = w.service_id
         JOIN clinic_units u ON u.id = w.unit_id
         WHERE w.tenant_id = ?
         ORDER BY CASE WHEN w.priority = 'ALTA' THEN 0 ELSE 1 END, w.created_at ASC`,
        [req.auth!.tenantId!]
      );
      res.json({ waitingList: rows });
    })
  );

  router.post(
    '/waiting-list',
    requirePermission(db, 'waiting_list:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const { unitId, professionalId, patientId, serviceId, preferredWindow, priority } = req.body || {};
      if (!unitId || !patientId || !serviceId || !preferredWindow) {
        return res.status(400).json({ error: 'Preencha unidade, paciente, serviço e janela preferencial.' });
      }
      const id = `wait-${crypto.randomUUID().slice(0, 8)}`;
      await db.execute(
        `INSERT INTO waiting_list (id, tenant_id, unit_id, professional_id, patient_id, service_id, preferred_window, priority, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'WAITING', ?)`,
        [id, req.auth!.tenantId!, unitId, professionalId || null, patientId, serviceId, preferredWindow, priority || 'NORMAL', new Date().toISOString()]
      );
      res.status(201).json({ id });
    })
  );

  router.patch(
    '/waiting-list/:id/status',
    requirePermission(db, 'waiting_list:manage'),
    asyncRoute(async (req: AuthedRequest, res) => {
      await db.execute('UPDATE waiting_list SET status = ? WHERE id = ? AND tenant_id = ?', [
        req.body?.status || 'CONVERTED',
        req.params.id,
        req.auth!.tenantId!,
      ]);
      res.json({ message: 'Lista de espera atualizada.' });
    })
  );

  router.get(
    '/blocks',
    asyncRoute(async (req: AuthedRequest, res) => {
      if (!req.auth?.tenantId) return res.status(403).json({ error: 'Restrito à clínica.' });
      const rows = await db.queryAll(
        `SELECT b.id, b.professional_id AS "professionalId", p.full_name AS "professionalName",
                b.block_type AS "blockType", b.start_at_utc AS "startAtUtc", b.end_at_utc AS "endAtUtc", b.reason
         FROM professional_blocks b
         JOIN professionals p ON p.id = b.professional_id
         WHERE b.tenant_id = ?
         ORDER BY b.start_at_utc ASC`,
        [req.auth.tenantId]
      );
      res.json({ blocks: rows });
    })
  );

  router.post(
    '/blocks',
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const { professionalId, blockType, startAtUtc, endAtUtc, reason } = req.body || {};
      if (!professionalId || !startAtUtc || !endAtUtc || !reason) {
        return res.status(400).json({ error: 'Dados do bloqueio incompletos.' });
      }
      const isSelf = auth.activeRole === UserRole.PROFESSIONAL && auth.professionalId === professionalId;
      const isAdminOrRec = [UserRole.CLINIC_MANAGER, UserRole.RECEPTION].includes(auth.activeRole as never);
      if (!isSelf && !isAdminOrRec) {
        return res.status(403).json({ error: 'Sem permissão para criar bloqueio nesta agenda.' });
      }
      const id = `blk-${crypto.randomUUID().slice(0, 8)}`;
      await db.execute(
        `INSERT INTO professional_blocks (id, tenant_id, professional_id, block_type, start_at_utc, end_at_utc, reason, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, auth.tenantId!, professionalId, blockType || 'BLOCK', startAtUtc, endAtUtc, reason, new Date().toISOString()]
      );
      res.status(201).json({ id });
    })
  );

  return router;
}
