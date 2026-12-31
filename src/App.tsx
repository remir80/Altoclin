import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Home,
  KeyRound,
  ListChecks,
  Settings,
  ShieldCheck,
  Stethoscope,
  Users,
  Wallet,
} from 'lucide-react';
import { api } from '../apps/web/src/api/client.ts';
import { ShellLayout, type NavItem } from '../apps/web/src/components/ShellLayout.tsx';
import { AuthPages } from '../apps/web/src/pages/AuthPages.tsx';
import { PlatformAdminView } from '../apps/web/src/pages/PlatformAdminView.tsx';
import { PlatformBillingView } from '../apps/web/src/pages/PlatformBillingView.tsx';
import { MySubscriptionView } from '../apps/web/src/pages/MySubscriptionView.tsx';
import { ManagerAndApprovalsView, type ManagerSection } from '../apps/web/src/pages/ManagerAndApprovalsView.tsx';
import { SchedulingAndReceptionView } from '../apps/web/src/pages/SchedulingAndReceptionView.tsx';
import { PatientsView } from '../apps/web/src/pages/PatientsView.tsx';
import { FinancialView } from '../apps/web/src/pages/FinancialView.tsx';
import { ExtraordinaryAndClinicalView } from '../apps/web/src/pages/ExtraordinaryAndClinicalView.tsx';
import { ClinicalWorkspaceView, type ClinicalSection } from '../apps/web/src/pages/ClinicalWorkspaceView.tsx';
import { SpecialtyTemplatesView } from '../apps/web/src/pages/SpecialtyTemplatesView.tsx';
import { PatientPortalView } from '../apps/web/src/pages/PatientPortalView.tsx';
import { SecurityAndAuditView } from '../apps/web/src/pages/SecurityAndAuditView.tsx';
import { EditProfileView } from '../apps/web/src/pages/EditProfileView.tsx';
import { DocumentLibraryView, type DocumentLibrarySection } from '../apps/web/src/pages/DocumentLibraryView.tsx';
import { PublicClinicSiteView } from '../apps/web/src/pages/PublicClinicSiteView.tsx';
import { ClinicSiteEditorView } from '../apps/web/src/pages/ClinicSiteEditorView.tsx';
import { BRAND_CONFIG, UserRole, type AuthUserDTO } from '@conectaclin/shared';

