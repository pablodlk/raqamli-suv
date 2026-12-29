import { useEffect, useState, type ReactNode } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  Camera,
  Droplets,
  Gauge,
  LayoutDashboard,
  LogOut,
  Menu,
  MonitorSmartphone,
  Moon,
  Search,
  Settings,
  Sun,
  IdCard,
  Tablet,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import type { DashboardSection, UserRole, WorkspaceMode } from '../types';
import { formatUzTimestamp } from '../lib/geo';
import { LANGUAGES, setLang, t, useLang, type Lang, type TextKey, tName } from '../lib/i18n';
import { useThemeMode, type ThemeMode } from '../lib/theme';
import { useAuth } from './AuthProvider';
import { PWAInstallButton } from './PWAInstallButton';

interface AppShellProps {
  mode: WorkspaceMode;
  activeSection: DashboardSection;
  onSectionChange: (section: DashboardSection) => void;
  globalSearch: string;
  onGlobalSearchChange: (q: string) => void;
  farmersCount: number;
  operatorsCount: number;
  staffCount: number;
  onlineOperatorsCount: number;
  activeIncidentsCount: number;
  /** Corrections waiting for the admin. */
  pendingRequestsCount: number;
  /** Invented records are on the screen, and everyone looking at it should know. */
  isDemo: boolean;
  unreadNotificationsCount: number;
  isOnline: boolean;
  offlinePendingCount: number;
  onOpenNotifications: () => void;
  /** Pinned under the section, along the bottom edge. */
  footer?: ReactNode;
  children: ReactNode;
}

interface NavItem {
  id: DashboardSection;
  label: TextKey;
  icon: typeof LayoutDashboard;
}

const NAV: NavItem[] = [
  { id: 'overview', label: 'Boshqaruv', icon: LayoutDashboard },
  { id: 'live', label: 'Batafsil hisobot (live)', icon: Activity },
  { id: 'requests', label: 'Bildirishnomalar', icon: Bell },
  { id: 'farmers', label: 'Fermer xo‘jaliklari', icon: Users },
  { id: 'tablets', label: 'Xodimlar', icon: IdCard },
  { id: 'hydroposts', label: 'Suv nazorati, gidropostlar', icon: Gauge },
  { id: 'fields', label: 'Suv sarfi hisobi', icon: Droplets },
  { id: 'incidents', label: 'Avariya va to‘xtatishlar', icon: AlertTriangle },
  { id: 'photos', label: 'Dala ko‘zgusi', icon: Camera },
  { id: 'analytics', label: 'Tahlil va hisobotlar', icon: BarChart3 },
  { id: 'settings', label: 'Tizim sozlamalari', icon: Settings },
];

const THEME_LOOK: Record<ThemeMode, { label: TextKey; icon: typeof Sun; cls: string }> = {
  light: { label: 'Kun', icon: Sun, cls: 'text-amber-400' },
  dark: { label: 'Tun', icon: Moon, cls: 'text-sky-400' },
  auto: { label: 'Avto', icon: MonitorSmartphone, cls: 'text-emerald-400' },
};

const ROLE_LABEL: Record<UserRole, TextKey> = {
  admin: 'Administrator',
  dispatcher: 'Dispetcher',
  operator: 'Operator',
};

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 10_000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <span className="hidden 2xl:inline text-sm text-slate-300 tabular-nums whitespace-nowrap">
      {formatUzTimestamp(now)}
    </span>
  );
}

