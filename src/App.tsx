import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FilePlus2,
  FileSpreadsheet,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  Radio,
  Users,
  X,
} from 'lucide-react';
import { ConfirmDeleteModal } from './components/ConfirmDeleteModal';
import { DailyReportsView } from './components/DailyReportsView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { InteractionsView } from './components/InteractionsView';
import { LoginScreen } from './components/LoginScreen';
import { OverviewView } from './components/OverviewView';
import { PageFormModal } from './components/PageFormModal';
import { PageInteractionsModal } from './components/PageInteractionsModal';
import { PagesView } from './components/PagesView';
import { ReportFormModal } from './components/ReportFormModal';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import {
  enumerateDatesBetween,
  getDateDaysAgo,
  getTodayDateString,
} from './lib/dateUtils';
import {
  disconnectFacebook,
  fetchManagedFacebookPages,
  getFacebookAuthStatus,
  syncFacebookPages,
  type FacebookAuthStatus,
  type ManagedFacebookPage,
} from './lib/facebookApi';
import {
  applySyncedInteractionsToFirestore,
  applySyncedMetricsToFirestore,
  createPage,
  deleteDailyReport,
  deleteDailyReportsBatch,
  deletePageAndReports,
  deletePageInteraction,
  deletePageInteractionsBatch,
  seedSampleData,
  subscribeDailyReports,
  subscribePageInteractions,
  subscribePages,
  togglePageActive,
  togglePageAutoSync,
  updatePage,
  upsertDailyReport,
} from './lib/reportService';
import type {
  DailyReport,
  DailyReportInput,
  FacebookPage,
  FacebookPageInput,
  PageInteraction,
} from './types/report';

type ActiveTab = 'overview' | 'reports' | 'interactions' | 'pages';

const AUTO_SYNC_TTL_MS = 15 * 60 * 1000;
const LIVE_SYNC_INTERVAL_MS = 30 * 1000;
const LIVE_SYNC_STORAGE_KEY = 'pagepulse_live_sync_enabled';

function getDeletedInteractionsStorageKey(uid: string): string {
  return `pagepulse_deleted_interactions_${uid}`;
}

function loadDeletedInteractionIds(uid: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(getDeletedInteractionsStorageKey(uid));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((x): x is string => typeof x === 'string').slice(-2000));
    }
  } catch {
    // Ignore storage errors
  }
  return new Set();
}

function saveDeletedInteractionIds(uid: string, ids: Set<string>): void {
  try {
    const arr = Array.from(ids).slice(-2000);
    window.localStorage.setItem(getDeletedInteractionsStorageKey(uid), JSON.stringify(arr));
  } catch {
    // Ignore storage errors
  }
}

const NAV_ITEMS: { id: ActiveTab; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'ទិដ្ឋភាពទូទៅ', icon: LayoutDashboard },
  { id: 'reports', label: 'របាយការណ៍ប្រចាំថ្ងៃ', icon: FileSpreadsheet },
  { id: 'interactions', label: 'ឈ្មោះអ្នក Comment / Chat', icon: Users },
  { id: 'pages', label: 'គ្រប់គ្រង Page', icon: FolderKanban },
];