function getNavForRole(role: UserRole): NavItem[] {
  switch (role) {
    case UserRole.PLATFORM_ADMIN:
      return [
        { id: 'clinics', label: 'Clínicas', icon: Building2 },
        { id: 'platform-financial', label: 'Financeiro', icon: Wallet },
        { id: 'audit', label: 'Auditoria Global', icon: ShieldCheck },
        { id: 'security', label: 'Minha Segurança', icon: KeyRound },
      ];
    case UserRole.CLINIC_MANAGER:
      return [
        { id: 'dashboard', label: 'Início', icon: Home },
        {
          id: 'clinic-profile',
          label: 'Perfil da Clínica',
          icon: Building2,
          children: [
            { id: 'clinic-general', label: 'Dados Gerais' },
            { id: 'clinic-identity', label: 'Identidade' },
            { id: 'clinic-units', label: 'Unidades' },
            { id: 'clinic-specialties', label: 'Especializações' },
            { id: 'clinic-site', label: 'Site Público' },
          ],
        },
        {
          id: 'professionals',
          label: 'Profissionais',
          icon: Stethoscope,
          children: [
            { id: 'register-professional', label: 'Cadastrar' },
            { id: 'approvals', label: 'Aprovações' },
            { id: 'extraordinary', label: 'Acesso Extraordinário' },
          ],
        },
        {
          id: 'patients',
          label: 'Pacientes',
          icon: Users,
          children: [{ id: 'scheduling', label: 'Agendamento' }],
        },
        {
          id: 'financial',
          label: 'Financeiro',
          icon: Wallet,
          children: [
            { id: 'financial-services', label: 'Serviços e Valores' },
            { id: 'financial-insurances', label: 'Convênios' },
          ],
        },
        { id: 'audit', label: 'Auditoria', icon: ShieldCheck },
        {
          id: 'clinic-config',
          label: 'Configurações',
          icon: Settings,
          children: [
            { id: 'clinic-rules', label: 'Regras Gerais da Clínica' },
            { id: 'user-roles', label: 'Funções de Usuários' },
            { id: 'clinic-subscription', label: 'Meu Plano' },
          ],
        },
      ];
    case UserRole.RECEPTION:
      return [
        { id: 'queue', label: 'Recepção e Fila', icon: ListChecks },
        { id: 'scheduling', label: 'Agenda Inteligente', icon: Calendar },
        { id: 'patients', label: 'Pacientes', icon: Users },
        { id: 'approvals', label: 'Aprovar Pacientes', icon: ClipboardCheck },
        {
          id: 'financial',
          label: 'Financeiro',
          icon: Wallet,
          children: [{ id: 'financial-insurances', label: 'Convênios' }],
        },
        {
          id: 'documents-library',
          label: 'Documentos',
          icon: FileText,
          children: [
            { id: 'documents-templates', label: 'Modelos Administrativos' },
            { id: 'documents-issue', label: 'Emitir Administrativos' },
            { id: 'documents-verify', label: 'Verificar Integridade' },
          ],
        },
        { id: 'extraordinary', label: 'Acesso Extraordinário', icon: KeyRound },
      ];
    case UserRole.FINANCIAL:
      return [
        {
          id: 'financial',
          label: 'Financeiro',
          icon: Wallet,
          children: [{ id: 'financial-services', label: 'Serviços e Valores' }],
        },
        { id: 'patients', label: 'Pacientes (Cadastro)', icon: Users },
        { id: 'security', label: 'Minha Segurança', icon: KeyRound },
      ];
    case UserRole.PROFESSIONAL:
      return [
        { id: 'prof-schedule', label: 'Minha Agenda', icon: Calendar },
        { id: 'patients', label: 'Meus Pacientes', icon: Users },
        {
          id: 'clinical',
          label: 'Atendimento e Prontuário',
          icon: Stethoscope,
          children: [
            { id: 'clinical-queue', label: 'Atendimentos' },
            { id: 'clinical-consultation', label: 'Consulta Atual' },
            { id: 'clinical-chart', label: 'Prontuário e Histórico' },
            { id: 'clinical-shares', label: 'Compartilhamentos' },
            { id: 'clinical-templates', label: 'Modelos por Especialidade' },
            { id: 'clinic-templates', label: 'Formulários Clínicos' },
          ],
        },
        {
          id: 'documents-library',
          label: 'Documentos',
          icon: FileText,
          children: [
            { id: 'documents-templates', label: 'Biblioteca e Editor' },
            { id: 'documents-issue', label: 'Emitir e Assinar' },
            { id: 'documents-cids', label: 'Catálogo de CIDs' },
            { id: 'documents-verify', label: 'Verificar Integridade' },
          ],
        },
        { id: 'extraordinary', label: 'Acesso Extraordinário', icon: KeyRound },
        { id: 'security', label: 'Minha Segurança', icon: ShieldCheck },
      ];
    case UserRole.PATIENT:
      return [
        { id: 'home', label: 'Início', icon: Home },
        { id: 'appointments', label: 'Agendamentos', icon: Calendar },
        { id: 'professionals', label: 'Profissionais', icon: Users },
        { id: 'documents', label: 'Documentos', icon: FileText },
        { id: 'security', label: 'Minha Segurança', icon: ShieldCheck },
      ];
    default:
      return [];
  }
}

function getAllValidNavIds(items: NavItem[]): string[] {
  const ids: string[] = ['security', 'profile'];
  for (const item of items) {
    ids.push(item.id);
    if (item.children) {
      for (const child of item.children) {
        ids.push(child.id);
      }
    }
  }
  return ids;
}