export function AppShell({
  mode,
  activeSection,
  onSectionChange,
  globalSearch,
  onGlobalSearchChange,
  farmersCount,
  operatorsCount,
  staffCount,
  onlineOperatorsCount,
  activeIncidentsCount,
  pendingRequestsCount,
  isDemo,
  unreadNotificationsCount,
  isOnline,
  offlinePendingCount,
  onOpenNotifications,
  footer,
  children,
}: AppShellProps) {
  const { profile, isDispatcherOrAdmin, signOutUser } = useAuth();
  const { mode: themeMode, cycleMode } = useThemeMode();
  const lang = useLang();
  const themeLook = THEME_LOOK[themeMode];
  const ThemeIcon = themeLook.icon;
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Another section starts at its top, not where the previous one was scrolled to
  useEffect(() => {
    window.scrollTo(0, 0);
    document.querySelector('main')?.scrollTo(0, 0);
  }, [activeSection]);

  const countFor = (id: DashboardSection): number | null => {
    if (id === 'farmers' && farmersCount > 0) return farmersCount;
    if (id === 'tablets' && staffCount > 0) return staffCount;
    if (id === 'requests' && pendingRequestsCount > 0) return pendingRequestsCount;
    if (id === 'incidents' && activeIncidentsCount > 0) return activeIncidentsCount;
    return null;
  };

  const renderNavButton = (item: NavItem, closeDrawer = false) => {
    const Icon = item.icon;
    const isActive = activeSection === item.id || (item.id === 'fields' && activeSection === 'schedule');
    const count = countFor(item.id);
    const isAlert = (item.id === 'incidents' || item.id === 'requests') && count !== null;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => {
          onSectionChange(item.id);
          if (closeDrawer) setDrawerOpen(false);
        }}
        className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
          isActive
            ? 'bg-sky-500 text-slate-950 font-semibold'
            : 'text-slate-300 hover:text-slate-100 hover:bg-elevated'
        }`}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <Icon className="w-4 h-4 shrink-0" />
          <span className="text-left leading-tight whitespace-normal">{t(item.label)}</span>
        </span>
        {count !== null && (
          <span
            className={`min-w-6 px-1.5 rounded-full border text-center text-xs tabular-nums shrink-0 ${
              isActive
                ? 'bg-canvas border-line text-slate-100 font-semibold'
                : isAlert
                ? 'bg-rose-500/15 border-rose-500/40 text-rose-400 font-semibold'
                : 'bg-canvas border-line text-slate-400'
            }`}
          >
            {count}
          </span>
        )}
      </button>
    );
  };

  const renderSidebarContent = (closeDrawer = false) => (
    <>
      <nav className="flex-1 p-3 space-y-0.5 overflow-y-auto">{NAV.map((item) => renderNavButton(item, closeDrawer))}</nav>

      <div className="p-3">
        <div className="p-3 rounded-lg bg-surface border border-line flex items-start gap-2.5 text-xs">
          <Tablet className="w-4 h-4 mt-0.5 shrink-0 text-sky-400" />
          <div className="min-w-0 space-y-0.5">
            <div className="font-semibold text-slate-100">
              {t('{n} ta planshet aloqada', { n: onlineOperatorsCount })}
            </div>
            <div className="text-slate-400">{t('Jami: {n}', { n: operatorsCount })}</div>
            <div className={isOnline ? 'text-emerald-400' : 'text-amber-400'}>
              {isOnline ? t('Server bilan aloqa bor') : t('Oflayn')}
              {offlinePendingCount > 0 ? ` · ${offlinePendingCount}` : ''}
            </div>
          </div>
        </div>
      </div>
    </>
  );

  return (
    <div className="h-screen h-dvh overflow-hidden bg-canvas text-slate-100 flex print:h-auto print:overflow-visible">
      {/* Desktop Sidebar */}
      {mode === 'dashboard' && isDispatcherOrAdmin && (
        <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 bg-panel border-r border-line print:hidden">
          <div className="px-4 py-4 border-b border-line space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400 shrink-0">
                <Droplets className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold uppercase leading-tight text-slate-100">{t('Suv Ta’minoti')}</div>
                <div className="text-xs text-slate-400 truncate">{t('Paxtachi tumani')}</div>
              </div>
            </div>
            <div
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-xs font-medium ${
                isOnline
                  ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-400'
                  : 'bg-amber-500/10 border-amber-500/40 text-amber-400'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-current" />
              {isOnline
                ? t('Tizim onlayn · {n}/{total} planshet', { n: onlineOperatorsCount, total: operatorsCount })
                : t('Oflayn')}
            </div>
          </div>

          {renderSidebarContent(false)}
        </aside>
      )}

      {/* Mobile Drawer */}
      {drawerOpen && mode === 'dashboard' && isDispatcherOrAdmin && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative w-64 max-w-[82vw] bg-panel border-r border-line flex flex-col h-full">
            <div className="h-16 px-4 border-b border-line flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-100">{t('Bo‘limlar')}</span>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="p-2 rounded-lg text-slate-400 hover:text-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 px-4 lg:px-6 border-b border-line bg-panel/95 flex items-center justify-between gap-4 shrink-0 print:hidden">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            {mode === 'dashboard' && isDispatcherOrAdmin ? (
              <>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(true)}
                  className="lg:hidden p-2 rounded-lg text-slate-300 hover:bg-elevated"
                  aria-label={t('Menyuni ochish')}
                >
                  <Menu className="w-5 h-5" />
                </button>
                <h1 className="hidden xl:block text-sm font-semibold text-slate-100 whitespace-nowrap pr-2">
                  {t(NAV.find((x) => x.id === (activeSection === 'schedule' ? 'fields' : activeSection))?.label ?? 'Boshqaruv')}
                </h1>
              </>
            ) : (
              <div className="flex items-center gap-2 shrink-0">
                <div className="w-8 h-8 rounded-lg bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400">
                  <Droplets className="w-4 h-4" />
                </div>
                <span className="text-sm font-semibold text-slate-100 hidden sm:inline whitespace-nowrap">
                  {t('Dala Planshet')}
                </span>
              </div>
            )}

            <div className="relative max-w-sm w-full hidden sm:block">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={globalSearch}
                onChange={(e) => onGlobalSearchChange(e.target.value)}
                placeholder={t('Fermer, kontur yoki xodim...')}
                className="w-full h-9 pl-9 pr-3 rounded-lg bg-surface border border-line text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500/60"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {isDemo && mode === 'dashboard' && (
              <span className="hidden md:inline px-2.5 py-1 rounded-md bg-amber-500/10 border border-amber-500/40 text-xs font-semibold text-amber-400 whitespace-nowrap">
                {t('Namoyish ma’lumotlari')}
              </span>
            )}
            {mode === 'dashboard' && <Clock />}

            <PWAInstallButton />

            <select
              value={lang}
              onChange={(e) => setLang(e.target.value as Lang)}
              aria-label={t('Til')}
              className="h-9 px-1.5 rounded-lg bg-surface border border-line hover:border-sky-500/40 text-xs font-medium text-slate-200"
            >
              {LANGUAGES.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={cycleMode}
              className="h-9 px-2.5 rounded-lg bg-surface border border-line hover:border-sky-500/40 text-slate-200 inline-flex items-center gap-1.5 text-xs font-medium transition-colors whitespace-nowrap"
              title={t('Ko‘rinish: Tun, Kun yoki Avto (qurilma sozlamasiga qarab)')}
              aria-label={`${t('Ko‘rinish')}: ${t(themeLook.label)}`}
            >
              <ThemeIcon className={`w-3.5 h-3.5 ${themeLook.cls}`} />
              <span className="hidden sm:inline">{t(themeLook.label)}</span>
            </button>

            <button
              type="button"
              onClick={onOpenNotifications}
              className="relative p-2 rounded-lg text-slate-300 hover:bg-elevated transition-colors"
              aria-label={t('Bildirishnomalar')}
            >
              <Bell className="w-4 h-4" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-rose-500 text-[11px] font-mono font-semibold text-white flex items-center justify-center">
                  {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                </span>
              )}
            </button>

            {profile && (
              <span className="hidden xl:flex items-center gap-2 pl-1">
                <span className="w-8 h-8 rounded-full bg-sky-500/15 border border-sky-500/30 text-sky-300 text-xs font-bold inline-flex items-center justify-center shrink-0">
                  {tName(profile.displayName)
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((part) => part[0]?.toUpperCase())
                    .join('')}
                </span>
                <span className="leading-tight whitespace-nowrap">
                  <span className="block text-xs font-semibold text-slate-100">{tName(profile.displayName)}</span>
                  <span className="block text-[11px] text-slate-400">{t(ROLE_LABEL[profile.role])}</span>
                </span>
              </span>
            )}

            <button
              type="button"
              onClick={() => void signOutUser()}
              className="p-2 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-elevated transition-colors"
              aria-label={t('Chiqish')}
              title={t('Chiqish')}
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        <main className="flex-1 min-w-0 p-4 lg:p-6 overflow-y-auto print:p-0 print:overflow-visible">
          {children}
        </main>
        {footer}
      </div>

      {!isOnline && (
        <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 shadow-xl print:hidden">
          <WifiOff className="w-4 h-4 shrink-0" />
          {t('Oflayn rejim')}
          {offlinePendingCount > 0 ? ` · ${t('{n} ta navbatda', { n: offlinePendingCount })}` : ''}
        </div>
      )}
    </div>
  );
}
