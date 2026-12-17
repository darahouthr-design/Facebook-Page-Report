import { useEffect, useMemo, useState } from 'react';
import {
  Download,
  ExternalLink,
  Link2,
  MessageCircle,
  MessageSquare,
  Radio,
  RefreshCw,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import { exportInteractionsToCsv } from '../lib/csvExport';
import {
  formatDisplayDate,
  formatNumber,
  getDateRangeBounds,
  getDaysCountForRange,
  type DateRangeKey,
} from '../lib/dateUtils';
import {
  computeResponseOverviewStats,
  evaluateResponse,
  formatDurationKhmer,
  formatExactDateTime,
  summarizeResponders,
  type ResponseTier,
} from '../lib/responseTime';
import type { FacebookPage, PageInteraction } from '../types/report';

interface InteractionsViewProps {
  pages: FacebookPage[];
  interactions: PageInteraction[];
  loading: boolean;
  fbConnected: boolean;
  syncing: boolean;
  liveSyncEnabled: boolean;
  liveSyncing: boolean;
  lastLiveSyncAt: string | null;
  syncMessage: string | null;
  onSyncNow: (days: number) => Promise<void>;
  onToggleLiveSync: () => void;
  onAutoSyncRange: (days: number, pageId?: string) => void;
  onNavigatePages: () => void;
  onRequestDeleteInteraction: (interaction: PageInteraction) => void;
  onRequestDeleteAllInteractions: (items: PageInteraction[], label: string) => void;
}

const RANGE_OPTIONS: { key: DateRangeKey; label: string }[] = [
  { key: '1d', label: '១ ថ្ងៃ' },
  { key: '7d', label: '៧ ថ្ងៃ' },
  { key: '14d', label: '១៤ ថ្ងៃ' },
  { key: '30d', label: '៣០ ថ្ងៃ' },
  { key: 'month', label: 'ខែនេះ' },
];

type TypeFilter = 'all' | 'comment' | 'chat' | 'replied' | 'fast' | 'slow' | 'missed';
type ViewMode = 'timeline' | 'responders' | 'people';

interface PersonSummary {
  key: string;
  actorName: string;
  pageName: string;
  commentCount: number;
  chatCount: number;
  totalCount: number;
  latestMessage: string;
  latestResponderName: string;
  latestReplyToName: string;
  latestOccurredAt: string;
  latestDate: string;
  latestPermalink: string;
  latestItem: PageInteraction;
  items: PageInteraction[];
}

function formatTimeOnly(isoStr: string | null): string {
  if (!isoStr) return '';
  const ms = Date.parse(isoStr);
  if (Number.isNaN(ms)) return '';
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

function getTierTextClass(tier: ResponseTier): string {
  if (tier === 'fast') return 'text-emerald-700';
  if (tier === 'moderate') return 'text-sky-700';
  if (tier === 'slow') return 'text-amber-700';
  if (tier === 'missed') return 'text-red-700';
  if (tier === 'self_reply') return 'text-indigo-700';
  return 'text-slate-500';
}

export function InteractionsView({
  pages,
  interactions,
  loading,
  fbConnected,
  syncing,
  liveSyncEnabled,
  liveSyncing,
  lastLiveSyncAt,
  syncMessage,
  onSyncNow,
  onToggleLiveSync,
  onAutoSyncRange,
  onNavigatePages,
  onRequestDeleteInteraction,
  onRequestDeleteAllInteractions,
}: InteractionsViewProps) {
  const [selectedPageId, setSelectedPageId] = useState<string>('all');
  const [dateRange, setDateRange] = useState<DateRangeKey>('7d');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('timeline');
  const [searchQuery, setSearchQuery] = useState('');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const { start, end } = useMemo(() => getDateRangeBounds(dateRange), [dateRange]);
  const hasLinkedFbPages = useMemo(
    () => pages.some((p) => p.isActive && Boolean(p.fbPageId)),
    [pages],
  );
  const syncDays = dateRange === '1d' ? 2 : getDaysCountForRange(dateRange);
  const activeRangeLabel = RANGE_OPTIONS.find((r) => r.key === dateRange)?.label ?? '';

  useEffect(() => {
    if (!fbConnected || !hasLinkedFbPages) return;
    onAutoSyncRange(syncDays, selectedPageId !== 'all' ? selectedPageId : undefined);
  }, [fbConnected, hasLinkedFbPages, syncDays, selectedPageId, onAutoSyncRange]);

  const pagesById = useMemo(() => {
    const map = new Map<string, FacebookPage>();
    pages.forEach((p) => map.set(p.id, p));
    return map;
  }, [pages]);

  const baseInteractions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return interactions.filter((item) => {
      if (item.date < start || item.date > end) return false;
      if (selectedPageId !== 'all' && item.pageId !== selectedPageId) return false;
      if (q) {
        const displayPage = pagesById.get(item.pageId)?.name ?? item.pageName;
        const hay =
          `${item.actorName} ${item.responderName} ${item.replyToName} ${item.message} ${item.replyMessage} ${displayPage} ${item.date}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [interactions, start, end, selectedPageId, searchQuery, pagesById]);

  const responseStats = useMemo(
    () => computeResponseOverviewStats(baseInteractions, nowMs),
    [baseInteractions, nowMs],
  );

  const typeCounts = useMemo(() => {
    let comment = 0;
    let chat = 0;
    let replied = 0;
    for (const item of baseInteractions) {
      if (item.interactionType === 'chat') chat += 1;
      else comment += 1;
      if (item.responderName || item.replyToName) replied += 1;
    }
    return {
      total: baseInteractions.length,
      comment,
      chat,
      replied,
      fast: responseStats.fastCount,
      slow: responseStats.slowCount,
      missed: responseStats.missedCount,
    };
  }, [baseInteractions, responseStats]);

  const filteredInteractions = useMemo(() => {
    if (typeFilter === 'all') return baseInteractions;
    if (typeFilter === 'replied') {
      return baseInteractions.filter((item) => Boolean(item.responderName || item.replyToName));
    }
    if (typeFilter === 'fast' || typeFilter === 'slow' || typeFilter === 'missed') {
      return baseInteractions.filter((item) => {
        const ev = evaluateResponse(item, nowMs);
        return ev.isIncomingInquiry && ev.tier === typeFilter;
      });
    }
    return baseInteractions.filter((item) => item.interactionType === typeFilter);
  }, [baseInteractions, typeFilter, nowMs]);

  const stats = useMemo(() => {
    let comments = 0;
    let chats = 0;
    const uniqueActors = new Set<string>();
    for (const item of filteredInteractions) {
      if (item.interactionType === 'chat') {
        chats += 1;
      } else {
        comments += 1;
      }
      uniqueActors.add(`${item.pageId}::${item.actorId || item.actorName}`);
    }
    return {
      comments,
      chats,
      uniquePeople: uniqueActors.size,
    };
  }, [filteredInteractions]);

  const responderSummaries = useMemo(
    () => summarizeResponders(filteredInteractions, pagesById, nowMs),
    [filteredInteractions, pagesById, nowMs],
  );

  const unrepliedItems = useMemo(
    () => filteredInteractions.filter((item) => !item.replyToName && !item.responderName),
    [filteredInteractions],
  );

  const personSummaries = useMemo<PersonSummary[]>(() => {
    const map = new Map<string, PersonSummary>();
    for (const item of filteredInteractions) {
      const displayPage = pagesById.get(item.pageId)?.name ?? item.pageName;
      const actorKey = `${item.pageId}::${item.actorId || item.actorName}`;
      const existing = map.get(actorKey);
      const timeVal = item.occurredAt || item.date;

      if (!existing) {
        map.set(actorKey, {
          key: actorKey,
          actorName: item.actorName,
          pageName: displayPage,
          commentCount: item.interactionType === 'comment' ? 1 : 0,
          chatCount: item.interactionType === 'chat' ? 1 : 0,
          totalCount: 1,
          latestMessage: item.message,
          latestResponderName: item.responderName || '',
          latestReplyToName: item.replyToName || '',
          latestOccurredAt: item.occurredAt,
          latestDate: item.date,
          latestPermalink: item.permalinkUrl,
          latestItem: item,
          items: [item],
        });
      } else {
        if (item.interactionType === 'comment') existing.commentCount += 1;
        else existing.chatCount += 1;
        existing.totalCount += 1;
        existing.items.push(item);

        const existingTimeVal = existing.latestOccurredAt || existing.latestDate;
        if (timeVal > existingTimeVal) {
          existing.latestOccurredAt = item.occurredAt;
          existing.latestDate = item.date;
          existing.latestItem = item;
          if (item.message) existing.latestMessage = item.message;
          if (item.responderName) existing.latestResponderName = item.responderName;
          if (item.replyToName) existing.latestReplyToName = item.replyToName;
          if (item.permalinkUrl) existing.latestPermalink = item.permalinkUrl;
        } else {
          if (!existing.latestResponderName && item.responderName) {
            existing.latestResponderName = item.responderName;
          }
          if (!existing.latestReplyToName && item.replyToName) {
            existing.latestReplyToName = item.replyToName;
          }
        }
      }
    }

    return Array.from(map.values()).sort((a, b) => {
      const timeCmp = (b.latestOccurredAt || b.latestDate).localeCompare(
        a.latestOccurredAt || a.latestDate,
      );
      if (timeCmp !== 0) return timeCmp;
      return b.totalCount - a.totalCount;
    });
  }, [filteredInteractions, pagesById]);

  const selectedPageLabel =
    selectedPageId === 'all'
      ? 'គ្រប់ Page ទាំងអស់'
      : pagesById.get(selectedPageId)?.name ?? 'Page Facebook';

  const lastSyncTimeStr = formatTimeOnly(lastLiveSyncAt);

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Toolbar & Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label="ត្រងតាម Page Facebook"
              value={selectedPageId}
              onChange={(e) => setSelectedPageId(e.target.value)}
              className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
            >
              <option value="all">គ្រប់ Page ទាំងអស់ ({pages.length})</option>
              {pages.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>

            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setDateRange(opt.key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    dateRange === opt.key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {fbConnected && hasLinkedFbPages ? (
              <>
                <button
                  type="button"
                  onClick={onToggleLiveSync}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    liveSyncEnabled
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <Radio className={`w-3.5 h-3.5 ${liveSyncing ? 'animate-spin' : ''}`} />
                  <span>
                    {liveSyncEnabled
                      ? liveSyncing
                        ? 'Live Sync: កំពុងទាញ...'
                        : 'Live Sync: បើក'
                      : 'Live Sync: បិទ'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void onSyncNow(syncDays)}
                  disabled={syncing}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                  <span>
                    {syncing
                      ? 'កំពុងទាញឈ្មោះពី FB...'
                      : `ទាញឈ្មោះពី FB (${activeRangeLabel})`}
                  </span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onNavigatePages}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>ភ្ជាប់ Facebook Auto-Sync</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => exportInteractionsToCsv(selectedPageLabel, filteredInteractions)}
              disabled={filteredInteractions.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>ទាញយក CSV</span>
            </button>

            <button
              type="button"
              onClick={() =>
                onRequestDeleteAllInteractions(
                  filteredInteractions,
                  `${selectedPageLabel} (${activeRangeLabel})`,
                )
              }
              disabled={filteredInteractions.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>លុបសកម្មភាពទាំងអស់</span>
            </button>
          </div>
        </div>

        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 pt-1 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative min-w-[220px] flex-1 sm:flex-none">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ស្វែងរកតាមឈ្មោះ សារ ឬ Page..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
              />
            </div>

            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { key: 'all', label: `ទាំងអស់ (${typeCounts.total})` },
                  { key: 'comment', label: `អ្នក Comment (${typeCounts.comment})` },
                  { key: 'chat', label: `អ្នក Chat (${typeCounts.chat})` },
                  { key: 'replied', label: `មានអ្នកឆ្លើយតប (${typeCounts.replied})` },
                  { key: 'fast', label: `Reply លឿន (${typeCounts.fast})` },
                  { key: 'slow', label: `Reply យឺត (${typeCounts.slow})` },
                  { key: 'missed', label: `មិន Reply (${typeCounts.missed})` },
                ] as const
              ).map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTypeFilter(t.key)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    typeFilter === t.key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setViewMode('timeline')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === 'timeline'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                បញ្ជីលម្អិត
              </button>
              <button
                type="button"
                onClick={() => setViewMode('responders')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === 'responders'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                តាមដានអ្នកឆ្លើយតប (Reply)
              </button>
              <button
                type="button"
                onClick={() => setViewMode('people')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === 'people'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                សង្ខេបតាមឈ្មោះ
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
            {lastSyncTimeStr && (
              <span>Live Sync ចុងក្រោយ: {lastSyncTimeStr}</span>
            )}
            <span>
              {formatDisplayDate(start)} – {formatDisplayDate(end)}
            </span>
          </div>
        </div>
      </div>

      {syncMessage && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-2.5 text-xs text-blue-800">
          {syncMessage}
        </div>
      )}

      {/* 3-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>អ្នកចូលរួមសរុប (តាមឈ្មោះ)</span>
            <Users className="w-4 h-4 text-slate-600" />
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {formatNumber(stats.uniquePeople)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            ចន្លោះពេល {activeRangeLabel}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>ចំនួន Comment ដែលបានទាញ</span>
            <MessageSquare className="w-4 h-4 text-teal-600" />
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-teal-700">
            {formatNumber(stats.comments)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            ទាញពី Post និង Reply លើ Page
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>ចំនួន Chat ដែលបានទាញ</span>
            <MessageCircle className="w-4 h-4 text-blue-600" />
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-blue-700">
            {formatNumber(stats.chats)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            អាស្រ័យលើសិទ្ធិ Messenger API របស់ Meta
          </div>
        </div>
      </div>

      {/* Data Table */}
      {filteredInteractions.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2.5">
          <Users className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-medium text-slate-800">
            មិនទាន់មានទិន្នន័យឈ្មោះអ្នក Comment ឬ Chat ក្នុងចន្លោះពេលនេះទេ
          </p>
          <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
            {fbConnected && hasLinkedFbPages
              ? 'Live Sync នឹងទាញទិន្នន័យដោយស្វ័យប្រវត្តិ ឬអ្នកអាចចុចប៊ូតុង «ទាញឈ្មោះពី FB» ខាងលើដើម្បីទាញភ្លាមៗ។'
              : 'សូមភ្ជាប់គណនី Facebook ក្នុងទំព័រ «គ្រប់គ្រង Page» ដើម្បីបើកការទាញឈ្មោះអ្នក Comment / Chat ដោយស្វ័យប្រវត្តិ។'}
          </p>
        </div>
      ) : viewMode === 'responders' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-200">
          <div>
            <div className="px-5 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800">
                តាមដានល្បឿនអ្នកឆ្លើយតប (≤ ៥ នាទី: លឿន · ១០–១៥ នាទី: យឺត · ≥ ១៥ នាទី: មិន Reply)
              </span>
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                មធ្យម៖{' '}
                {responseStats.avgResponseMs !== null
                  ? formatDurationKhmer(responseStats.avgResponseMs)
                  : '—'}
              </span>
            </div>
            {responderSummaries.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                មិនទាន់មានអ្នកឆ្លើយតប (Reply) ក្នុងចន្លោះពេលនេះទេ។
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/40 text-xs font-medium text-slate-500">
                      <th className="py-2.5 px-5">ឈ្មោះអ្នកឆ្លើយតប</th>
                      <th className="py-2.5 px-4">Page</th>
                      <th className="py-2.5 px-4 text-right">Reply សរុប</th>
                      <th className="py-2.5 px-4 text-right text-emerald-700">លឿន (≤5m)</th>
                      <th className="py-2.5 px-4 text-right text-sky-700">មធ្យម (5–10m)</th>
                      <th className="py-2.5 px-4 text-right text-amber-700">យឺត (10–15m)</th>
                      <th className="py-2.5 px-4 text-right text-red-700">មិន Reply (≥15m)</th>
                      <th className="py-2.5 px-5">ពេលវេលាឆ្លើយតបមធ្យម</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {responderSummaries.map((resp) => (
                      <tr key={resp.key} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-2.5 px-5 font-medium text-slate-900 whitespace-nowrap">
                          {resp.responderName}
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-600 max-w-[180px] truncate">
                          {resp.pageNames.join(', ')}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {formatNumber(resp.totalReplies)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-emerald-700">
                          {formatNumber(resp.fastCount)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-sky-700">
                          {formatNumber(resp.moderateCount)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-amber-700">
                          {formatNumber(resp.slowCount)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-red-700">
                          {formatNumber(resp.missedSlaCount)}
                        </td>
                        <td className="py-2.5 px-5 text-xs whitespace-nowrap">
                          <div className="font-mono tabular-nums font-medium text-slate-900">
                            {resp.avgDurationMs !== null
                              ? formatDurationKhmer(resp.avgDurationMs)
                              : '—'}
                          </div>
                          {resp.minDurationMs !== null && resp.maxDurationMs !== null && (
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              លឿនបំផុត {formatDurationKhmer(resp.minDurationMs)} · យឺតបំផុត{' '}
                              {formatDurationKhmer(resp.maxDurationMs)}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {unrepliedItems.length > 0 && (
            <div>
              <div className="px-5 py-2.5 bg-red-50/60 border-b border-red-100 text-xs font-semibold text-red-800">
                អ្នកប្រើប្រាស់ដែលមិនទាន់មានអ្នកឆ្លើយតប ({formatNumber(unrepliedItems.length)})
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/40 text-xs font-medium text-slate-500">
                      <th className="py-2 px-5">ម៉ោងអ្នកប្រើប្រាស់ផ្ញើ</th>
                      <th className="py-2 px-4">Page Facebook</th>
                      <th className="py-2 px-4">ឈ្មោះអ្នកប្រើប្រាស់</th>
                      <th className="py-2 px-4">រយៈពេលទុកចោល</th>
                      <th className="py-2 px-5">ខ្លឹមសារ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {unrepliedItems.map((item) => {
                      const ev = evaluateResponse(item, nowMs);
                      return (
                        <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-2.5 px-5 whitespace-nowrap font-mono tabular-nums text-xs text-slate-600">
                            {ev.customerTimeFull}
                          </td>
                          <td className="py-2.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                            {pagesById.get(item.pageId)?.name ?? item.pageName}
                          </td>
                          <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                            {item.actorName}
                          </td>
                          <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                            <div className={`font-medium ${getTierTextClass(ev.tier)}`}>
                              {ev.statusLabel}
                            </div>
                            <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                              {ev.durationLabel}
                            </div>
                          </td>
                          <td
                            className="py-2.5 px-5 text-xs text-slate-600 max-w-xs truncate"
                            title={item.message}
                          >
                            {item.message || <span className="text-slate-400">—</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : viewMode === 'people' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-5">ឈ្មោះអ្នកប្រើប្រាស់</th>
                  <th className="py-2.5 px-4">Page Facebook</th>
                  <th className="py-2.5 px-4 text-right">Comment</th>
                  <th className="py-2.5 px-4 text-right">Chat</th>
                  <th className="py-2.5 px-4 text-right">សរុប</th>
                  <th className="py-2.5 px-4">អ្នកឆ្លើយតប & ល្បឿន</th>
                  <th className="py-2.5 px-4">សារចុងក្រោយ</th>
                  <th className="py-2.5 px-4">ពេលវេលាចុងក្រោយ</th>
                  <th className="py-2.5 px-5 text-right">សកម្មភាព</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {personSummaries.map((person) => {
                  const ev = evaluateResponse(person.latestItem, nowMs);
                  return (
                    <tr key={person.key} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-2.5 px-5 font-medium text-slate-900 whitespace-nowrap">
                        {person.actorName}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {person.pageName}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-teal-700">
                        {formatNumber(person.commentCount)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-blue-700">
                        {formatNumber(person.chatCount)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                        {formatNumber(person.totalCount)}
                      </td>
                      <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                        {person.latestResponderName ? (
                          <div>
                            <div className="font-medium text-emerald-700">
                              {person.latestResponderName}
                              {ev.replyTimeFull && (
                                <span className="font-mono tabular-nums text-[11px] text-slate-500 font-normal ml-1.5">
                                  ({ev.replyTimeFull})
                                </span>
                              )}
                            </div>
                            {ev.durationLabel && (
                              <div className={`text-[11px] mt-0.5 ${getTierTextClass(ev.tier)}`}>
                                {ev.statusLabel} · {ev.durationLabel}
                              </div>
                            )}
                          </div>
                        ) : person.latestReplyToName ? (
                          <span className="text-indigo-700">
                            ឆ្លើយតបទៅ {person.latestReplyToName}
                          </span>
                        ) : (
                          <div>
                            <div className={`font-medium ${getTierTextClass(ev.tier)}`}>
                              {ev.statusLabel}
                            </div>
                            <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                              រង់ចាំ {ev.durationLabel}
                            </div>
                          </div>
                        )}
                      </td>
                      <td
                        className="py-2.5 px-4 text-xs text-slate-600 max-w-xs truncate"
                        title={person.latestMessage}
                      >
                        {person.latestMessage || <span className="text-slate-400">—</span>}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap font-mono tabular-nums text-xs text-slate-600">
                        {formatExactDateTime(person.latestOccurredAt, person.latestDate)}
                      </td>
                      <td className="py-2.5 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-2">
                          {person.latestPermalink && (
                            <a
                              href={person.latestPermalink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700"
                            >
                              <span>មើល Post</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              onRequestDeleteAllInteractions(person.items, person.actorName)
                            }
                            className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors"
                            aria-label={`លុបសកម្មភាពរបស់ ${person.actorName}`}
                            title="លុប"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-5">ថ្ងៃ និងម៉ោងផ្ញើ</th>
                  <th className="py-2.5 px-4">Page Facebook</th>
                  <th className="py-2.5 px-4">ប្រភេទ</th>
                  <th className="py-2.5 px-4">ឈ្មោះអ្នកប្រើប្រាស់</th>
                  <th className="py-2.5 px-4">អ្នកឆ្លើយតប & ម៉ោង Reply</th>
                  <th className="py-2.5 px-4">រយៈពេល & ល្បឿនឆ្លើយតប</th>
                  <th className="py-2.5 px-4">ខ្លឹមសារ Comment / Chat</th>
                  <th className="py-2.5 px-5 text-right">សកម្មភាព</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredInteractions.map((item) => {
                  const ev = evaluateResponse(item, nowMs);
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-2.5 px-5 whitespace-nowrap font-mono tabular-nums text-xs text-slate-600">
                        {ev.customerTimeFull}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                        {pagesById.get(item.pageId)?.name ?? item.pageName}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        {item.interactionType === 'chat' ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700">
                            <MessageCircle className="w-3.5 h-3.5" />
                            Chat
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700">
                            <MessageSquare className="w-3.5 h-3.5" />
                            Comment
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <div className="font-medium text-slate-900">{item.actorName}</div>
                        {item.replyToName && (
                          <div className="text-[11px] text-indigo-700 mt-0.5">
                            ↳ ឆ្លើយតបទៅ៖ {item.replyToName}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-xs max-w-[220px]">
                        {item.responderName ? (
                          <div>
                            <div className="font-medium text-emerald-700 truncate">
                              {item.responderName}
                              {ev.replyTimeFull && (
                                <span className="font-mono tabular-nums text-[11px] text-slate-500 font-normal ml-1.5">
                                  ({ev.replyTimeFull})
                                </span>
                              )}
                            </div>
                            {item.replyMessage && (
                              <div
                                className="text-[11px] text-slate-500 truncate mt-0.5"
                                title={item.replyMessage}
                              >
                                {item.replyMessage}
                              </div>
                            )}
                          </div>
                        ) : item.replyToName ? (
                          <span className="text-indigo-700">សកម្មភាពឆ្លើយតប</span>
                        ) : (
                          <div>
                            <div className="text-red-700 font-medium">មិនទាន់ឆ្លើយតប</div>
                            {ev.customerClock && (
                              <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                                រង់ចាំតាំងពី {ev.customerClock}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                        <div className={`font-medium ${getTierTextClass(ev.tier)}`}>
                          {ev.statusLabel}
                        </div>
                        {ev.durationLabel && (
                          <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                            {ev.isReplied ? `ឆ្លើយតបក្នុង ${ev.durationLabel}` : `ទុកចោល ${ev.durationLabel}`}
                          </div>
                        )}
                      </td>
                      <td
                        className="py-2.5 px-4 text-xs text-slate-600 max-w-sm truncate"
                        title={item.message}
                      >
                        {item.message || <span className="text-slate-400">—</span>}
                      </td>
                      <td className="py-2.5 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-2">
                          {item.permalinkUrl && (
                            <a
                              href={item.permalinkUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700"
                            >
                              <span>មើល Post</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => onRequestDeleteInteraction(item)}
                            className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors"
                            aria-label={`លុបសកម្មភាពរបស់ ${item.actorName}`}
                            title="លុប"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