function findNavLabel(items: NavItem[], tabId: string): string | undefined {
  if (tabId === 'security') return 'Segurança, MFA e Sessões';
  if (tabId === 'profile') return 'Editar Perfil';
  for (const item of items) {
    if (item.id === tabId) return item.label;
    const child = item.children?.find((c) => c.id === tabId);
    if (child) return `${item.label} · ${child.label}`;
  }
  return undefined;
}

function findActiveGroup(
  items: NavItem[],
  tabId: string
): { parent: NavItem; tabs: Array<{ id: string; label: string }> } | null {
  for (const item of items) {
    if (!item.children || item.children.length === 0) continue;
    if (item.id === tabId || item.children.some((c) => c.id === tabId)) {
      if (item.id === 'clinic-config' || item.id === 'documents-library') {
        return {
          parent: item,
          tabs: item.children,
        };
      }
      const rootLabel =
        item.id === 'clinic-profile'
          ? 'Visão Geral'
          : item.id === 'professionals'
          ? 'Todos os Profissionais'
          : item.id === 'patients'
          ? 'Todos os Pacientes'
          : item.id === 'financial'
          ? 'Visão Geral'
          : item.id === 'clinical'
          ? 'Painel Clínico'
          : item.label;
      return {
        parent: item,
        tabs: [{ id: item.id, label: rootLabel }, ...item.children],
      };
    }
  }
  return null;
}

function defaultTabForRole(role: UserRole): string {
  switch (role) {
    case UserRole.PLATFORM_ADMIN:
      return 'clinics';
    case UserRole.CLINIC_MANAGER:
      return 'dashboard';
    case UserRole.RECEPTION:
      return 'queue';
    case UserRole.FINANCIAL:
      return 'financial';
    case UserRole.PROFESSIONAL:
      return 'prof-schedule';
    case UserRole.PATIENT:
      return 'home';
    default:
      return 'home';
  }
}

const MANAGER_SECTIONS: ReadonlySet<string> = new Set<ManagerSection>([
  'dashboard',
  'clinic-profile',
  'clinic-general',
  'clinic-identity',
  'clinic-config',
  'clinic-rules',
  'user-roles',
  'clinic-units',
  'clinic-specialties',
  'professionals',
  'register-professional',
  'approvals',
  'users',
]);

