import { useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  CalendarDays,
  CreditCard,
  Droplets,
  Gauge,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Search,
  Settings,
  Sprout,
  Sun,
  Tablet,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import type { DashboardSection, WorkspaceMode } from '../types';
import { useTheme } from '../lib/theme';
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
  activeIncidentsCount: number;
  unreadNotificationsCount: number;
  isOnline: boolean;
  offlinePendingCount: number;
  onOpenNotifications: () => void;
  children: ReactNode;
}

interface NavItem {
  id: DashboardSection;
  label: string;
  icon: typeof LayoutDashboard;
}

const PRIMARY_NAV: NavItem[] = [
  { id: 'overview', label: 'Boshqaruv', icon: LayoutDashboard },
  { id: 'fields', label: 'Dalalar', icon: Sprout },
  { id: 'farmers', label: 'Fermerlar', icon: Users },
  { id: 'schedule', label: 'Jadval', icon: CalendarDays },
  { id: 'tablets', label: 'Xodimlar', icon: Tablet },
];

const CONTROL_NAV: NavItem[] = [
  { id: 'hydroposts', label: 'Gidropostlar', icon: Gauge },
  { id: 'billing', label: 'Hisob-kitob', icon: CreditCard },
  { id: 'incidents', label: 'Avariyalar', icon: AlertTriangle },
  { id: 'analytics', label: 'Hisobotlar', icon: BarChart3 },
];

const SECTION_TITLES: Partial<Record<DashboardSection, string>> = {
  overview: 'Boshqaruv',
  fields: 'Dalalar',
  farmers: 'Fermerlar',
  schedule: 'Sug‘orish jadvali',
  tablets: 'Xodimlar',
  hydroposts: 'Gidropostlar',
  billing: 'Hisob-kitob',
  incidents: 'Avariyalar',
  photos: 'Foto-isbotlar',
  analytics: 'Hisobotlar',
  settings: 'Sozlamalar',
};

