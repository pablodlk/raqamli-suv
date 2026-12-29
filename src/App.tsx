import { useEffect, useRef, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { AuthProvider, useAuth } from './components/AuthProvider';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginScreen } from './components/LoginScreen';
import { AppShell } from './components/AppShell';
import { DashboardOverview } from './components/DashboardOverview';
import { LiveReportView } from './components/LiveReportView';
import { FieldsView } from './components/FieldsView';
import { CanalChiefView } from './components/CanalChiefView';
import { TabletView } from './components/TabletView';
import { FarmersView } from './components/FarmersView';
import { ScheduleView } from './components/ScheduleView';
import { TabletsView } from './components/TabletsView';
import { HydropostsView } from './components/HydropostsView';
import { IncidentsView } from './components/IncidentsView';
import { AnalyticsView } from './components/AnalyticsView';
import { PhotosView } from './components/PhotosView';
import { RequestsView } from './components/RequestsView';
import { SettingsView } from './components/SettingsView';
import { AlertBar, StatusStrip } from './components/StatusStrip';
import { Segments } from './components/ui';
import { useWorkspaceData } from './hooks/useWorkspaceData';
import { patchDocRecord } from './lib/dataOps';
import { isSampleFarmer } from './lib/localStore';
import { usePendingItems } from './hooks/usePendingItems';
import { setLang, t, tData, useLang } from './lib/i18n';
import type { DashboardSection, WorkspaceMode } from './types';