export default function App() {
  const publicSiteMatch =
    typeof window !== 'undefined'
      ? window.location.pathname.match(/^\/s\/([a-z0-9-]+)\/?$/i)
      : null;
  const publicSiteSlug = publicSiteMatch ? publicSiteMatch[1].toLowerCase() : null;

  const [user, setUser] = useState<AuthUserDTO | null>(null);
  const [booting, setBooting] = useState(!publicSiteSlug);
  const [activeTab, setActiveTab] = useState('home');
  const [launchAppointmentId, setLaunchAppointmentId] = useState<string | null>(null);
  const [launchPatientId, setLaunchPatientId] = useState<string | null>(null);
  const [launchDocContext, setLaunchDocContext] = useState<{
    patientId?: string;
    appointmentId?: string | null;
    clinicalRecordId?: string | null;
  } | null>(null);
  const [notifications, setNotifications] = useState<
    Array<{ id: string; title: string; message: string; readAt: string | null; createdAt: string }>
  >([]);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const showToast = (msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    window.setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 4500);
  };

  const loadNotifications = async () => {
    try {
      const res = await api.get<{ notifications?: typeof notifications }>('/api/v1/notifications');
      setNotifications(Array.isArray(res?.notifications) ? res.notifications : []);
    } catch {
      // ignore
    }
  };

  const refreshSession = async () => {
    try {
      const res = await api.get<{ user?: AuthUserDTO; csrfToken?: string }>('/api/v1/auth/me');
      const nextUser = res?.user;
      const nextRole = nextUser?.activeRole;
      if (!nextUser || !nextRole) {
        api.setTokens(null, null);
        setUser(null);
        return;
      }
      api.setTokens(res.csrfToken ?? null);
      setUser(nextUser);
      setActiveTab((prev) => {
        const validIds = getAllValidNavIds(getNavForRole(nextRole));
        return validIds.includes(prev) ? prev : defaultTabForRole(nextRole);
      });
      await loadNotifications();
    } catch {
      setUser(null);
    } finally {
      setBooting(false);
    }
  };

  useEffect(() => {
    if (publicSiteSlug) return;
    refreshSession();
  }, [publicSiteSlug]);

  const handleAuthenticated = (u: AuthUserDTO) => {
    if (!u?.activeRole) return;
    setUser(u);
    setActiveTab(defaultTabForRole(u.activeRole));
    loadNotifications();
  };

  const handleLogout = async () => {
    try {
      await api.post('/api/v1/auth/logout');
    } catch {
      // ignore
    }
    api.setTokens(null, null);
    setUser(null);
  };

  const handleSwitchRole = async (role: UserRole) => {
    try {
      await api.post('/api/v1/auth/switch-role', { role });
      await refreshSession();
      setActiveTab(defaultTabForRole(role));
      showToast('Papel ativo alternado com segurança.');
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Erro ao alternar papel.', 'error');
    }
  };

  if (publicSiteSlug) {
    return <PublicClinicSiteView slug={publicSiteSlug} />;
  }

  if (booting) {
    return (
      <div className="min-h-screen bg-[#F6F8F7] flex items-center justify-center">
        <div className="flex items-center gap-3 text-sm text-[#134E52] font-medium">
          <span className="w-5 h-5 border-2 border-[#134E52] border-t-transparent rounded-full animate-spin" />
          <span>Carregando {BRAND_CONFIG.appName}...</span>
        </div>
      </div>
    );
  }

  if (!user || !user.activeRole) {
    return <AuthPages onAuthenticated={handleAuthenticated} />;
  }

  const navItems = getNavForRole(user.activeRole);
  const defaultTab = defaultTabForRole(user.activeRole);
  const activeGroup = findActiveGroup(navItems, activeTab);
  const pageTitle = findNavLabel(navItems, activeTab) || BRAND_CONFIG.appName;
  const pageSubtitle = user.clinicName || 'Administração Global da Plataforma';

  const handleSelectTab = (nextTab: string) => {
    if (nextTab === 'clinic-config') setActiveTab('clinic-rules');
    else if (nextTab === 'financial' && user.activeRole === UserRole.RECEPTION) {
      setActiveTab('financial-insurances');
    } else if (nextTab === 'documents-library') {
      setActiveTab('documents-templates');
    } else setActiveTab(nextTab);
  };

  return (
    <>
      <ShellLayout
        user={user}
        clinicName={user.clinicName || BRAND_CONFIG.appName}
        clinicLogoUrl={user.clinicLogoUrl}
        clinicSlogan={user.clinicSlogan}
        isHomeTab={activeTab === defaultTab}
        hideTopBarTitle={Boolean(activeGroup) || activeTab === 'profile'}
        navItems={navItems}
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        onLogout={handleLogout}
        onSwitchRole={handleSwitchRole}
        notifications={notifications}
        onMarkAllRead={async () => {
          await api.post('/api/v1/notifications/read-all');
          loadNotifications();
        }}
        onSearch={async (q) => {
          const res = await api.get<{ results: any[] }>(`/api/v1/search?q=${encodeURIComponent(q)}`);
          return res.results;
        }}
        pageTitle={pageTitle}
        pageSubtitle={pageSubtitle}
      >
        {user.activeRole === UserRole.PROFESSIONAL && user.verificationStatus === 'IRREGULAR_ACKNOWLEDGED' && (
          <div className="mb-5 flex items-start gap-3 px-4 py-3.5 rounded-2xl bg-[#FFFDF8] border border-[#E5C98B] text-[#7D5718] text-xs">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#B88424]" />
            <div>
              <p className="font-semibold">Alerta de registro profissional pendente de regularização</p>
              <p className="mt-0.5">
                Seu registro no conselho de classe consta como não regular/validado. Este alerta permanecerá ativo até a regularização junto à gestão da clínica.
              </p>
            </div>
          </div>
        )}
        {activeGroup && (
          <div className="mb-6 bg-white rounded-2xl border border-[#E3EAE6] px-5 sm:px-6 pt-5 pb-4 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#E8F3EE] text-[#134E52] flex items-center justify-center shrink-0">
                <activeGroup.parent.icon className="w-5 h-5" />
              </div>
              <h1 className="font-display text-xl font-bold text-[#134E52] tracking-tight">
                {activeGroup.parent.label}
              </h1>
            </div>

            <nav
              aria-label={`Submenus de ${activeGroup.parent.label}`}
              className="flex flex-wrap items-center justify-start gap-2 pt-3 border-t border-[#EEF3F0]"
            >
              {activeGroup.tabs.map((sub) => {
                const active = activeTab === sub.id;
                return (
                  <button
                    key={sub.id}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setActiveTab(sub.id)}
                    className={`px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer border ${
                      active
                        ? 'bg-[#134E52] text-white border-[#134E52]'
                        : 'bg-[#F8FAF9] text-[#26332E] border-[#DCE5E0] hover:bg-[#E8F3EE] hover:border-[#388D72]/40 hover:text-[#134E52]'
                    }`}
                  >
                    {sub.label}
                  </button>
                );
              })}
            </nav>
          </div>
        )}
        {/* PLATFORM ADMIN */}
        {user.activeRole === UserRole.PLATFORM_ADMIN && activeTab === 'clinics' && (
          <PlatformAdminView onToast={showToast} />
        )}
        {user.activeRole === UserRole.PLATFORM_ADMIN && activeTab === 'platform-financial' && (
          <PlatformBillingView onToast={showToast} />
        )}

        {/* CLINIC MANAGER */}
        {user.activeRole === UserRole.CLINIC_MANAGER && MANAGER_SECTIONS.has(activeTab) && (
          <ManagerAndApprovalsView
            section={activeTab as ManagerSection}
            activeRole={user.activeRole}
            onNavigate={handleSelectTab}
            onClinicUpdated={refreshSession}
            onToast={showToast}
          />
        )}

        {user.activeRole === UserRole.PROFESSIONAL && activeTab === 'clinic-templates' && (
          <SpecialtyTemplatesView onToast={showToast} />
        )}

        {user.activeRole === UserRole.CLINIC_MANAGER && activeTab === 'clinic-subscription' && (
          <MySubscriptionView onToast={showToast} />
        )}

        {user.activeRole === UserRole.CLINIC_MANAGER && activeTab === 'clinic-site' && (
          <ClinicSiteEditorView onToast={showToast} />
        )}

        {/* RECEPTION APPROVALS (Patients only) */}
        {user.activeRole === UserRole.RECEPTION && activeTab === 'approvals' && (
          <ManagerAndApprovalsView
            section="approvals"
            activeRole={user.activeRole}
            onNavigate={setActiveTab}
            onToast={showToast}
          />
        )}

        {/* SCHEDULING & RECEPTION */}
        {(activeTab === 'queue' || activeTab === 'scheduling' || activeTab === 'prof-schedule') && (
          <SchedulingAndReceptionView
            mode={activeTab === 'queue' ? 'queue' : 'calendar'}
            activeRole={user.activeRole}
            onStartClinicalEncounter={(appointmentId) => {
              setLaunchAppointmentId(appointmentId);
              setActiveTab('clinical-consultation');
            }}
            onToast={showToast}
          />
        )}

        {/* PATIENTS */}
        {activeTab === 'patients' && (
          <PatientsView
            activeRole={user.activeRole}
            onOpenPatientChart={(patientId) => {
              setLaunchPatientId(patientId);
              setActiveTab('clinical-chart');
            }}
            onToast={showToast}
          />
        )}

        {/* FINANCIAL */}
        {(activeTab === 'financial' ||
          activeTab === 'financial-services' ||
          (activeTab === 'financial-insurances' &&
            (user.activeRole === UserRole.CLINIC_MANAGER || user.activeRole === UserRole.RECEPTION))) && (
          <FinancialView
            activeRole={user.activeRole}
            section={
              activeTab === 'financial-insurances'
                ? 'insurances'
                : activeTab === 'financial-services'
                ? 'services'
                : 'overview'
            }
            onToast={showToast}
          />
        )}

        {/* EXTRAORDINARY ACCESS */}
        {activeTab === 'extraordinary' && (
          <ExtraordinaryAndClinicalView
            mode="extraordinary"
            activeRole={user.activeRole}
            onToast={showToast}
          />
        )}

        {/* CLINICAL WORKSPACE (PART 2) */}
        {user.activeRole === UserRole.PROFESSIONAL &&
          [
            'clinical',
            'clinical-queue',
            'clinical-consultation',
            'clinical-chart',
            'clinical-shares',
            'clinical-templates',
          ].includes(activeTab) && (
            <ClinicalWorkspaceView
              section={activeTab as ClinicalSection}
              initialAppointmentId={launchAppointmentId}
              initialPatientId={launchPatientId}
              onClearLaunchContext={() => {
                setLaunchAppointmentId(null);
                setLaunchPatientId(null);
              }}
              onIssueDocument={(ctx) => {
                setLaunchDocContext(ctx);
                setActiveTab('documents-issue');
              }}
              onNavigate={setActiveTab}
              onToast={showToast}
            />
          )}

        {/* DOCUMENT LIBRARY, CUSTOM TEMPLATES & SIGNATURES (PART 4) */}
        {(user.activeRole === UserRole.RECEPTION || user.activeRole === UserRole.PROFESSIONAL) &&
          [
            'documents-library',
            'documents-templates',
            'documents-issue',
            'documents-verify',
            ...(user.activeRole === UserRole.PROFESSIONAL ? ['documents-cids'] : []),
          ].includes(activeTab) && (
            <DocumentLibraryView
              section={activeTab as DocumentLibrarySection}
              activeRole={user.activeRole}
              initialIssueContext={launchDocContext}
              onClearInitialContext={() => setLaunchDocContext(null)}
              onNavigate={handleSelectTab}
              onToast={showToast}
            />
          )}

        {/* PATIENT PORTAL */}
        {user.activeRole === UserRole.PATIENT &&
          ['home', 'appointments', 'professionals', 'documents'].includes(activeTab) && (
            <PatientPortalView
              user={user}
              section={activeTab as 'home' | 'appointments' | 'professionals' | 'documents'}
              onNavigate={setActiveTab}
              onToast={showToast}
            />
          )}

        {/* SECURITY & AUDIT */}
        {(activeTab === 'security' || activeTab === 'audit') && (
          <SecurityAndAuditView
            user={user}
            mode={activeTab as 'security' | 'audit'}
            onUserRefresh={refreshSession}
            onToast={showToast}
          />
        )}

        {/* PROFILE */}
        {activeTab === 'profile' && (
          <EditProfileView user={user} onUserRefresh={refreshSession} onToast={showToast} />
        )}
      </ShellLayout>

      {/* Non-intrusive Toast Feedback */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-lg border text-xs font-medium transition-all ${
            toast.type === 'error'
              ? 'bg-[#FDF2F2] border-[#F0C8C8] text-[#B84141]'
              : 'bg-[#134E52] border-[#0E3D41] text-white'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast.msg}</span>
        </div>
      )}
    </>
  );
}
