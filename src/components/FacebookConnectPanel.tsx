import { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Link2,
  RefreshCw,
  Unlink,
} from 'lucide-react';
import {
  getFacebookAuthUrl,
  isTrustedOAuthOrigin,
  type FacebookAuthStatus,
  type ManagedFacebookPage,
} from '../lib/facebookApi';
import type { FacebookPage } from '../types/report';

interface FacebookConnectPanelProps {
  status: FacebookAuthStatus | null;
  statusError: string | null;
  managedPages: ManagedFacebookPage[];
  trackedPages: FacebookPage[];
  syncing: boolean;
  syncMessage: string | null;
  onRefreshStatus: () => Promise<void>;
  onDisconnect: () => Promise<void>;
  onImportFacebookPage: (fbPage: ManagedFacebookPage) => Promise<void>;
  onImportAllFacebookPages: () => Promise<void>;
  onSyncNow: (days: number) => Promise<void>;
  onToggleAutoSync: (page: FacebookPage) => Promise<void>;
}

export function FacebookConnectPanel({
  status,
  statusError,
  managedPages,
  trackedPages,
  syncing,
  syncMessage,
  onRefreshStatus,
  onDisconnect,
  onImportFacebookPage,
  onImportAllFacebookPages,
  onSyncNow,
  onToggleAutoSync,
}: FacebookConnectPanelProps) {
  const [connecting, setConnecting] = useState(false);
  const [importingId, setImportingId] = useState<string | null>(null);
  const [importingAll, setImportingAll] = useState(false);
  const [refreshingList, setRefreshingList] = useState(false);
  const [includeBusiness, setIncludeBusiness] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      if (!popupRef.current || event.source !== popupRef.current) return;

      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setError(null);
        void onRefreshStatus();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setError(
          typeof event.data.error === 'string'
            ? event.data.error
            : 'ការភ្ជាប់ Facebook មិនបានសម្រេចទេ។',
        );
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [onRefreshStatus]);

  const handleConnect = async (withBusiness = includeBusiness) => {
    setError(null);
    setConnecting(true);
    try {
      const url = await getFacebookAuthUrl({ includeBusiness: withBusiness });
      const popup = window.open(url, 'oauth_popup', 'width=600,height=700');
      if (!popup) {
        setConnecting(false);
        setError('កម្មវិធីរុករកបានបិទ Pop-up។ សូមអនុញ្ញាត Pop-up ដើម្បីភ្ជាប់ Facebook។');
        return;
      }

      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(() => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        void onRefreshStatus();
      }, 500);
    } catch (err) {
      setConnecting(false);
      setError(err instanceof Error ? err.message : 'មានបញ្ហាក្នុងការបើកការភ្ជាប់ Facebook');
    }
  };

  const callbackUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/auth/callback`
      : status?.callbackUrl || '';

  const handleCopyCallback = async () => {
    if (!callbackUrl) return;
    try {
      await navigator.clipboard.writeText(callbackUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleImport = async (fbPage: ManagedFacebookPage) => {
    setImportingId(fbPage.id);
    setError(null);
    try {
      await onImportFacebookPage(fbPage);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'មិនអាចនាំចូល Page Facebook បានទេ។');
    } finally {
      setImportingId(null);
    }
  };

  const linkedByFbId = new Map<string, FacebookPage>();
  for (const p of trackedPages) {
    if (p.fbPageId) {
      linkedByFbId.set(p.fbPageId, p);
    }
  }
  const unlinkedPages = managedPages.filter((p) => !linkedByFbId.has(p.id));

  const handleImportAll = async () => {
    if (unlinkedPages.length === 0) return;
    setImportingAll(true);
    setError(null);
    try {
      await onImportAllFacebookPages();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'មិនអាចនាំចូល Page Facebook ទាំងអស់បានទេ។',
      );
    } finally {
      setImportingAll(false);
    }
  };

  const handleRefreshManagedList = async () => {
    setRefreshingList(true);
    setError(null);
    try {
      await onRefreshStatus();
    } finally {
      setRefreshingList(false);
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            ភ្ជាប់ Facebook Page ផ្ទាល់ (Auto-Sync ប្រចាំថ្ងៃ)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            ភ្ជាប់ជាមួយ Meta Graph API ដើម្បីទាញចំនួនអ្នកចូល Chat និង Comment រៀងរាល់ថ្ងៃដោយស្វ័យប្រវត្តិ
          </p>
        </div>

        {status?.connected ? (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void onSyncNow(2)}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'កំពុងទាញទិន្នន័យ...' : 'ទាញទិន្នន័យថ្ងៃនេះ'}</span>
            </button>
            <button
              type="button"
              onClick={() => void onSyncNow(7)}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              ទាញ ៧ ថ្ងៃចុងក្រោយ
            </button>
            <button
              type="button"
              onClick={() => void handleConnect()}
              disabled={syncing || connecting}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
              title="បើកផ្ទាំង Facebook ម្ដងទៀតដើម្បីធីក Page ដែលបាត់"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>{connecting ? 'កំពុងបើក...' : 'ជ្រើសរើស Page ម្ដងទៀត'}</span>
            </button>
            <button
              type="button"
              onClick={() => void onDisconnect()}
              disabled={syncing || connecting}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0"
            >
              <Unlink className="w-3.5 h-3.5" />
              ផ្ដាច់ Facebook
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => void handleConnect()}
            disabled={connecting || status === null || !status.configured}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 self-start md:self-auto"
          >
            <Link2 className="w-4 h-4" />
            <span>
              {connecting
                ? 'កំពុងភ្ជាប់...'
                : status === null && !statusError
                  ? 'កំពុងពិនិត្យ...'
                  : 'ភ្ជាប់គណនី Facebook'}
            </span>
          </button>
        )}
      </div>

      {status?.configured && (
        <label className="inline-flex items-center gap-2 text-xs text-slate-600 select-none cursor-pointer">
          <input
            type="checkbox"
            checked={includeBusiness}
            onChange={(e) => setIncludeBusiness(e.target.checked)}
            className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
          />
          <span>
            រួមបញ្ចូលផេកក្នុង <strong>Meta Business Portfolio</strong> (ត្រូវការសិទ្ធិ{' '}
            <code className="font-mono text-[11px] bg-slate-100 px-1 py-0.5 rounded">
              business_management
            </code>{' '}
            ក្នុង Meta App)
          </span>
        </label>
      )}

      {(error || statusError) && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <span>{error || statusError}</span>
          {statusError && (
            <button
              type="button"
              onClick={() => void onRefreshStatus()}
              className="text-xs font-medium text-red-800 underline hover:text-red-900 whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              សាកល្បងម្ដងទៀត
            </button>
          )}
        </div>
      )}

      {syncMessage && (
        <div
          className={`p-3 rounded-lg text-xs flex items-center gap-2 border ${
            syncMessage.includes('ចំណាំ') || syncMessage.includes('មិនទាន់អាច')
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{syncMessage}</span>
        </div>
      )}

      {status && !status.configured && (
        <div className="p-4 bg-amber-50/70 border border-amber-200 rounded-lg space-y-2.5 text-xs text-amber-900">
          <p className="font-medium">
            ត្រូវការកំណត់ Meta App ID និង App Secret ជាមុនសិន ដើម្បីប្រើប្រាស់ការភ្ជាប់ Facebook ដោយផ្ទាល់៖
          </p>
          <ol className="list-decimal list-inside space-y-1 text-amber-800">
            <li>
              បង្កើត App នៅក្នុង Meta for Developers ហើយបើក Facebook Login for Business
            </li>
            <li>
              ដាក់ Valid OAuth Redirect URI ខាងក្រោមទៅក្នុងការកំណត់ Meta App៖
            </li>
          </ol>
          <div className="flex items-center gap-2 bg-white border border-amber-200 rounded-md px-3 py-2">
            <code className="font-mono text-[11px] text-slate-800 truncate flex-1">
              {callbackUrl}
            </code>
            <button
              type="button"
              onClick={() => void handleCopyCallback()}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0"
            >
              {copiedUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedUrl ? 'បានចម្លង' : 'ចម្លង'}</span>
            </button>
          </div>
          <p className="text-amber-800">
            បន្ទាប់មកដាក់ <code className="font-mono font-semibold">FACEBOOK_APP_ID</code> និង{' '}
            <code className="font-mono font-semibold">FACEBOOK_APP_SECRET</code> នៅក្នុង Settings &gt; Secrets។
          </p>
        </div>
      )}

      {status?.configured && !status.connected && (
        <details className="text-xs text-slate-600 border-t border-slate-100 pt-3">
          <summary className="cursor-pointer font-medium text-slate-700 hover:text-slate-900 select-none">
            ជួបបញ្ហាពេលភ្ជាប់ Facebook (Domain 1349048 ឬ Invalid Scopes)? មើលវិធីកំណត់នៅ Meta
          </summary>
          <div className="mt-2.5 p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5 text-slate-700 leading-relaxed">
            <p className="font-medium text-slate-900">
              ១. កំណត់ Domain និង Redirect URI (កែបញ្ហា error_code=1349048)៖
            </p>
            <ol className="list-decimal list-inside space-y-1">
              <li>
                ចូលទៅ <strong>Meta for Developers &rarr; App Settings &rarr; Basic &rarr; App Domains</strong> រួចបន្ថែម Domain បច្ចុប្បន្ន៖{' '}
                <code className="font-mono text-[11px] bg-white px-1.5 py-0.5 border border-slate-200 rounded">
                  {typeof window !== 'undefined' ? window.location.hostname : ''}
                </code>
              </li>
              <li>
                ចូលទៅ <strong>Facebook Login &rarr; Settings &rarr; Valid OAuth Redirect URIs</strong> រួចបន្ថែម Link ខាងក្រោម ហើយចុច <strong>Save Changes</strong>៖
              </li>
            </ol>
            <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-md px-3 py-2">
              <code className="font-mono text-[11px] text-slate-800 truncate flex-1">
                {callbackUrl}
              </code>
              <button
                type="button"
                onClick={() => void handleCopyCallback()}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0"
              >
                {copiedUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedUrl ? 'បានចម្លង' : 'ចម្លង'}</span>
              </button>
            </div>

            <p className="font-medium text-slate-900 pt-1">
              ២. បើកសិទ្ធិ Page Permissions (កែបញ្ហា Invalid Scopes)៖
            </p>
            <ol className="list-decimal list-inside space-y-1">
              <li>
                ចូលទៅ <strong>Use cases</strong> រួចជ្រើសរើស Business / Manage everything on your Page (ឬ <strong>Facebook Login for Business</strong>)។
              </li>
              <li>
                ចុច <strong>Customize / Permissions</strong> រួចបន្ថែមសិទ្ធិទាំង ៤ នេះ៖{' '}
                <code className="font-mono text-[11px] bg-white px-1 py-0.5 border border-slate-200 rounded">pages_show_list</code>,{' '}
                <code className="font-mono text-[11px] bg-white px-1 py-0.5 border border-slate-200 rounded">pages_read_engagement</code>,{' '}
                <code className="font-mono text-[11px] bg-white px-1 py-0.5 border border-slate-200 rounded">pages_messaging</code>,{' '}
                <code className="font-mono text-[11px] bg-white px-1 py-0.5 border border-slate-200 rounded">pages_read_user_content</code>។
              </li>
              <li>
                ប្រសិនបើប្រើ Configuration ID សូមដាក់លេខសម្គាល់ទៅក្នុង Secret ឈ្មោះ{' '}
                <code className="font-mono font-semibold">FACEBOOK_LOGIN_CONFIG_ID</code>។
              </li>
            </ol>
          </div>
        </details>
      )}

      {status?.connected && (
        <div className="border-t border-slate-100 pt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <div className="flex items-center gap-2 text-emerald-700 font-medium">
              <CheckCircle2 className="w-4 h-4" />
              <span>បានភ្ជាប់គណនី Facebook រួចរាល់</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono tabular-nums text-slate-500">
                Page ដែលអាចទាញបាន: {managedPages.length}
              </span>
              <button
                type="button"
                onClick={() => void handleRefreshManagedList()}
                disabled={refreshingList || syncing}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3 h-3 ${refreshingList ? 'animate-spin' : ''}`} />
                <span>ផ្ទុកបញ្ជី Page ឡើងវិញ</span>
              </button>
              {unlinkedPages.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleImportAll()}
                  disabled={importingAll || syncing}
                  className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <Link2 className="w-3 h-3" />
                  <span>
                    {importingAll
                      ? 'កំពុងនាំចូលទាំងអស់...'
                      : `នាំចូល & បើក Auto-Sync ទាំងអស់ (${unlinkedPages.length})`}
                  </span>
                </button>
              )}
            </div>
          </div>

          {managedPages.length === 0 ? (
            <p className="text-xs text-slate-500 py-2">
              រកមិនឃើញ Page Facebook ដែលគណនីនេះគ្រប់គ្រងទេ។ សូមពិនិត្យសិទ្ធិ Page ពេលភ្ជាប់ម្ដងទៀត។
            </p>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
              {managedPages.map((fbPage) => {
                const linkedPage = linkedByFbId.get(fbPage.id);
                return (
                  <div
                    key={fbPage.id}
                    className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-4 py-3 bg-slate-50/40"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 truncate">
                        {fbPage.name}
                      </div>
                      <div className="text-xs text-slate-500 flex items-center gap-2 mt-0.5">
                        <span>{fbPage.category}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">ID: {fbPage.id}</span>
                      </div>
                    </div>

                    {linkedPage ? (
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-xs text-slate-600">
                          ភ្ជាប់ទៅ <strong className="text-slate-900">{linkedPage.name}</strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => void onToggleAutoSync(linkedPage)}
                          className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                            linkedPage.autoSyncEnabled
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {linkedPage.autoSyncEnabled ? 'Auto-Sync: បើក' : 'Auto-Sync: បិទ'}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleImport(fbPage)}
                        disabled={importingId === fbPage.id || importingAll}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        <span>
                          {importingId === fbPage.id ? 'កំពុងភ្ជាប់...' : 'នាំចូល & បើក Auto-Sync'}
                        </span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <p className="text-[11px] text-slate-500 leading-relaxed">
            បើបាត់ឈ្មោះ Page ណាមួយពីបញ្ជីខាងលើ សូមចុច <strong>«ជ្រើសរើស Page ម្ដងទៀត»</strong> ហើយជ្រើសរើស <strong>«Opt in to all current and future Pages»</strong> (ធីក Page ទាំងអស់)។ ប្រសិនបើ Page ស្ថិតក្នុង <strong>Meta Business Portfolio</strong> សូមធីកជម្រើស <code className="font-mono text-[10px] bg-slate-100 px-1 rounded">business_management</code> ខាងលើ រួចចុចជ្រើសរើស Page ម្ដងទៀត ឬពិនិត្យនៅក្នុង{' '}
            <a
              href="https://www.facebook.com/settings?tab=business_tools"
              target="_blank"
              rel="noopener noreferrer"
              className="text-blue-600 hover:underline font-medium"
            >
              Facebook Business Integrations
            </a>
            ។
          </p>
        </div>
      )}
    </section>
  );
}