function MainApp() {
  const { authReady, profile, isDispatcherOrAdmin, isLocalSession } = useAuth();
  const data = useWorkspaceData();
  useLang(); // a new language redraws everything below
  const mode: WorkspaceMode = isDispatcherOrAdmin ? 'dashboard' : 'tablet';
  const [activeSection, setActiveSection] = useState<DashboardSection>('overview');
  const [globalSearch, setGlobalSearch] = useState('');
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const pendingItems = usePendingItems();
  const [notifOpen, setNotifOpen] = useState(false);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    if (!authReady || !profile || !isDispatcherOrAdmin) return;
    setActiveSection('overview');
  }, [authReady, profile?.uid, isDispatcherOrAdmin]);

  // The tablet screen exists only in Latin Uzbek so far; another language would give a mixed screen
  useEffect(() => {
    if (profile && mode === 'tablet') setLang('uz');
  }, [profile, mode]);

  // Read new messages aloud on the tablet: the operator's hands and eyes are often busy
  const announced = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (data.loading || !profile || mode !== 'tablet') return;
    const known = announced.current;
    announced.current = new Set(data.notifications.map((n) => n.id));
    if (!known || !('speechSynthesis' in window)) return;
    for (const n of data.notifications) {
      if (known.has(n.id) || n.read) continue;
      const speech = new SpeechSynthesisUtterance(n.body);
      speech.lang = 'uz-UZ';
      window.speechSynthesis.speak(speech);
    }
  }, [data.loading, data.notifications, mode, profile]);

  const openNotifications = () => {
    if (mode === 'dashboard') setActiveSection('requests');
    else setNotifOpen(true);
    for (const n of data.notifications) {
      if (!n.read && (n.targetUid === profile?.uid || n.targetUid === 'all')) {
        void patchDocRecord(isLocalSession, 'notifications', n.id, { read: true });
      }
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-canvas text-slate-300 flex items-center justify-center gap-2 text-sm">
        <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
        {t('Yuklanmoqda...')}
      </div>
    );
  }

  if (!profile) {
    return <LoginScreen />;
  }

  const activeIncidentsCount = data.incidents.filter((i) => i.status !== 'resolved').length;
  const unreadNotifs = data.notifications.filter(
    (n) => !n.read && (n.targetUid === profile.uid || n.targetUid === 'all')
  ).length;

  const pendingRequests = data.corrections.filter((c) => c.status === 'pending').length;

  const renderSection = () => {
    switch (activeSection) {
      case 'overview':
        return (
          <DashboardOverview
            data={data}
            globalSearch={globalSearch}
            isOnline={isOnline}
            onNavigateSection={setActiveSection}
          />
        );
      case 'live':
        return (
          <LiveReportView
            data={data}
            globalSearch={globalSearch}
            isOnline={isOnline}
            onNavigateSection={setActiveSection}
          />
        );
      case 'requests':
        return <RequestsView data={data} />;
      case 'fields':
        return <FieldsView data={data} globalSearch={globalSearch} />;
      case 'farmers':
        return <FarmersView data={data} globalSearch={globalSearch} isOnline={isOnline} />;
      case 'schedule':
        return <ScheduleView data={data} globalSearch={globalSearch} />;
      case 'tablets':
        return <TabletsView data={data} globalSearch={globalSearch} />;
      case 'hydroposts':
        return <HydropostsView data={data} />;
      case 'incidents':
        return <IncidentsView data={data} />;
      case 'photos':
        return <PhotosView data={data} globalSearch={globalSearch} />;
      case 'analytics':
        return <AnalyticsView data={data} />;
      case 'settings':
        return <SettingsView data={data} />;
      default:
        return (
          <DashboardOverview
            data={data}
            globalSearch={globalSearch}
            isOnline={isOnline}
            onNavigateSection={setActiveSection}
          />
        );
    }
  };

  return (
    <AppShell
      mode={mode}
      activeSection={activeSection}
      onSectionChange={setActiveSection}
      globalSearch={globalSearch}
      onGlobalSearchChange={setGlobalSearch}
      farmersCount={data.farmers.length}
      operatorsCount={data.operators.filter((o) => o.tabletId).length}
      staffCount={data.operators.filter((o) => o.role === 'operator').length}
      onlineOperatorsCount={data.operators.filter((o) => o.isOnline).length}
      activeIncidentsCount={activeIncidentsCount}
      pendingRequestsCount={pendingRequests}
      isDemo={data.farmers.some((f) => isSampleFarmer(f.id))}
      unreadNotificationsCount={mode === 'dashboard' ? unreadNotifs + pendingRequests : unreadNotifs}
      isOnline={isOnline}
      offlinePendingCount={pendingItems.length}
      onOpenNotifications={openNotifications}
      footer={mode === 'dashboard' ? <AlertBar data={data} onNavigateSection={setActiveSection} /> : null}
    >
      {data.error && (
        <div className="mb-4 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 break-words">
          {data.error}
        </div>
      )}

      {mode === 'tablet' && data.hydroposts.some((h) => h.canalNo && h.responsibleUid === profile.uid) ? (
        <CanalChiefView data={data} search={globalSearch} isOnline={isOnline} pendingItems={pendingItems} />
      ) : mode === 'tablet' || !isDispatcherOrAdmin ? (
        <TabletView
          data={data}
          globalSearch={globalSearch}
          isOnline={isOnline}
          pendingItems={pendingItems}
        />
      ) : (
        <div className="max-w-[1840px] mx-auto space-y-5">
          {activeSection !== 'overview' && <StatusStrip data={data} onNavigateSection={setActiveSection} />}
          {(activeSection === 'fields' || activeSection === 'schedule') && (
            <Segments
              value={activeSection}
              onChange={setActiveSection}
              items={[
                { id: 'fields', label: t('Suv sarfi') },
                { id: 'schedule', label: t('Sug‘orish navbatlari') },
              ]}
            />
          )}
          {renderSection()}
        </div>
      )}

      {notifOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="fixed inset-0 bg-black/60" onClick={() => setNotifOpen(false)} />
          <div className="relative w-full max-w-md bg-panel border-l border-line h-full flex flex-col">
            <div className="h-16 px-5 border-b border-line flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">{t('Bildirishnomalar')}</h2>
              <button
                type="button"
                onClick={() => setNotifOpen(false)}
                className="p-2 rounded-lg text-slate-400 hover:text-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 p-5 overflow-y-auto space-y-3">
              {data.notifications.length === 0 ? (
                <p className="text-sm text-slate-400">{t('Hozircha xabar yo‘q.')}</p>
              ) : (
                data.notifications.map((n) => (
                  <div
                    key={n.id}
                    className="p-3.5 rounded-xl bg-surface border border-line space-y-1"
                  >
                    <div className="flex items-center justify-between text-xs text-slate-400">
                      <span>{tData(n.senderName)}</span>
                      <span className="font-mono tabular-nums">{n.targetTabletId}</span>
                    </div>
                    <p className="text-sm text-slate-100">{n.body}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

export default function App() {
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  return (
    <ErrorBoundary>
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm flex items-center justify-center gap-3">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
          <button
            type="button"
            onClick={() => setQuotaExceeded(false)}
            className="p-1 rounded text-amber-800 hover:bg-amber-100 shrink-0"
            aria-label="Yopish"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      <AuthProvider>
        <MainApp />
      </AuthProvider>
    </ErrorBoundary>
  );
}
