import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Headphones,
  LogOut,
  Menu,
  Search,
  ShieldCheck,
  UserCog,
  X,
} from 'lucide-react';
import { BRAND_CONFIG, ROLE_LABELS, type AuthUserDTO, type UserRole } from '@conectaclin/shared';
import { Modal, Button } from '@conectaclin/ui';

export interface NavSubItem {
  id: string;
  label: string;
}

export interface NavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badgeCount?: number;
  children?: NavSubItem[];
}

interface NotificationItem {
  id: string;
  title: string;
  message: string;
  readAt: string | null;
  createdAt: string;
}

interface SearchResult {
  type: string;
  id: string;
  title: string;
  subtitle: string;
  targetTab: string;
}

interface ShellLayoutProps {
  user: AuthUserDTO;
  clinicName: string;
  clinicLogoUrl?: string | null;
  clinicSlogan?: string | null;
  isHomeTab?: boolean;
  hideTopBarTitle?: boolean;
  navItems: NavItem[];
  activeTab: string;
  onSelectTab: (tab: string) => void;
  onLogout: () => void;
  onSwitchRole: (role: UserRole) => void;
  notifications: NotificationItem[];
  onMarkAllRead: () => void;
  onSearch: (query: string) => Promise<SearchResult[]>;
  pageTitle: string;
  pageSubtitle?: string;
  children: React.ReactNode;
}