export function AppShell({
  mode,
  activeSection,
  onSectionChange,
  globalSearch,
  onGlobalSearchChange,
  farmersCount,
  operatorsCount,
  activeIncidentsCount,
  unreadNotificationsCount,
  isOnline,
  offlinePendingCount,
  onOpenNotifications,
  children,
}: AppShellProps) {
  const { profile, isDispatcherOrAdmin, signOutUser } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const effectiveSection: DashboardSection =
    activeSection === 'photos' ? 'analytics' : activeSection;

  const countFor = (id: DashboardSection): number | null => {
    if ((id === 'fields' || id === 'farmers') && farmersCount > 0) return farmersCount;
    if (id === 'tablets' && operatorsCount > 0) return operatorsCount;
    if (id === 'incidents' && activeIncidentsCount > 0) return activeIncidentsCount;
    return null;
  };

  const renderNavButton = (item: NavItem, closeDrawer = false) => {
    const Icon = item.icon;
    const isActive = effectiveSection === item.id;
    const count = countFor(item.id);
    const isAlert = item.id === 'incidents' && activeIncidentsCount > 0;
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
            ? 'bg-sky-500/15 text-sky-300'
            : 'text-slate-400 hover:text-slate-100 hover:bg-[#172033]'
        }`}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <Icon className="w-4 h-4 shrink-0" />
          <span className="truncate">{item.label}</span>
        </span>
        {count !== null && (
          <span
            className={`text-xs font-mono tabular-nums shrink-0 ${
              isAlert ? 'text-rose-400 font-semibold' : 'text-slate-500'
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
      <nav className="flex-1 p-3 space-y-5 overflow-y-auto">
        <div className="space-y-0.5">
          <div className="px-3 pb-1 text-[11px] font-medium text-slate-500">
            Asosiy
          </div>
          {PRIMARY_NAV.map((item) => renderNavButton(item, closeDrawer))}
        </div>

        <div className="space-y-0.5">
          <div className="px-3 pb-1 text-[11px] font-medium text-slate-500">
            Nazorat
          </div>
          {CONTROL_NAV.map((item) => renderNavButton(item, closeDrawer))}
        </div>
      </nav>

      <div className="p-3 border-t border-[#1E293B] space-y-1">
        {renderNavButton(
          { id: 'settings', label: 'Sozlamalar', icon: Settings },
          closeDrawer
        )}
        <div className="px-3 pt-2 flex items-center justify-between text-xs text-slate-500">
          <span>Aloqa</span>
          <span className={isOnline ? 'text-emerald-400 font-medium' : 'text-amber-400 font-medium'}>
            {isOnline ? 'Onlayn' : 'Oflayn'}
            {offlinePendingCount > 0 ? ` · ${offlinePendingCount}` : ''}
          </span>
        </div>
      </div>
    </>
  );

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 flex">
      {/* Desktop Sidebar */}
      {mode === 'dashboard' && isDispatcherOrAdmin && (
        <aside className="hidden lg:flex lg:flex-col w-56 shrink-0 bg-[#0F172A] border-r border-[#1E293B] print:hidden">
          <div className="h-16 px-4 border-b border-[#1E293B] flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400 shrink-0">
              <Droplets className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-100 truncate">
                Suv Ta’minoti
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                Paxtachi tumani
              </div>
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
          <aside className="relative w-64 max-w-[82vw] bg-[#0F172A] border-r border-[#1E293B] flex flex-col h-full">
            <div className="h-16 px-4 border-b border-[#1E293B] flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-100">Bo‘limlar</span>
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
        <header className="h-16 px-4 lg:px-6 border-b border-[#1E293B] bg-[#0F172A]/95 flex items-center justify-between gap-4 shrink-0 print:hidden">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            {mode === 'dashboard' && isDispatcherOrAdmin ? (
              <>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(true)}
                  className="lg:hidden p-2 rounded-lg text-slate-300 hover:bg-[#172033]"
                  aria-label="Menyuni ochish"
                >
                  <Menu className="w-5 h-5" />
                </button>
                <h1 className="hidden xl:block text-sm font-semibold text-slate-100 whitespace-nowrap pr-2">
                  {SECTION_TITLES[activeSection] ?? 'Boshqaruv'}
                </h1>
              </>
            ) : (
              <div className="flex items-center gap-2 shrink-0">
                <div className="w-8 h-8 rounded-lg bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400">
                  <Droplets className="w-4 h-4" />
                </div>
                <span className="text-sm font-semibold text-slate-100 hidden sm:inline whitespace-nowrap">
                  Dala Planshet
                </span>
              </div>
            )}

            <div className="relative max-w-sm w-full hidden sm:block">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={globalSearch}
                onChange={(e) => onGlobalSearchChange(e.target.value)}
                placeholder="Fermer, kontur yoki xodim..."
                className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#111827] border border-[#1E293B] text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500/60"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <PWAInstallButton />

            <button
              type="button"
              onClick={toggleTheme}
              className="h-9 px-2.5 rounded-lg bg-[#111827] border border-[#1E293B] hover:border-sky-500/40 text-slate-200 inline-flex items-center gap-1.5 text-xs font-medium transition-colors whitespace-nowrap"
              title={theme === 'dark' ? 'Kun rejimiga o‘tish' : 'Tun rejimiga o‘tish'}
              aria-label={theme === 'dark' ? 'Kun rejimi' : 'Tun rejimi'}
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="w-3.5 h-3.5 text-amber-400" />
                  <span className="hidden sm:inline">Kun</span>
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-sky-500" />
                  <span className="hidden sm:inline">Tun</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onOpenNotifications}
              className="relative p-2 rounded-lg text-slate-300 hover:bg-[#172033] transition-colors"
              aria-label="Bildirishnomalar"
            >
              <Bell className="w-4 h-4" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-rose-500 text-[11px] font-mono font-semibold text-white flex items-center justify-center">
                  {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                </span>
              )}
            </button>

            <span className="hidden xl:inline text-xs text-slate-400 whitespace-nowrap pl-1">
              {profile?.displayName}
            </span>

            <button
              type="button"
              onClick={() => void signOutUser()}
              className="p-2 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-[#172033] transition-colors"
              aria-label="Chiqish"
              title="Chiqish"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        <main className="flex-1 min-w-0 p-4 lg:p-6 overflow-y-auto print:p-0 print:overflow-visible">
          {children}
        </main>
      </div>

      {!isOnline && (
        <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 shadow-xl print:hidden">
          <WifiOff className="w-4 h-4 shrink-0" />
          Oflayn rejim
          {offlinePendingCount > 0 ? ` · ${offlinePendingCount} ta navbatda` : ''}
        </div>
      )}
    </div>
  );
}