function WorkspaceShell() {
  const { user, authReady, signOutUser } = useAuth();
  const uid = user?.uid;

  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [pages, setPages] = useState<FacebookPage[]>([]);
  const [reports, setReports] = useState<DailyReport[]>([]);
  const [interactions, setInteractions] = useState<PageInteraction[]>([]);
  const [pagesLoaded, setPagesLoaded] = useState(false);
  const [reportsLoaded, setReportsLoaded] = useState(false);
  const [interactionsLoaded, setInteractionsLoaded] = useState(false);
  const [firestoreError, setFirestoreError] = useState<Error | null>(null);
  const [seeding, setSeeding] = useState(false);

  // Facebook OAuth & Sync state
  const [fbStatus, setFbStatus] = useState<FacebookAuthStatus | null>(null);
  const [fbStatusError, setFbStatusError] = useState<string | null>(null);
  const [managedFacebookPages, setManagedFacebookPages] = useState<ManagedFacebookPage[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [liveSyncing, setLiveSyncing] = useState(false);
  const [liveSyncEnabled, setLiveSyncEnabled] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(LIVE_SYNC_STORAGE_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [lastLiveSyncAt, setLastLiveSyncAt] = useState<string | null>(null);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const autoSyncedKeysRef = useRef<Set<string>>(new Set());
  const maxSyncedWindowRef = useRef<Map<string, { days: number; syncedAtMs: number }>>(new Map());
  const deletedInteractionIdsRef = useRef<Set<string>>(new Set());
  const importingFbIdsRef = useRef<Set<string>>(new Set());
  const syncQueueRef = useRef<Promise<void>>(Promise.resolve());
  const pagesRef = useRef<FacebookPage[]>(pages);
  const reportsRef = useRef<DailyReport[]>(reports);
  const interactionsRef = useRef<PageInteraction[]>(interactions);
  const lastLiveSyncMsRef = useRef<number>(0);

  useEffect(() => {
    pagesRef.current = pages;
  }, [pages]);

  useEffect(() => {
    reportsRef.current = reports;
  }, [reports]);

  useEffect(() => {
    interactionsRef.current = interactions;
  }, [interactions]);

  // Modal states
  const [reportModalState, setReportModalState] = useState<{
    isOpen: boolean;
    pageId?: string;
    date?: string;
  }>({ isOpen: false });

  const [pageModalState, setPageModalState] = useState<{
    isOpen: boolean;
    editingPage: FacebookPage | null;
  }>({ isOpen: false, editingPage: null });

  const [inspectInteractionsModal, setInspectInteractionsModal] = useState<{
    page: FacebookPage;
    focusDate?: string;
  } | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<
    | { kind: 'report'; report: DailyReport }
    | { kind: 'reports-bulk'; reports: DailyReport[] }
    | { kind: 'page'; page: FacebookPage }
    | { kind: 'interaction'; interaction: PageInteraction }
    | { kind: 'interactions-bulk'; interactions: PageInteraction[]; label: string }
    | null
  >(null);
  const [deleting, setDeleting] = useState(false);

  if (firestoreError) {
    throw firestoreError;
  }

  useEffect(() => {
    if (!authReady || !uid) {
      setPages([]);
      setReports([]);
      setInteractions([]);
      setPagesLoaded(false);
      setReportsLoaded(false);
      setInteractionsLoaded(false);
      setLastLiveSyncAt(null);
      lastLiveSyncMsRef.current = 0;
      deletedInteractionIdsRef.current = new Set();
      maxSyncedWindowRef.current.clear();
      return;
    }

    deletedInteractionIdsRef.current = loadDeletedInteractionIds(uid);

    const unsubPages = subscribePages(
      uid,
      (nextPages) => {
        setPages(nextPages);
        setPagesLoaded(true);
      },
      (err) => setFirestoreError(err),
    );

    const unsubReports = subscribeDailyReports(
      uid,
      (nextReports) => {
        setReports(nextReports);
        setReportsLoaded(true);
      },
      (err) => setFirestoreError(err),
    );

    const unsubInteractions = subscribePageInteractions(
      uid,
      (nextInteractions) => {
        setInteractions(nextInteractions);
        setInteractionsLoaded(true);
      },
      (err) => setFirestoreError(err),
    );

    return () => {
      unsubPages();
      unsubReports();
      unsubInteractions();
    };
  }, [authReady, uid]);

  const refreshFacebookStatus = useCallback(async () => {
    setFbStatusError(null);
    try {
      const nextStatus = await getFacebookAuthStatus();
      setFbStatus(nextStatus);
      if (nextStatus.connected) {
        const fbPages = await fetchManagedFacebookPages();
        setManagedFacebookPages(fbPages);
      } else {
        setManagedFacebookPages([]);
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'មិនអាចពិនិត្យការភ្ជាប់ Facebook បានទេ។';
      setFbStatusError(msg);
      console.error('Failed to load Facebook status:', err);
    }
  }, []);

  useEffect(() => {
    if (!authReady || !uid) return;
    void refreshFacebookStatus();
  }, [authReady, uid, refreshFacebookStatus]);

  const runSyncForPages = useCallback(
    async (
      targetPages: FacebookPage[],
      days: number,
      isAuto: boolean,
      isLiveTick = false,
    ) => {
      if (!uid || targetPages.length === 0) return;
      const fbIds = targetPages.map((p) => p.fbPageId).filter(Boolean);
      if (fbIds.length === 0) return;

      const task = syncQueueRef.current
        .catch(() => undefined)
        .then(async () => {
          const end = getTodayDateString();
          const start = getDateDaysAgo(Math.max(0, days - 1));
          const dates = enumerateDatesBetween(start, end);

          if (!isAuto) {
            const pagePrefixes = targetPages.map((p) => `${p.id}_`);
            let changed = false;
            for (const existingDeletedId of Array.from(deletedInteractionIdsRef.current)) {
              if (pagePrefixes.some((prefix) => existingDeletedId.startsWith(prefix))) {
                deletedInteractionIdsRef.current.delete(existingDeletedId);
                changed = true;
              }
            }
            if (changed) {
              saveDeletedInteractionIds(uid, deletedInteractionIdsRef.current);
            }
          }

          if (isLiveTick) {
            setLiveSyncing(true);
          } else {
            setSyncing(true);
            if (!isAuto) setSyncMessage(null);
          }

          try {
            const CHUNK_SIZE = 3;
            let totalResultCount = 0;
            let totalUpdatedCount = 0;
            let totalSavedInteractions = 0;
            let anyChatUnavailable = false;
            let firstChatError: string | undefined;
            const allErrors: Array<{ fbPageId: string; message: string }> = [];
            let latestSyncedAt = '';

            for (let i = 0; i < targetPages.length; i += CHUNK_SIZE) {
              const chunkPages = targetPages.slice(i, i + CHUNK_SIZE);
              const chunkFbIds = chunkPages.map((p) => p.fbPageId).filter(Boolean);
              if (chunkFbIds.length === 0) continue;

              const resp = await syncFacebookPages(chunkFbIds, dates, true);
              latestSyncedAt = resp.syncedAt || latestSyncedAt;
              totalResultCount += resp.results.length;
              if (resp.errors.length > 0) {
                allErrors.push(...resp.errors);
              }
              if (resp.results.some((r) => r.chatSynced === false)) {
                anyChatUnavailable = true;
                if (!firstChatError) {
                  firstChatError = resp.results.find(
                    (r) => r.chatSynced === false && r.chatError,
                  )?.chatError;
                }
              }

              const currentPageIds = new Set(pagesRef.current.map((p) => p.id));
              const activeChunkPages = chunkPages.filter((p) => currentPageIds.has(p.id));
              if (activeChunkPages.length > 0) {
                totalUpdatedCount += await applySyncedMetricsToFirestore(
                  uid,
                  activeChunkPages,
                  reportsRef.current,
                  resp.results,
                  resp.syncedAt,
                );
                totalSavedInteractions += await applySyncedInteractionsToFirestore(
                  uid,
                  activeChunkPages,
                  interactionsRef.current,
                  resp.interactions ?? [],
                  isAuto ? deletedInteractionIdsRef.current : undefined,
                );
              }
            }

            const nowMs = Date.now();
            lastLiveSyncMsRef.current = nowMs;
            setLastLiveSyncAt(latestSyncedAt || new Date(nowMs).toISOString());
            for (const p of targetPages) {
              const prev = maxSyncedWindowRef.current.get(p.id);
              const nextDays =
                prev && nowMs - prev.syncedAtMs < AUTO_SYNC_TTL_MS
                  ? Math.max(prev.days, days)
                  : days;
              maxSyncedWindowRef.current.set(p.id, { days: nextDays, syncedAtMs: nowMs });
            }
            if (!isAuto || (!isLiveTick && (totalUpdatedCount > 0 || totalSavedInteractions > 0))) {
              if (totalResultCount === 0 && allErrors.length > 0) {
                setSyncMessage(allErrors[0].message);
              } else if (allErrors.length > 0) {
                setSyncMessage(
                  `បានទាញទិន្នន័យជោគជ័យ (${totalResultCount} ថ្ងៃ · របាយការណ៍ថ្មី ${totalUpdatedCount} · ឈ្មោះអ្នកប្រើប្រាស់ថ្មី ${totalSavedInteractions}) ប៉ុន្តែមាន ${allErrors.length} Page មានបញ្ហា៖ ${allErrors[0].message}`,
                );
              } else if (anyChatUnavailable) {
                setSyncMessage(
                  `បានទាញទិន្នន័យ Comment ពី Facebook ជោគជ័យ (${totalResultCount} ថ្ងៃ · របាយការណ៍ថ្មី ${totalUpdatedCount} · ឈ្មោះអ្នកប្រើប្រាស់ថ្មី ${totalSavedInteractions})។ ចំណាំ៖ មិនទាន់អាចទាញទិន្នន័យ Chat (pages_messaging) បានទេ${firstChatError ? ` [${firstChatError}]` : ''} — សូមចុច «ផ្ដាច់ Facebook» រួចភ្ជាប់ម្ដងទៀត ដើម្បីផ្ដល់សិទ្ធិ pages_messaging។`,
                );
              } else {
                setSyncMessage(
                  `បានទាញទិន្នន័យពី Facebook ជោគជ័យ (${totalResultCount} ថ្ងៃ · របាយការណ៍ថ្មី ${totalUpdatedCount} · ឈ្មោះអ្នកប្រើប្រាស់ថ្មី ${totalSavedInteractions})`,
                );
              }
            }
          } catch (err) {
            if (!isAuto) {
              setSyncMessage(
                err instanceof Error ? err.message : 'មិនអាចទាញទិន្នន័យពី Facebook បានទេ។',
              );
            } else {
              console.error('Auto-sync failed:', err);
            }
          } finally {
            if (isLiveTick) {
              setLiveSyncing(false);
            } else {
              setSyncing(false);
            }
          }
        });

      syncQueueRef.current = task;
      await task;
    },
    [uid],
  );

  const ensureRangeSynced = useCallback(
    (days: number, pageId?: string) => {
      if (!uid || !fbStatus?.connected || !pagesLoaded || !reportsLoaded || !interactionsLoaded) {
        return;
      }

      const nowMs = Date.now();
      const candidates = pageId
        ? pagesRef.current.filter((p) => p.id === pageId && p.isActive && Boolean(p.fbPageId))
        : pagesRef.current.filter(
            (p) => p.isActive && Boolean(p.fbPageId) && p.autoSyncEnabled,
          );

      const stalePages = candidates.filter((p) => {
        if (importingFbIdsRef.current.has(p.fbPageId)) return false;
        const mem = maxSyncedWindowRef.current.get(p.id);
        if (mem && nowMs - mem.syncedAtMs < AUTO_SYNC_TTL_MS && mem.days >= days) {
          return false;
        }
        const hasInteractions = interactionsRef.current.some((i) => i.pageId === p.id);
        const lastSyncMs = p.lastSyncedAt ? Date.parse(p.lastSyncedAt) : NaN;
        const syncedRecently = !Number.isNaN(lastSyncMs) && nowMs - lastSyncMs < AUTO_SYNC_TTL_MS;
        if (days <= 2 && syncedRecently && hasInteractions) {
          maxSyncedWindowRef.current.set(p.id, { days: 2, syncedAtMs: lastSyncMs });
          return false;
        }
        return true;
      });

      if (stalePages.length === 0) return;

      for (const p of stalePages) {
        maxSyncedWindowRef.current.set(p.id, { days, syncedAtMs: nowMs });
      }
      void runSyncForPages(stalePages, days, true);
    },
    [uid, fbStatus?.connected, pagesLoaded, reportsLoaded, interactionsLoaded, runSyncForPages],
  );

  const autoSyncPagesKey = pages
    .filter((p) => p.isActive && Boolean(p.fbPageId) && p.autoSyncEnabled)
    .map((p) => `${p.id}:${p.fbPageId}`)
    .sort()
    .join(',');

  // Automatic initial sync + Live Sync every 30 seconds while active tab is visible
  useEffect(() => {
    if (!uid || !fbStatus?.connected || !pagesLoaded || !reportsLoaded || !interactionsLoaded) {
      return;
    }

    const runInitialCheck = () => {
      const today = getTodayDateString();
      const nowMs = Date.now();
      const missingInteractionsPages: FacebookPage[] = [];
      const dailyRefreshPages: FacebookPage[] = [];

      for (const p of pagesRef.current) {
        if (!p.isActive || !p.fbPageId || !p.autoSyncEnabled) continue;
        if (importingFbIdsRef.current.has(p.fbPageId)) continue;

        const hasInteractions = interactionsRef.current.some((i) => i.pageId === p.id);
        const lastSyncMs = p.lastSyncedAt ? Date.parse(p.lastSyncedAt) : NaN;
        const isStale = Number.isNaN(lastSyncMs) || nowMs - lastSyncMs >= LIVE_SYNC_INTERVAL_MS;
        const key = `${today}_${p.id}`;

        if (!hasInteractions && !autoSyncedKeysRef.current.has(`init_${p.id}`)) {
          autoSyncedKeysRef.current.add(`init_${p.id}`);
          autoSyncedKeysRef.current.add(key);
          missingInteractionsPages.push(p);
        } else if (!autoSyncedKeysRef.current.has(key) && isStale) {
          autoSyncedKeysRef.current.add(key);
          dailyRefreshPages.push(p);
        }
      }

      if (missingInteractionsPages.length > 0) {
        for (const p of missingInteractionsPages) {
          maxSyncedWindowRef.current.set(p.id, { days: 7, syncedAtMs: nowMs });
        }
        void runSyncForPages(missingInteractionsPages, 7, true, false);
      }

      if (dailyRefreshPages.length > 0) {
        for (const p of dailyRefreshPages) {
          const prev = maxSyncedWindowRef.current.get(p.id);
          maxSyncedWindowRef.current.set(p.id, {
            days: Math.max(2, prev?.days ?? 2),
            syncedAtMs: nowMs,
          });
        }
        void runSyncForPages(dailyRefreshPages, 2, true, true);
      }
    };

    runInitialCheck();

    if (!liveSyncEnabled) return;

    const runLiveTick = () => {
      if (document.visibilityState !== 'visible') return;
      const activeAuto = pagesRef.current.filter(
        (p) =>
          p.isActive &&
          p.fbPageId &&
          p.autoSyncEnabled &&
          !importingFbIdsRef.current.has(p.fbPageId),
      );
      if (activeAuto.length === 0) return;
      void runSyncForPages(activeAuto, 2, true, true);
    };

    const timer = window.setInterval(runLiveTick, LIVE_SYNC_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (
        document.visibilityState === 'visible' &&
        Date.now() - lastLiveSyncMsRef.current >= LIVE_SYNC_INTERVAL_MS
      ) {
        runLiveTick();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [
    uid,
    fbStatus?.connected,
    liveSyncEnabled,
    pagesLoaded,
    reportsLoaded,
    interactionsLoaded,
    autoSyncPagesKey,
    runSyncForPages,
  ]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm text-slate-500">កំពុងផ្ទុកប្រព័ន្ធ...</div>
      </div>
    );
  }

  if (!user || !uid) {
    return <LoginScreen />;
  }

  const loadingData = !pagesLoaded || !reportsLoaded || !interactionsLoaded;
  const activeNavLabel = NAV_ITEMS.find((n) => n.id === activeTab)?.label ?? '';

  const handleOpenLogReport = (pageId?: string, date?: string) => {
    if (pages.length === 0) {
      setPageModalState({ isOpen: true, editingPage: null });
      return;
    }
    setReportModalState({
      isOpen: true,
      pageId: pageId ?? pages.find((p) => p.isActive)?.id ?? pages[0]?.id,
      date: date ?? getTodayDateString(),
    });
  };

  const handlePageSubmit = async (input: FacebookPageInput) => {
    if (pageModalState.editingPage) {
      await updatePage(
        uid,
        pageModalState.editingPage.id,
        pageModalState.editingPage.name,
        input,
      );
    } else {
      await createPage(uid, input);
    }
  };

  const handleReportSubmit = async (page: FacebookPage, input: DailyReportInput) => {
    await upsertDailyReport(uid, page, { ...input, syncSource: 'manual' });
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      if (deleteTarget.kind === 'report') {
        await deleteDailyReport(deleteTarget.report.id);
      } else if (deleteTarget.kind === 'reports-bulk') {
        await deleteDailyReportsBatch(deleteTarget.reports.map((r) => r.id));
      } else if (deleteTarget.kind === 'interaction') {
        deletedInteractionIdsRef.current.add(deleteTarget.interaction.id);
        saveDeletedInteractionIds(uid, deletedInteractionIdsRef.current);
        await deletePageInteraction(deleteTarget.interaction.id);
      } else if (deleteTarget.kind === 'interactions-bulk') {
        for (const item of deleteTarget.interactions) {
          deletedInteractionIdsRef.current.add(item.id);
        }
        saveDeletedInteractionIds(uid, deletedInteractionIdsRef.current);
        await deletePageInteractionsBatch(deleteTarget.interactions.map((i) => i.id));
      } else {
        await deletePageAndReports(uid, deleteTarget.page.id);
      }
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleSeedSample = async () => {
    if (pages.length > 0 || seeding) return;
    setSeeding(true);
    try {
      await seedSampleData(uid);
    } finally {
      setSeeding(false);
    }
  };

  const handleDisconnectFb = async () => {
    await disconnectFacebook();
    setManagedFacebookPages([]);
    setSyncMessage(null);
    await refreshFacebookStatus();
  };

  const importOrLinkSingleFbPage = async (fbPage: ManagedFacebookPage): Promise<FacebookPage | null> => {
    if (pagesRef.current.some((p) => p.fbPageId === fbPage.id)) return null;
    if (importingFbIdsRef.current.has(fbPage.id)) return null;

    importingFbIdsRef.current.add(fbPage.id);
    const normalizedName = fbPage.name.trim().toLowerCase();
    const unlinkedSameName = pagesRef.current.find(
      (p) => !p.fbPageId && p.name.trim().toLowerCase() === normalizedName,
    );

    if (unlinkedSameName) {
      await updatePage(uid, unlinkedSameName.id, unlinkedSameName.name, {
        name: fbPage.name,
        category: unlinkedSameName.category || fbPage.category || 'អាជីវកម្មទូទៅ',
        pageHandle: unlinkedSameName.pageHandle || fbPage.link || '',
        fbPageId: fbPage.id,
        autoSyncEnabled: true,
        dailyChatTarget: unlinkedSameName.dailyChatTarget,
        dailyCommentTarget: unlinkedSameName.dailyCommentTarget,
        isActive: true,
      });
      autoSyncedKeysRef.current.add(`${getTodayDateString()}_${unlinkedSameName.id}`);
      return {
        ...unlinkedSameName,
        name: fbPage.name,
        fbPageId: fbPage.id,
        autoSyncEnabled: true,
        isActive: true,
      };
    }

    const newPageId = await createPage(uid, {
      name: fbPage.name,
      category: fbPage.category || 'អាជីវកម្មទូទៅ',
      pageHandle: fbPage.link || '',
      fbPageId: fbPage.id,
      autoSyncEnabled: true,
      dailyChatTarget: 30,
      dailyCommentTarget: 20,
      isActive: true,
    });

    autoSyncedKeysRef.current.add(`${getTodayDateString()}_${newPageId}`);

    return {
      id: newPageId,
      ownerId: uid,
      name: fbPage.name,
      category: fbPage.category || 'អាជីវកម្មទូទៅ',
      pageHandle: fbPage.link || '',
      fbPageId: fbPage.id,
      autoSyncEnabled: true,
      lastSyncedAt: '',
      dailyChatTarget: 30,
      dailyCommentTarget: 20,
      isActive: true,
      createdAt: null,
      updatedAt: null,
    };
  };

  const handleImportFbPage = async (fbPage: ManagedFacebookPage) => {
    try {
      const imported = await importOrLinkSingleFbPage(fbPage);
      if (imported) {
        await runSyncForPages([imported], 7, false);
      }
    } finally {
      importingFbIdsRef.current.delete(fbPage.id);
    }
  };

  const handleImportAllFbPages = async () => {
    const linkedIds = new Set(pagesRef.current.map((p) => p.fbPageId).filter(Boolean));
    const unlinked = managedFacebookPages.filter((p) => !linkedIds.has(p.id));
    if (unlinked.length === 0) return;

    const importedPages: FacebookPage[] = [];
    try {
      for (const fbPage of unlinked) {
        const imported = await importOrLinkSingleFbPage(fbPage);
        if (imported) {
          importedPages.push(imported);
        }
      }
      if (importedPages.length > 0) {
        await runSyncForPages(importedPages, 7, false);
      }
    } finally {
      for (const fbPage of unlinked) {
        importingFbIdsRef.current.delete(fbPage.id);
      }
    }
  };

  const handleSyncNow = async (days: number) => {
    const linked = pages.filter((p) => p.isActive && Boolean(p.fbPageId));
    await runSyncForPages(linked, days, false, false);
  };

  const handleSyncSinglePage = async (page: FacebookPage, days: number) => {
    if (!page.fbPageId) return;
    await runSyncForPages([page], days, false, false);
  };

  const handleToggleLiveSync = () => {
    const next = !liveSyncEnabled;
    setLiveSyncEnabled(next);
    try {
      window.localStorage.setItem(LIVE_SYNC_STORAGE_KEY, String(next));
    } catch {
      // Ignore storage error
    }
    if (next && fbStatus?.connected) {
      const activeAuto = pagesRef.current.filter(
        (p) => p.isActive && Boolean(p.fbPageId) && p.autoSyncEnabled,
      );
      if (activeAuto.length > 0) {
        void runSyncForPages(activeAuto, 2, true, true);
      }
    }
  };

  const hasAutoSyncPages = pages.some(
    (p) => p.isActive && Boolean(p.fbPageId) && p.autoSyncEnabled,
  );

  const userInitial = (user.displayName || user.email || 'U').charAt(0).toUpperCase();

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Mobile Sidebar Backdrop */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-[260px] bg-white border-r border-slate-200 flex flex-col justify-between transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div>
          <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src="/assets/aistudio/Facebook_Page_Analytics_Report1_feec98c9.png"
                alt="Facebook Page Report Logo"
                referrerPolicy="no-referrer"
                className="w-10 h-10 rounded-xl object-cover shrink-0"
              />
              <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap truncate">
                PagePulse
              </span>
            </div>
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              className="p-1.5 text-slate-400 hover:text-slate-700 lg:hidden"
              aria-label="បិទម៉ឺនុយ"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <nav className="p-3 space-y-1" aria-label="ការរុករកចម្បង">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileNavOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-blue-50 text-blue-700'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* User Footer */}
        <div className="p-4 border-t border-slate-200">
          <div className="flex items-center gap-3">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName || 'User avatar'}
                referrerPolicy="no-referrer"
                className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded-full bg-slate-200 text-slate-700 text-xs font-semibold flex items-center justify-center shrink-0">
                {userInitial}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-slate-900 truncate">
                {user.displayName || 'អ្នកប្រើប្រាស់'}
              </div>
              <div className="text-[11px] text-slate-500 truncate">{user.email}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void signOutUser()}
            className="mt-3 w-full inline-flex items-center justify-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            ចាកចេញពីគណនី
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="p-2 -ml-2 text-slate-600 hover:text-slate-900 lg:hidden"
              aria-label="បើកម៉ឺនុយ"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline whitespace-nowrap">
                ទំព័រដើម
              </span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-semibold text-slate-900 truncate">{activeNavLabel}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {fbStatus?.connected && hasAutoSyncPages && (
              <button
                type="button"
                onClick={handleToggleLiveSync}
                className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  liveSyncEnabled
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Radio className={`w-3.5 h-3.5 ${liveSyncing ? 'animate-spin' : ''}`} />
                <span>
                  {liveSyncEnabled
                    ? liveSyncing
                      ? 'Live Sync...'
                      : 'Live Sync: បើក'
                    : 'Live Sync: បិទ'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => handleOpenLogReport()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
            >
              <FilePlus2 className="w-4 h-4" />
              <span>កត់ត្រារបាយការណ៍ថ្ងៃនេះ</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1280px] w-full mx-auto">
          {activeTab === 'overview' && (
            <OverviewView
              pages={pages}
              reports={reports}
              interactions={interactions}
              loading={loadingData}
              seeding={seeding}
              fbConnected={Boolean(fbStatus?.connected)}
              syncing={syncing}
              liveSyncEnabled={liveSyncEnabled}
              liveSyncing={liveSyncing}
              lastLiveSyncAt={lastLiveSyncAt}
              syncMessage={syncMessage}
              onSyncNow={handleSyncNow}
              onSyncPage={handleSyncSinglePage}
              onToggleLiveSync={handleToggleLiveSync}
              onAutoSyncRange={ensureRangeSynced}
              onSeedSample={handleSeedSample}
              onOpenNewPage={() => setPageModalState({ isOpen: true, editingPage: null })}
              onNavigatePages={() => setActiveTab('pages')}
              onOpenLogReport={handleOpenLogReport}
              onRequestDeleteReport={(report) => setDeleteTarget({ kind: 'report', report })}
              onRequestDeleteInteraction={(interaction) =>
                setDeleteTarget({ kind: 'interaction', interaction })
              }
              onRequestDeleteAllInteractions={(items, label) =>
                setDeleteTarget({ kind: 'interactions-bulk', interactions: items, label })
              }
              onNavigateReports={() => setActiveTab('reports')}
              onNavigateInteractions={() => setActiveTab('interactions')}
            />
          )}

          {activeTab === 'reports' && (
            <DailyReportsView
              pages={pages}
              reports={reports}
              interactions={interactions}
              loading={loadingData}
              onOpenLogReport={handleOpenLogReport}
              onInspectPageInteractions={(pageId, date) => {
                const targetPage = pages.find((p) => p.id === pageId);
                if (targetPage) {
                  setInspectInteractionsModal({ page: targetPage, focusDate: date });
                }
              }}
              onRequestDeleteReport={(report) => setDeleteTarget({ kind: 'report', report })}
              onRequestDeleteAllReports={(items) =>
                setDeleteTarget({ kind: 'reports-bulk', reports: items })
              }
            />
          )}

          {activeTab === 'interactions' && (
            <InteractionsView
              pages={pages}
              interactions={interactions}
              loading={loadingData}
              fbConnected={Boolean(fbStatus?.connected)}
              syncing={syncing}
              liveSyncEnabled={liveSyncEnabled}
              liveSyncing={liveSyncing}
              lastLiveSyncAt={lastLiveSyncAt}
              syncMessage={syncMessage}
              onSyncNow={handleSyncNow}
              onToggleLiveSync={handleToggleLiveSync}
              onAutoSyncRange={ensureRangeSynced}
              onNavigatePages={() => setActiveTab('pages')}
              onRequestDeleteInteraction={(interaction) =>
                setDeleteTarget({ kind: 'interaction', interaction })
              }
              onRequestDeleteAllInteractions={(items, label) =>
                setDeleteTarget({ kind: 'interactions-bulk', interactions: items, label })
              }
            />
          )}

          {activeTab === 'pages' && (
            <PagesView
              pages={pages}
              reports={reports}
              loading={loadingData}
              fbStatus={fbStatus}
              fbStatusError={fbStatusError}
              managedFacebookPages={managedFacebookPages}
              syncing={syncing}
              syncMessage={syncMessage}
              onRefreshFbStatus={refreshFacebookStatus}
              onDisconnectFb={handleDisconnectFb}
              onImportFbPage={handleImportFbPage}
              onImportAllFbPages={handleImportAllFbPages}
              onSyncNow={handleSyncNow}
              onToggleAutoSync={(page) => togglePageAutoSync(page.id, !page.autoSyncEnabled)}
              onOpenNewPage={() => setPageModalState({ isOpen: true, editingPage: null })}
              onEditPage={(page) => setPageModalState({ isOpen: true, editingPage: page })}
              onToggleActive={(page) => togglePageActive(page.id, !page.isActive)}
              onRequestDeletePage={(page) => setDeleteTarget({ kind: 'page', page })}
              onOpenLogReport={handleOpenLogReport}
              onInspectPageInteractions={(page) => setInspectInteractionsModal({ page })}
            />
          )}
        </main>
      </div>

      {/* Modals */}
      <ReportFormModal
        isOpen={reportModalState.isOpen}
        pages={pages}
        existingReports={reports}
        initialPageId={reportModalState.pageId}
        initialDate={reportModalState.date}
        onClose={() => setReportModalState({ isOpen: false })}
        onSubmit={handleReportSubmit}
      />

      <PageFormModal
        isOpen={pageModalState.isOpen}
        editingPage={pageModalState.editingPage}
        managedFacebookPages={managedFacebookPages}
        onClose={() => setPageModalState({ isOpen: false, editingPage: null })}
        onSubmit={handlePageSubmit}
      />

      {inspectInteractionsModal && (
        <PageInteractionsModal
          page={inspectInteractionsModal.page}
          interactions={interactions}
          initialRange="30d"
          focusDate={inspectInteractionsModal.focusDate}
          fbConnected={Boolean(fbStatus?.connected)}
          syncing={syncing}
          onSyncPage={handleSyncSinglePage}
          onAutoSyncPageRange={(page, days) => ensureRangeSynced(days, page.id)}
          onRequestDeleteInteraction={(interaction) =>
            setDeleteTarget({ kind: 'interaction', interaction })
          }
          onRequestDeleteAllInteractions={(items, label) =>
            setDeleteTarget({ kind: 'interactions-bulk', interactions: items, label })
          }
          onClose={() => setInspectInteractionsModal(null)}
        />
      )}

      <ConfirmDeleteModal
        isOpen={deleteTarget !== null}
        title={
          deleteTarget?.kind === 'page'
            ? `លុប Page «${deleteTarget.page.name}»?`
            : deleteTarget?.kind === 'reports-bulk'
              ? `លុបរបាយការណ៍ប្រចាំថ្ងៃទាំងអស់ (${deleteTarget.reports.length})?`
              : deleteTarget?.kind === 'interaction'
                ? `លុបសកម្មភាពរបស់ «${deleteTarget.interaction.actorName}»?`
                : deleteTarget?.kind === 'interactions-bulk'
                  ? `លុបសកម្មភាពទាំងអស់ (${deleteTarget.interactions.length})?`
                  : 'លុបរបាយការណ៍ប្រចាំថ្ងៃ?'
        }
        description={
          deleteTarget?.kind === 'page'
            ? 'ការលុប Page នេះនឹងលុបរបាយការណ៍ប្រចាំថ្ងៃ និងសកម្មភាពទាំងអស់ដែលពាក់ព័ន្ធជាមួយវា។ សកម្មភាពនេះមិនអាចត្រឡប់វិញបានទេ។'
            : deleteTarget?.kind === 'reports-bulk'
              ? `តើអ្នកប្រាកដជាចង់លុបរបាយការណ៍ប្រចាំថ្ងៃចំនួន ${deleteTarget.reports.length} កំណត់ត្រាដែលកំពុងបង្ហាញមែនទេ?`
              : deleteTarget?.kind === 'interaction'
                ? `តើអ្នកប្រាកដជាចង់លុបសកម្មភាព ${deleteTarget.interaction.interactionType === 'chat' ? 'Chat' : 'Comment'} របស់ «${deleteTarget.interaction.actorName}» ថ្ងៃ ${deleteTarget.interaction.date} មែនទេ?`
                : deleteTarget?.kind === 'interactions-bulk'
                  ? `តើអ្នកប្រាកដជាចង់លុបសកម្មភាពទាំងអស់ចំនួន ${deleteTarget.interactions.length} កំណត់ត្រាសម្រាប់ «${deleteTarget.label}» មែនទេ? Live Sync នឹងមិនទាញសកម្មភាពដែលបានលុបទាំងនេះមកវិញដោយស្វ័យប្រវត្តិទេ លើកលែងតែអ្នកចុច «ទាញឈ្មោះពី FB» ដោយដៃ។`
                  : deleteTarget?.kind === 'report'
                    ? `តើអ្នកប្រាកដជាចង់លុបរបាយការណ៍របស់ «${deleteTarget.report.pageName}» សម្រាប់ថ្ងៃ ${deleteTarget.report.date} មែនទេ?`
                    : ''
        }
        deleting={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <WorkspaceShell />
      </AuthProvider>
    </ErrorBoundary>
  );
}