export function ShellLayout({
  user,
  clinicName,
  clinicLogoUrl,
  clinicSlogan,
  isHomeTab = false,
  hideTopBarTitle = false,
  navItems,
  activeTab,
  onSelectTab,
  onLogout,
  onSwitchRole,
  notifications,
  onMarkAllRead,
  onSearch,
  pageTitle,
  pageSubtitle,
  children,
}: ShellLayoutProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [logoLoadError, setLogoLoadError] = useState(false);

  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const item of navItems) {
      if (item.children && (item.id === activeTab || item.children.some((c) => c.id === activeTab))) {
        initial[item.id] = true;
      }
    }
    return initial;
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);

  const searchRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const prevActiveTabRef = useRef(activeTab);

  useEffect(() => {
    setLogoLoadError(false);
  }, [clinicLogoUrl]);

  useEffect(() => {
    const prevTab = prevActiveTabRef.current;
    prevActiveTabRef.current = activeTab;
    for (const item of navItems) {
      if (!item.children) continue;
      const wasInGroup = item.id === prevTab || item.children.some((c) => c.id === prevTab);
      const isInGroup = item.id === activeTab || item.children.some((c) => c.id === activeTab);
      if (isInGroup && !wasInGroup) {
        setExpandedGroups((prev) => ({ ...prev, [item.id]: true }));
      }
    }
  }, [activeTab, navItems]);

  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (searchRef.current && !searchRef.current.contains(target)) {
        setSearchOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(target)) {
        setNotifOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(target)) {
        setProfileOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSearchOpen(false);
        setNotifOpen(false);
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const unreadCount = notifications.filter((n) => !n.readAt).length;

  const handleSearchChange = async (value: string) => {
    setSearchQuery(value);
    if (value.trim().length < 2) {
      setSearchResults([]);
      setSearchOpen(false);
      return;
    }
    try {
      const results = await onSearch(value.trim());
      setSearchResults(results);
      setSearchOpen(true);
    } catch {
      setSearchResults([]);
    }
  };

  const showClinicLogo = Boolean(clinicLogoUrl && !logoLoadError);
  const resolvedSlogan = user.tenantId
    ? clinicSlogan || 'Conectando Vidas'
    : pageSubtitle || 'Administração Global da Plataforma SaaS';

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#134E52] text-white select-none relative overflow-hidden">
      {/* Subtle bottom botanical wave */}
      <svg
        aria-hidden="true"
        viewBox="0 0 260 120"
        className="pointer-events-none absolute bottom-0 left-0 w-full opacity-20"
      >
        <path d="M0,70 C70,35 150,95 260,50 L260,120 L0,120 Z" fill="#0B3437" />
        <path d="M0,95 C90,65 180,110 260,82 L260,120 L0,120 Z" fill="#08282A" />
      </svg>

      {/* Brand Strip — darker background, centered and slightly raised */}
      <div className="relative flex items-center justify-center bg-[#0C383B] border-b border-white/10 px-4 pt-3 pb-3">
        <div className="flex items-center justify-center min-w-0">
          {collapsed ? (
            <div className="w-8 h-8 rounded-xl bg-[#E8F3EE]/15 flex items-center justify-center shrink-0">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M12 3C7.5 3 4 6.8 4 11.5C4 16.2 7.8 20.5 12 21C16.2 20.5 20 16.2 20 11.5C20 6.8 16.5 3 12 3Z"
                  fill="#F6D8BE"
                  fillOpacity="0.9"
                />
                <path
                  d="M12 7V17M12 12C12 9.8 14 8.2 16.2 8M12 13.5C12 11.5 10 10 7.8 9.8"
                  stroke="#134E52"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </svg>
            </div>
          ) : (
            <img
              src="/assets/aistudio/conexuclin_logo_white.png"
              alt={BRAND_CONFIG.appName}
              className="h-7 w-auto max-w-[164px] object-contain"
            />
          )}
        </div>
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-label={collapsed ? 'Expandir menu lateral' : 'Recolher menu lateral'}
          className="hidden lg:flex absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-[#B8D4D6] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 px-3 py-3 space-y-1 overflow-y-auto relative z-10" aria-label="Navegação principal">
        {navItems.map((item) => {
          const Icon = item.icon;
          const hasChildren = Boolean(item.children && item.children.length > 0);
          const isChildActive = Boolean(item.children?.some((c) => c.id === activeTab));
          const isActive = activeTab === item.id;
          const isExpanded = Boolean(expandedGroups[item.id]);

          return (
            <div key={item.id} className="space-y-0.5">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    if (hasChildren) {
                      if (isActive || isChildActive) {
                        setExpandedGroups((prev) => ({ ...prev, [item.id]: !isExpanded }));
                        if (!isActive) {
                          onSelectTab(item.id);
                        }
                      } else {
                        onSelectTab(item.id);
                        setExpandedGroups((prev) => ({ ...prev, [item.id]: true }));
                      }
                    } else {
                      onSelectTab(item.id);
                    }
                    setMobileOpen(false);
                  }}
                  title={collapsed ? item.label : undefined}
                  className={`flex-1 flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl text-sm transition-colors duration-150 cursor-pointer min-w-0 ${
                    isActive
                      ? 'bg-white/18 text-white font-medium'
                      : isChildActive
                      ? 'bg-white/10 text-white font-medium'
                      : 'text-[#D4E6E7] hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon className="w-[18px] h-[18px] shrink-0" />
                    {!collapsed && <span className="truncate whitespace-nowrap">{item.label}</span>}
                  </span>
                  {!collapsed && item.badgeCount && item.badgeCount > 0 ? (
                    <span className="text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded-md bg-[#E47056] text-white">
                      {item.badgeCount}
                    </span>
                  ) : null}
                </button>
                {!collapsed && hasChildren && (
                  <button
                    type="button"
                    aria-label={isExpanded ? `Recolher ${item.label}` : `Expandir ${item.label}`}
                    onClick={() =>
                      setExpandedGroups((prev) => ({ ...prev, [item.id]: !isExpanded }))
                    }
                    className="p-2 rounded-lg text-[#B8D4D6] hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                  >
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform duration-150 ${
                        isExpanded ? 'rotate-0' : '-rotate-90'
                      }`}
                    />
                  </button>
                )}
              </div>

              {!collapsed && hasChildren && isExpanded && (
                <div className="pl-5 space-y-0.5 pt-0.5 pb-1">
                  {item.children!.map((sub) => {
                    const subActive = activeTab === sub.id;
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => {
                          onSelectTab(sub.id);
                          setMobileOpen(false);
                        }}
                        className={`w-full flex items-center gap-2.5 pl-4 pr-3 py-2 rounded-lg text-[13px] transition-colors duration-150 cursor-pointer ${
                          subActive
                            ? 'bg-white/16 text-white font-medium'
                            : 'text-[#C6DEE0] hover:bg-white/8 hover:text-white'
                        }`}
                      >
                        <span className="truncate whitespace-nowrap">{sub.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {/* Support Button Only */}
      <div className="p-3 relative z-10 border-t border-white/10">
        <button
          type="button"
          onClick={() => setHelpOpen(true)}
          title="Suporte"
          className={`w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-[#F6D8BE] hover:bg-[#F1CBA9] text-[#134E52] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            collapsed ? 'px-0' : ''
          }`}
        >
          <Headphones className="w-4 h-4 shrink-0" />
          {!collapsed && <span>Suporte</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F6F8F7] text-[#26332E]">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 transition-[width] duration-200 ${
          collapsed ? 'w-[76px]' : 'w-[258px]'
        }`}
      >
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-[264px] h-full">{sidebarContent}</div>
          <div
            className="flex-1 bg-black/35"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 bg-[#F6F8F7]/90 backdrop-blur-sm border-b border-[#E3EAE6] px-4 sm:px-7 py-3">
          <div className="max-w-[1360px] mx-auto flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Abrir menu"
                className="lg:hidden p-2 rounded-xl bg-white border border-[#E3EAE6] text-[#26332E] cursor-pointer"
              >
                <Menu className="w-4 h-4" />
              </button>

              {/* Clinic Logo OR Clinic Name + Slogan */}
              <div className="flex items-center gap-3.5 min-w-0">
                {showClinicLogo ? (
                  <img
                    src={clinicLogoUrl!}
                    alt={clinicName}
                    referrerPolicy="no-referrer"
                    onError={() => setLogoLoadError(true)}
                    className="h-9 sm:h-10 w-auto max-w-[200px] object-contain shrink-0"
                  />
                ) : (
                  <div className="min-w-0">
                    <h1 className="font-display text-base sm:text-lg font-bold text-[#134E52] truncate leading-tight">
                      {clinicName}
                    </h1>
                    {resolvedSlogan && (
                      <p className="text-xs text-[#68756F] truncate leading-tight mt-0.5">
                        {resolvedSlogan}
                      </p>
                    )}
                  </div>
                )}

                {!isHomeTab && !hideTopBarTitle && (
                  <>
                    <span className="hidden sm:block h-6 w-px bg-[#DCE5E0] shrink-0" aria-hidden="true" />
                    <span className="hidden sm:block text-sm font-semibold text-[#26332E] truncate">
                      {pageTitle}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {/* Global Permission-Scoped Search */}
              <div ref={searchRef} className="relative hidden md:block w-64">
                <Search className="w-4 h-4 text-[#68756F] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => handleSearchChange(e.target.value)}
                  onFocus={() => searchResults.length > 0 && setSearchOpen(true)}
                  placeholder="Buscar paciente, profissional..."
                  className="w-full pl-9 pr-8 py-2 text-xs bg-white border border-[#E3EAE6] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#388D72]/25 focus:border-[#388D72]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="Limpar busca"
                    onClick={() => {
                      setSearchQuery('');
                      setSearchResults([]);
                      setSearchOpen(false);
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#68756F] hover:text-[#26332E] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                {searchOpen && (
                  <div className="absolute left-0 right-0 mt-1.5 bg-white rounded-xl border border-[#E3EAE6] shadow-lg py-1.5 z-40">
                    {searchResults.length === 0 ? (
                      <p className="px-3.5 py-2 text-xs text-[#68756F]">Nenhum resultado encontrado.</p>
                    ) : (
                      searchResults.map((r) => (
                        <button
                          key={`${r.type}-${r.id}`}
                          type="button"
                          onClick={() => {
                            onSelectTab(r.targetTab);
                            setSearchOpen(false);
                          }}
                          className="w-full text-left px-3.5 py-2 hover:bg-[#F3F6F5] transition-colors cursor-pointer"
                        >
                          <p className="text-xs font-medium text-[#26332E]">{r.title}</p>
                          <p className="text-[11px] text-[#68756F]">{r.subtitle}</p>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>

              {/* Notifications */}
              <div ref={notifRef} className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setNotifOpen((o) => !o);
                    setProfileOpen(false);
                    setSearchOpen(false);
                  }}
                  aria-label="Notificações"
                  className="relative w-10 h-10 rounded-xl bg-white border border-[#E3EAE6] flex items-center justify-center text-[#26332E] hover:bg-[#F3F6F5] transition-colors cursor-pointer"
                >
                  <Bell className="w-4 h-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#E47056] text-white text-[10px] font-mono font-semibold flex items-center justify-center tabular-nums">
                      {unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-80 bg-white rounded-2xl border border-[#E3EAE6] shadow-xl z-40 overflow-hidden">
                    <div className="flex items-center justify-between px-4 py-3 border-b border-[#E3EAE6]">
                      <span className="text-xs font-semibold text-[#26332E]">Notificações</span>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={onMarkAllRead}
                          className="text-[11px] font-medium text-[#388D72] hover:underline cursor-pointer"
                        >
                          Marcar todas como lidas
                        </button>
                      )}
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-[#EEF3F0]">
                      {notifications.length === 0 ? (
                        <p className="px-4 py-6 text-xs text-center text-[#68756F]">
                          Nenhuma notificação no momento.
                        </p>
                      ) : (
                        notifications.map((n) => (
                          <div key={n.id} className={`px-4 py-3 ${!n.readAt ? 'bg-[#F3F9F6]' : ''}`}>
                            <p className="text-xs font-semibold text-[#26332E]">{n.title}</p>
                            <p className="text-xs text-[#68756F] mt-0.5 leading-relaxed">{n.message}</p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* User Profile — ONLY rounded-corner rectangular photo in topbar; name inside dropdown */}
              <div ref={profileRef} className="relative">
                <button
                  type="button"
                  aria-label="Menu do usuário"
                  onClick={() => {
                    setProfileOpen((o) => !o);
                    setNotifOpen(false);
                    setSearchOpen(false);
                  }}
                  className="flex items-center justify-center p-0.5 rounded-xl bg-white border border-[#DCE5E0] hover:border-[#388D72] transition-colors cursor-pointer"
                >
                  {user.avatarUrl ? (
                    <img
                      src={user.avatarUrl}
                      alt={user.name}
                      referrerPolicy="no-referrer"
                      className="w-11 h-9 rounded-[10px] object-cover"
                    />
                  ) : (
                    <div className="w-11 h-9 rounded-[10px] bg-[#E8F3EE] text-[#134E52] text-xs font-semibold flex items-center justify-center">
                      {user.name
                        .split(' ')
                        .slice(0, 2)
                        .map((s) => s[0])
                        .join('')}
                    </div>
                  )}
                </button>

                {profileOpen && (
                  <div className="absolute right-0 mt-2 w-64 bg-white rounded-2xl border border-[#E3EAE6] shadow-xl z-40 py-2">
                    <div className="px-4 py-2.5 border-b border-[#E3EAE6]">
                      <p className="text-xs font-semibold text-[#26332E] truncate">{user.name}</p>
                      <p className="text-[11px] font-medium text-[#134E52] truncate">
                        {ROLE_LABELS[user.activeRole]}
                      </p>
                      <p className="text-[11px] text-[#68756F] truncate">{user.email}</p>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        onSelectTab('profile');
                        setProfileOpen(false);
                      }}
                      className="w-full flex items-center gap-2.5 px-4 py-2 text-xs text-[#26332E] hover:bg-[#F3F6F5] cursor-pointer"
                    >
                      <UserCog className="w-4 h-4 text-[#134E52]" />
                      <span>Editar Perfil</span>
                    </button>

                    {user.roles.length > 1 && (
                      <div className="px-4 py-2 border-y border-[#E3EAE6]">
                        <p className="text-[11px] font-medium text-[#68756F] mb-1.5">Alternar papel ativo</p>
                        <div className="space-y-1">
                          {user.roles.map((r) => (
                            <button
                              key={r}
                              type="button"
                              onClick={() => {
                                onSwitchRole(r);
                                setProfileOpen(false);
                              }}
                              className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs cursor-pointer ${
                                r === user.activeRole
                                  ? 'bg-[#E8F3EE] text-[#134E52] font-medium'
                                  : 'text-[#26332E] hover:bg-[#F3F6F5]'
                              }`}
                            >
                              {ROLE_LABELS[r]}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        onSelectTab('security');
                        setProfileOpen(false);
                      }}
                      className="w-full flex items-center gap-2.5 px-4 py-2 text-xs text-[#26332E] hover:bg-[#F3F6F5] cursor-pointer"
                    >
                      <ShieldCheck className="w-4 h-4 text-[#388D72]" />
                      <span>Segurança, MFA e Sessões</span>
                    </button>
                    <button
                      type="button"
                      onClick={onLogout}
                      className="w-full flex items-center gap-2.5 px-4 py-2 text-xs text-[#C45151] hover:bg-[#FDF2F2] cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Sair da conta</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 px-4 sm:px-7 py-6">
          <div className="max-w-[1360px] mx-auto">{children}</div>
        </main>
      </div>

      {/* Help / Suporte Modal */}
      <Modal
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        title="Atendimento e Suporte"
        subtitle={clinicName}
        maxWidth="sm"
      >
        <div className="space-y-4 text-sm text-[#26332E]">
          <p className="text-[#68756F] leading-relaxed">
            Em caso de dúvidas sobre agendamentos, confirmações, documentação ou suporte técnico da plataforma{' '}
            <strong>{BRAND_CONFIG.appName}</strong>, utilize nossos canais oficiais:
          </p>
          <div className="p-4 rounded-xl bg-[#F6F8F7] border border-[#E3EAE6] space-y-2 text-xs">
            <p>
              <span className="text-[#68756F]">Telefone de suporte:</span>{' '}
              <strong className="font-mono">{BRAND_CONFIG.supportPhone}</strong>
            </p>
            <p>
              <span className="text-[#68756F]">E-mail:</span>{' '}
              <strong>{BRAND_CONFIG.supportEmail}</strong>
            </p>
          </div>
          <div className="flex justify-end">
            <Button onClick={() => setHelpOpen(false)}>Fechar</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
