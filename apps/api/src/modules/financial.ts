import { Router } from 'express';
import crypto from 'node:crypto';
import type { AppDatabase, SqlParam } from '../db/database.ts';
import { withTransaction } from '../db/database.ts';
import { recordAudit } from '../lib/audit.ts';
import { asyncRoute, authenticateSession, requirePermission, type AuthedRequest } from '../middleware/security.ts';
import {
  confirmPaymentSchema,
  createClinicInsuranceSchema,
  createFinancialEntrySchema,
  FinancialEntryStatus,
  FinancialEntryType,
  refundFinancialSchema,
  updateClinicInsuranceSchema,
  UserRole,
} from '../../../../packages/shared/src/index.ts';

interface FinancialEntryRow {
  id: string;
  tenant_id: string;
  type: string;
  status: string;
  gross_amount_cents: number;
  professional_id: string | null;
  appointment_id: string | null;
}

export function createFinancialRouter(db: AppDatabase): Router {
  const router = Router();
  router.use(authenticateSession(db));

  router.get(
    '/entries',
    requirePermission(db, 'financial:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const tenantId = req.auth!.tenantId!;
      const { type, status, unitId, professionalId, from, to } = req.query;

      const conditions = ['fe.tenant_id = ?'];
      const params: SqlParam[] = [tenantId];

      if (typeof type === 'string' && type) {
        conditions.push('fe.type = ?');
        params.push(type);
      }
      if (typeof status === 'string' && status) {
        conditions.push('fe.status = ?');
        params.push(status);
      }
      if (typeof unitId === 'string' && unitId) {
        conditions.push('fe.unit_id = ?');
        params.push(unitId);
      }
      if (typeof professionalId === 'string' && professionalId) {
        conditions.push('fe.professional_id = ?');
        params.push(professionalId);
      }
      if (typeof from === 'string' && from) {
        conditions.push('fe.due_date >= ?');
        params.push(from);
      }
      if (typeof to === 'string' && to) {
        conditions.push('fe.due_date <= ?');
        params.push(to);
      }

      const entries = await db.queryAll<Record<string, unknown>>(
        `SELECT fe.id, fe.unit_id AS "unitId", u.name AS "unitName", fe.type, fe.status, fe.description,
                fe.gross_amount_cents AS "grossAmountCents", fe.discount_cents AS "discountCents",
                fe.net_amount_cents AS "netAmountCents", fe.due_date AS "dueDate", fe.paid_at AS "paidAt",
                fe.payment_method AS "paymentMethod", fe.installments_count AS "installmentsCount",
                fe.installment_index AS "installmentIndex", fe.appointment_id AS "appointmentId",
                fe.professional_id AS "professionalId", p.full_name AS "professionalName",
                fe.patient_id AS "patientId", pt.full_name AS "patientName",
                fe.category_id AS "categoryId", fc.name AS "categoryName",
                fe.cost_center_id AS "costCenterId", cc.name AS "costCenterName",
                fe.receipt_code AS "receiptCode", fe.refund_reason AS "refundReason", fe.created_at AS "createdAt"
         FROM financial_entries fe
         LEFT JOIN clinic_units u ON u.id = fe.unit_id
         LEFT JOIN professionals p ON p.id = fe.professional_id
         LEFT JOIN patients pt ON pt.id = fe.patient_id
         LEFT JOIN financial_categories fc ON fc.id = fe.category_id
         LEFT JOIN cost_centers cc ON cc.id = fe.cost_center_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY fe.due_date DESC, fe.created_at DESC`,
        params
      );

      const todayYmd = new Date().toISOString().slice(0, 10);
      const summary = {
        paidReceivablesCents: 0,
        openReceivablesCents: 0,
        overdueReceivablesCents: 0,
        paidPayablesCents: 0,
        openPayablesCents: 0,
        netCashflowCents: 0,
      };

      for (const e of entries) {
        const net = Number(e.netAmountCents || 0);
        if (e.type === FinancialEntryType.RECEIVABLE) {
          if (e.status === FinancialEntryStatus.PAID) {
            summary.paidReceivablesCents += net;
          } else if (e.status === FinancialEntryStatus.PLANNED || e.status === FinancialEntryStatus.ELIGIBLE) {
            summary.openReceivablesCents += net;
            if (String(e.dueDate) < todayYmd) summary.overdueReceivablesCents += net;
          }
        } else if (e.type === FinancialEntryType.PAYABLE) {
          if (e.status === FinancialEntryStatus.PAID) {
            summary.paidPayablesCents += net;
          } else if (e.status === FinancialEntryStatus.PLANNED || e.status === FinancialEntryStatus.ELIGIBLE) {
            summary.openPayablesCents += net;
          }
        }
      }
      summary.netCashflowCents = summary.paidReceivablesCents - summary.paidPayablesCents;

      res.json({ entries, summary });
    })
  );

  router.post(
    '/entries',
    requirePermission(db, 'financial:write'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const parsed = createFinancialEntrySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Dados financeiros inválidos.', details: parsed.error.flatten().fieldErrors });
      }
      const d = parsed.data;
      const totalNet = Math.max(0, d.grossAmountCents - d.discountCents);
      const installmentGross = Math.floor(d.grossAmountCents / d.installmentsCount);
      const installmentDiscount = Math.floor(d.discountCents / d.installmentsCount);
      const installmentNet = Math.floor(totalNet / d.installmentsCount);
      const nowIso = new Date().toISOString();
      const createdIds: string[] = [];

      await withTransaction(db, async (tx) => {
        for (let idx = 1; idx <= d.installmentsCount; idx++) {
          const due = new Date(`${d.dueDate}T12:00:00Z`);
          due.setUTCMonth(due.getUTCMonth() + (idx - 1));
          const dueYmd = due.toISOString().slice(0, 10);
          const id = `fin-${crypto.randomUUID().slice(0, 8)}`;

          await tx.execute(
            `INSERT INTO financial_entries (
               id, tenant_id, unit_id, type, status, description, gross_amount_cents, discount_cents, net_amount_cents,
               due_date, payment_method, installments_count, installment_index, professional_id, patient_id, category_id, cost_center_id, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              id,
              tenantId,
              d.unitId || null,
              d.type,
              FinancialEntryStatus.ELIGIBLE,
              d.installmentsCount > 1 ? `${d.description} (${idx}/${d.installmentsCount})` : d.description,
              installmentGross,
              installmentDiscount,
              installmentNet,
              dueYmd,
              d.paymentMethod || null,
              d.installmentsCount,
              idx,
              d.professionalId || null,
              d.patientId || null,
              d.categoryId || null,
              d.costCenterId || null,
              nowIso,
            ]
          );
          createdIds.push(id);
        }

        await recordAudit(tx, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'FINANCIAL_ENTRY_CREATED',
          resourceType: 'FINANCIAL_ENTRY',
          resourceId: createdIds[0],
          outcome: 'ALLOWED',
          details: { type: d.type, installments: d.installmentsCount, totalNetCents: totalNet },
        });
      });

      res.status(201).json({ ids: createdIds, message: 'Lançamento financeiro registrado.' });
    })
  );

  router.post(
    '/entries/:entryId/confirm-payment',
    requirePermission(db, 'financial:write'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const parsed = confirmPaymentSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Informe a forma de pagamento válida.' });
      }
      const d = parsed.data;

      const entry = await db.queryOne<FinancialEntryRow>(
        'SELECT * FROM financial_entries WHERE id = ? AND tenant_id = ?',
        [req.params.entryId, tenantId]
      );

      if (!entry) return res.status(404).json({ error: 'Lançamento não encontrado.' });
      if ([FinancialEntryStatus.PAID, FinancialEntryStatus.CANCELLED, FinancialEntryStatus.REFUNDED].includes(String(entry.status) as never)) {
        return res.status(409).json({ error: 'Este lançamento já foi liquidado, estornado ou cancelado.' });
      }

      const gross = Number(entry.gross_amount_cents);
      const net = Math.max(0, gross - d.discountCents);
      const paidAt = d.paidAt || new Date().toISOString();
      const receiptCode = `REC-${new Date().getFullYear()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;

      await withTransaction(db, async (tx) => {
        await tx.execute(
          `UPDATE financial_entries
           SET status = ?, discount_cents = ?, net_amount_cents = ?, paid_at = ?, payment_method = ?,
               installments_count = ?, confirmed_by = ?, receipt_code = ?
           WHERE id = ? AND tenant_id = ?`,
          [
            FinancialEntryStatus.PAID,
            d.discountCents,
            net,
            paidAt,
            d.paymentMethod,
            d.installmentsCount,
            auth.userId,
            receiptCode,
            entry.id,
            tenantId,
          ]
        );

        if (entry.type === FinancialEntryType.RECEIVABLE && entry.professional_id && net > 0) {
          const prof = await tx.queryOne<{ commission_rate_bps: number }>(
            'SELECT commission_rate_bps FROM professionals WHERE id = ? AND tenant_id = ?',
            [entry.professional_id, tenantId]
          );
          if (prof) {
            const repasseCents = Math.round((net * prof.commission_rate_bps) / 10000);
            await tx.execute(
              `INSERT INTO professional_repasses (
                 id, tenant_id, professional_id, financial_entry_id, appointment_id,
                 gross_cents, commission_bps, repasse_cents, status, created_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`,
              [
                `rep-${crypto.randomUUID().slice(0, 8)}`,
                tenantId,
                entry.professional_id,
                entry.id,
                entry.appointment_id || null,
                net,
                prof.commission_rate_bps,
                repasseCents,
                new Date().toISOString(),
              ]
            );
          }
        }

        await recordAudit(tx, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'FINANCIAL_PAYMENT_CONFIRMED',
          resourceType: 'FINANCIAL_ENTRY',
          resourceId: String(entry.id),
          outcome: 'ALLOWED',
          details: { paymentMethod: d.paymentMethod, netAmountCents: net, receiptCode },
        });
      });

      res.json({ message: 'Pagamento confirmado com sucesso.', receiptCode });
    })
  );

  router.post(
    '/entries/:entryId/refund',
    requirePermission(db, 'financial:refund'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const tenantId = auth.tenantId!;
      const parsed = refundFinancialSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Informe o motivo do estorno.' });

      const entry = await db.queryOne<FinancialEntryRow>(
        'SELECT * FROM financial_entries WHERE id = ? AND tenant_id = ?',
        [req.params.entryId, tenantId]
      );

      if (!entry) return res.status(404).json({ error: 'Lançamento não encontrado.' });
      if (entry.status !== FinancialEntryStatus.PAID) {
        return res.status(409).json({ error: 'Somente lançamentos já pagos podem ser estornados.' });
      }

      await withTransaction(db, async (tx) => {
        await tx.execute('UPDATE financial_entries SET status = ?, refund_reason = ? WHERE id = ? AND tenant_id = ?', [
          FinancialEntryStatus.REFUNDED,
          parsed.data.reason,
          entry.id,
          tenantId,
        ]);
        await tx.execute(
          `DELETE FROM professional_repasses WHERE financial_entry_id = ? AND tenant_id = ? AND status = 'PENDING'`,
          [entry.id, tenantId]
        );
        await recordAudit(tx, {
          tenantId,
          actorUserId: auth.userId,
          actorRole: auth.activeRole,
          action: 'FINANCIAL_ENTRY_REFUNDED',
          resourceType: 'FINANCIAL_ENTRY',
          resourceId: String(entry.id),
          outcome: 'ALLOWED',
          details: { reason: parsed.data.reason },
        });
      });

      res.json({ message: 'Estorno registrado e auditado.' });
    })
  );

  router.get(
    '/repasses',
    requirePermission(db, 'financial:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const rows = await db.queryAll(
        `SELECT r.id, r.professional_id AS "professionalId", p.full_name AS "professionalName", p.specialty,
                r.financial_entry_id AS "financialEntryId", fe.description AS "entryDescription",
                r.gross_cents AS "grossCents", r.commission_bps AS "commissionBps",
                r.repasse_cents AS "repasseCents", r.status, r.paid_at AS "paidAt", r.created_at AS "createdAt"
         FROM professional_repasses r
         JOIN professionals p ON p.id = r.professional_id
         JOIN financial_entries fe ON fe.id = r.financial_entry_id
         WHERE r.tenant_id = ?
         ORDER BY r.created_at DESC`,
        [req.auth!.tenantId!]
      );
      res.json({ repasses: rows });
    })
  );

  router.post(
    '/repasses/:repasseId/pay',
    requirePermission(db, 'financial:repasse'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const row = await db.queryOne<{ id: string; status: string }>(
        'SELECT id, status FROM professional_repasses WHERE id = ? AND tenant_id = ?',
        [req.params.repasseId, auth.tenantId]
      );
      if (!row) return res.status(404).json({ error: 'Repasse não encontrado.' });
      if (row.status === 'PAID') return res.status(409).json({ error: 'Repasse já liquidado.' });

      await db.execute('UPDATE professional_repasses SET status = ?, paid_at = ? WHERE id = ?', [
        'PAID',
        new Date().toISOString(),
        row.id,
      ]);
      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'PROFESSIONAL_REPASSE_PAID',
        resourceType: 'REPASSE',
        resourceId: row.id,
        outcome: 'ALLOWED',
      });
      res.json({ message: 'Repasse liquidado com sucesso.' });
    })
  );

  router.get(
    '/metadata',
    requirePermission(db, 'financial:read'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const tenantId = req.auth!.tenantId!;
      const categories = await db.queryAll(
        'SELECT id, name, type FROM financial_categories WHERE tenant_id = ? ORDER BY name',
        [tenantId]
      );
      const costCenters = await db.queryAll('SELECT id, name FROM cost_centers WHERE tenant_id = ? ORDER BY name', [
        tenantId,
      ]);
      res.json({
        categories,
        costCenters,
        integrations: {
          paymentGateway: {
            configured: false,
            status: 'NOT_CONFIGURED',
            message: 'Adaptador preparado para gateway de pagamentos (Pagar.me / Asaas / Stripe). Nenhuma integração ativa.',
          },
          fiscalNfse: {
            configured: false,
            status: 'NOT_CONFIGURED',
            message: 'Estrutura preparada para emissão de NFS-e. Nenhuma integração municipal configurada.',
          },
        },
      });
    })
  );

  router.post(
    '/categories',
    requirePermission(db, 'financial:write'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const { name, type } = req.body || {};
      if (!name || !['RECEIVABLE', 'PAYABLE'].includes(type)) return res.status(400).json({ error: 'Dados inválidos.' });
      const id = `cat-${crypto.randomUUID().slice(0, 8)}`;
      await db.execute('INSERT INTO financial_categories (id, tenant_id, name, type) VALUES (?, ?, ?, ?)', [
        id,
        req.auth!.tenantId!,
        name,
        type,
      ]);
      res.status(201).json({ id });
    })
  );

  router.post(
    '/cost-centers',
    requirePermission(db, 'financial:write'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const name = String(req.body?.name || '').trim();
      if (name.length < 2) return res.status(400).json({ error: 'Nome obrigatório.' });
      const id = `cc-${crypto.randomUUID().slice(0, 8)}`;
      await db.execute('INSERT INTO cost_centers (id, tenant_id, name) VALUES (?, ?, ?)', [id, req.auth!.tenantId!, name]);
      res.status(201).json({ id });
    })
  );

  router.get(
    '/export/csv',
    requirePermission(db, 'financial:export'),
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const rows = await db.queryAll<Record<string, unknown>>(
        `SELECT fe.due_date, fe.type, fe.status, fe.description, fe.gross_amount_cents, fe.discount_cents,
                fe.net_amount_cents, fe.payment_method, fe.receipt_code, u.name AS unit_name, p.full_name AS professional_name
         FROM financial_entries fe
         LEFT JOIN clinic_units u ON u.id = fe.unit_id
         LEFT JOIN professionals p ON p.id = fe.professional_id
         WHERE fe.tenant_id = ?
         ORDER BY fe.due_date DESC`,
        [auth.tenantId!]
      );

      const header = 'Vencimento;Tipo;Status;Descricao;Bruto_BRL;Desconto_BRL;Liquido_BRL;Forma_Pagamento;Recibo;Unidade;Profissional\n';
      const lines = rows.map((r) =>
        [
          r.due_date,
          r.type,
          r.status,
          String(r.description || '').replace(/;/g, ','),
          (Number(r.gross_amount_cents) / 100).toFixed(2),
          (Number(r.discount_cents) / 100).toFixed(2),
          (Number(r.net_amount_cents) / 100).toFixed(2),
          r.payment_method || '',
          r.receipt_code || '',
          r.unit_name || '',
          r.professional_name || '',
        ].join(';')
      );

      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'FINANCIAL_CSV_EXPORTED',
        resourceType: 'FINANCIAL_REPORT',
        outcome: 'ALLOWED',
        details: { rows: rows.length },
      });

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="relatorio-financeiro-conectaclin.csv"');
      res.send(header + lines.join('\n'));
    })
  );

  // -----------------------------------------------------------------------
  // CONVÊNIOS ACEITOS PELA CLÍNICA (Gestor e Secretaria gerenciam)
  // -----------------------------------------------------------------------
  router.get(
    '/insurances',
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      const allowedReaders: UserRole[] = [
        UserRole.CLINIC_MANAGER,
        UserRole.RECEPTION,
        UserRole.FINANCIAL,
        UserRole.PROFESSIONAL,
      ];
      if (!auth.tenantId || !allowedReaders.includes(auth.activeRole)) {
        return res.status(403).json({ error: 'Sem permissão para consultar convênios desta clínica.' });
      }

      const activeOnly = req.query.activeOnly === 'true' || req.query.activeOnly === '1';
      const rows = await db.queryAll<{
        id: string;
        name: string;
        code: string | null;
        notes: string | null;
        active: number;
        createdAt: string;
        updatedAt: string;
      }>(
        `SELECT id, name, code, notes, active, created_at AS "createdAt", updated_at AS "updatedAt"
         FROM clinic_insurances
         WHERE tenant_id = ?${activeOnly ? ' AND active = 1' : ''}
         ORDER BY LOWER(name) ASC`,
        [auth.tenantId]
      );

      res.json({
        insurances: rows.map((r) => ({
          ...r,
          active: Boolean(r.active),
        })),
      });
    })
  );

  router.post(
    '/insurances',
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      if (
        !auth.tenantId ||
        (auth.activeRole !== UserRole.CLINIC_MANAGER && auth.activeRole !== UserRole.RECEPTION)
      ) {
        return res.status(403).json({
          error: 'Apenas o Gestor ou a Secretaria podem cadastrar convênios.',
          code: 'INSURANCE_MANAGE_FORBIDDEN',
        });
      }

      const parsed = createClinicInsuranceSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Dados inválidos para cadastro do convênio.',
          details: parsed.error.flatten().fieldErrors,
        });
      }

      const d = parsed.data;
      const duplicate = await db.queryOne<{ id: string }>(
        'SELECT id FROM clinic_insurances WHERE tenant_id = ? AND LOWER(name) = LOWER(?)',
        [auth.tenantId, d.name]
      );
      if (duplicate) {
        return res.status(409).json({ error: 'Já existe um convênio cadastrado com este nome.' });
      }

      const id = `ins-${crypto.randomUUID().slice(0, 8)}`;
      const nowIso = new Date().toISOString();
      await db.execute(
        `INSERT INTO clinic_insurances (id, tenant_id, name, code, notes, active, created_by_user_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          auth.tenantId,
          d.name,
          d.code || null,
          d.notes || null,
          d.active === false ? 0 : 1,
          auth.userId,
          nowIso,
          nowIso,
        ]
      );

      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'CLINIC_INSURANCE_CREATED',
        resourceType: 'CLINIC_INSURANCE',
        resourceId: id,
        outcome: 'ALLOWED',
        details: { name: d.name },
      });

      res.status(201).json({
        insurance: {
          id,
          name: d.name,
          code: d.code || null,
          notes: d.notes || null,
          active: d.active !== false,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        message: 'Convênio cadastrado com sucesso.',
      });
    })
  );

  router.patch(
    '/insurances/:insuranceId',
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      if (
        !auth.tenantId ||
        (auth.activeRole !== UserRole.CLINIC_MANAGER && auth.activeRole !== UserRole.RECEPTION)
      ) {
        return res.status(403).json({
          error: 'Apenas o Gestor ou a Secretaria podem editar convênios.',
          code: 'INSURANCE_MANAGE_FORBIDDEN',
        });
      }

      const current = await db.queryOne<{
        id: string;
        name: string;
        code: string | null;
        notes: string | null;
        active: number;
        created_at: string;
      }>('SELECT id, name, code, notes, active, created_at FROM clinic_insurances WHERE id = ? AND tenant_id = ?', [
        req.params.insuranceId,
        auth.tenantId,
      ]);
      if (!current) return res.status(404).json({ error: 'Convênio não encontrado.' });

      const parsed = updateClinicInsuranceSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Dados inválidos para atualizar o convênio.',
          details: parsed.error.flatten().fieldErrors,
        });
      }

      const d = parsed.data;
      const nextName = d.name ?? current.name;
      if (nextName.toLowerCase() !== current.name.toLowerCase()) {
        const duplicate = await db.queryOne<{ id: string }>(
          'SELECT id FROM clinic_insurances WHERE tenant_id = ? AND LOWER(name) = LOWER(?) AND id != ?',
          [auth.tenantId, nextName, current.id]
        );
        if (duplicate) {
          return res.status(409).json({ error: 'Já existe outro convênio cadastrado com este nome.' });
        }
      }

      const nextCode = d.code !== undefined ? d.code || null : current.code;
      const nextNotes = d.notes !== undefined ? d.notes || null : current.notes;
      const nextActive = d.active !== undefined ? (d.active ? 1 : 0) : current.active;
      const nowIso = new Date().toISOString();

      await db.execute(
        `UPDATE clinic_insurances
         SET name = ?, code = ?, notes = ?, active = ?, updated_at = ?
         WHERE id = ? AND tenant_id = ?`,
        [nextName, nextCode, nextNotes, nextActive, nowIso, current.id, auth.tenantId]
      );

      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'CLINIC_INSURANCE_UPDATED',
        resourceType: 'CLINIC_INSURANCE',
        resourceId: current.id,
        outcome: 'ALLOWED',
        details: { name: nextName, active: Boolean(nextActive) },
      });

      res.json({
        insurance: {
          id: current.id,
          name: nextName,
          code: nextCode,
          notes: nextNotes,
          active: Boolean(nextActive),
          createdAt: current.created_at,
          updatedAt: nowIso,
        },
        message: 'Convênio atualizado com sucesso.',
      });
    })
  );

  router.delete(
    '/insurances/:insuranceId',
    asyncRoute(async (req: AuthedRequest, res) => {
      const auth = req.auth!;
      if (
        !auth.tenantId ||
        (auth.activeRole !== UserRole.CLINIC_MANAGER && auth.activeRole !== UserRole.RECEPTION)
      ) {
        return res.status(403).json({
          error: 'Apenas o Gestor ou a Secretaria podem excluir convênios.',
          code: 'INSURANCE_MANAGE_FORBIDDEN',
        });
      }

      const current = await db.queryOne<{ id: string; name: string }>(
        'SELECT id, name FROM clinic_insurances WHERE id = ? AND tenant_id = ?',
        [req.params.insuranceId, auth.tenantId]
      );
      if (!current) return res.status(404).json({ error: 'Convênio não encontrado.' });

      await db.execute('DELETE FROM clinic_insurances WHERE id = ? AND tenant_id = ?', [
        current.id,
        auth.tenantId,
      ]);

      await recordAudit(db, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.activeRole,
        action: 'CLINIC_INSURANCE_DELETED',
        resourceType: 'CLINIC_INSURANCE',
        resourceId: current.id,
        outcome: 'ALLOWED',
        details: { name: current.name },
      });

      res.json({ message: 'Convênio excluído com sucesso.' });
    })
  );

  return router;
}
