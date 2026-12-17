import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Clock,
  Database,
  Download,
  ExternalLink,
  FilePlus2,
  FolderPlus,
  Link2,
  MessageCircle,
  MessageSquare,
  Pencil,
  Radio,
  RefreshCw,
  Trash2,
  Users,
} from 'lucide-react';
import { DailyTrendChart, type DailyChartPoint } from './DailyTrendChart';
import { PageInteractionsModal } from './PageInteractionsModal';
import { exportInteractionsToCsv } from '../lib/csvExport';
import {
  enumerateDatesBetween,
  formatDisplayDate,
  formatNumber,
  getDateRangeBounds,
  getDaysCountForRange,
  getTodayDateString,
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
import type { DailyReport, FacebookPage, PageInteraction } from '../types/report';

interface OverviewViewProps {
  pages: FacebookPage[];
  reports: DailyReport[];
  interactions: PageInteraction[];
  loading: boolean;
  seeding: boolean;
  fbConnected: boolean;
  syncing: boolean;
  liveSyncEnabled: boolean;
  liveSyncing: boolean;
  lastLiveSyncAt: string | null;
  syncMessage: string | null;
  onSyncNow: (days: number) => Promise<void>;
  onSyncPage: (page: FacebookPage, days: number) => Promise<void>;
  onToggleLiveSync: () => void;
  onAutoSyncRange: (days: number, pageId?: string) => void;
  onSeedSample: () => Promise<void>;
  onOpenNewPage: () => void;
  onNavigatePages: () => void;
  onOpenLogReport: (pageId?: string, date?: string) => void;
  onRequestDeleteReport: (report: DailyReport) => void;
  onRequestDeleteInteraction: (interaction: PageInteraction) => void;
  onRequestDeleteAllInteractions: (items: PageInteraction[], label: string) => void;
  onNavigateReports: () => void;
  onNavigateInteractions: () => void;
}

const RANGE_OPTIONS: { key: DateRangeKey; label: string }[] = [
  { key: '1d', label: '១ ថ្ងៃ' },
  { key: '7d', label: '៧ ថ្ងៃ' },
  { key: '14d', label: '១៤ ថ្ងៃ' },
  { key: '30d', label: '៣០ ថ្ងៃ' },
  { key: 'month', label: 'ខែនេះ' },
];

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

export function OverviewView({
  pages,
  reports,
  interactions,
  loading,
  seeding,
  fbConnected,
  syncing,
  liveSyncEnabled,
  liveSyncing,
  lastLiveSyncAt,
  syncMessage,
  onSyncNow,
  onSyncPage,
  onToggleLiveSync,
  onAutoSyncRange,
  onSeedSample,
  onOpenNewPage,
  onNavigatePages,
  onOpenLogReport,
  onRequestDeleteReport,
  onRequestDeleteInteraction,
  onRequestDeleteAllInteractions,
  onNavigateReports,
  onNavigateInteractions,
}: OverviewViewProps) {
  const [selectedPageId, setSelectedPageId] = useState<string>('all');
  const [dateRange, setDateRange] = useState<DateRangeKey>('7d');
  const [interactionTypeFilter, setInteractionTypeFilter] = useState<
    'all' | 'comment' | 'chat' | 'replied' | 'fast' | 'slow' | 'missed'
  >('all');
  const [interactionViewMode, setInteractionViewMode] = useState<
    'timeline' | 'responders' | 'people'
  >('timeline');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [selectedInteractionModal, setSelectedInteractionModal] = useState<{
    page: FacebookPage;
    focusDate?: string;
  } | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const today = getTodayDateString();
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

  const filteredReports = useMemo(() => {
    return reports.filter((r) => {
      if (r.date < start || r.date > end) return false;
      if (selectedPageId !== 'all' && r.pageId !== selectedPageId) return false;
      return true;
    });
  }, [reports, start, end, selectedPageId]);

  const dateBuckets = useMemo(() => enumerateDatesBetween(start, end), [start, end]);

  const chartData: DailyChartPoint[] = useMemo(() => {
    const map = new Map<string, { chatCount: number; commentCount: number }>();
    filteredReports.forEach((r) => {
      const prev = map.get(r.date) || { chatCount: 0, commentCount: 0 };
      map.set(r.date, {
        chatCount: prev.chatCount + r.chatCount,
        commentCount: prev.commentCount + r.commentCount,
      });
    });
    return dateBuckets.map((date) => ({
      date,
      chatCount: map.get(date)?.chatCount ?? 0,
      commentCount: map.get(date)?.commentCount ?? 0,
    }));
  }, [filteredReports, dateBuckets]);

  const kpis = useMemo(() => {
    const totalChats = filteredReports.reduce((sum, r) => sum + r.chatCount, 0);
    const totalComments = filteredReports.reduce((sum, r) => sum + r.commentCount, 0);
    const totalInteractions = totalChats + totalComments;
    const uniqueLoggedDates = new Set(filteredReports.map((r) => r.date)).size;
    const dayDivisor = Math.max(1, uniqueLoggedDates);

    const activePagesCount = pages.filter((p) => p.isActive).length;
    const loggedTodayPageIds = new Set(
      reports.filter((r) => r.date === today).map((r) => r.pageId),
    );
    const todayChatTotal = reports
      .filter((r) => r.date === today && (selectedPageId === 'all' || r.pageId === selectedPageId))
      .reduce((sum, r) => sum + r.chatCount, 0);
    const todayCommentTotal = reports
      .filter((r) => r.date === today && (selectedPageId === 'all' || r.pageId === selectedPageId))
      .reduce((sum, r) => sum + r.commentCount, 0);

    const chatShare = totalInteractions > 0 ? Math.round((totalChats / totalInteractions) * 100) : 0;
    const commentShare = totalInteractions > 0 ? 100 - chatShare : 0;

    return {
      totalChats,
      totalComments,
      totalInteractions,
      avgChatsPerDay: Math.round(totalChats / dayDivisor),
      avgCommentsPerDay: Math.round(totalComments / dayDivisor),
      uniqueLoggedDates,
      activePagesCount,
      loggedTodayCount: loggedTodayPageIds.size,
      todayChatTotal,
      todayCommentTotal,
      chatShare,
      commentShare,
    };
  }, [filteredReports, pages, reports, today, selectedPageId]);

  const pageSummaries = useMemo(() => {
    return pages.map((page) => {
      const pageReports = filteredReports.filter((r) => r.pageId === page.id);
      const totalChats = pageReports.reduce((sum, r) => sum + r.chatCount, 0);
      const totalComments = pageReports.reduce((sum, r) => sum + r.commentCount, 0);
      const loggedDays = pageReports.length;
      const avgChats = loggedDays > 0 ? Math.round(totalChats / loggedDays) : 0;
      const avgComments = loggedDays > 0 ? Math.round(totalComments / loggedDays) : 0;
      const todayReport = reports.find((r) => r.pageId === page.id && r.date === today);
      const interactionCount = interactions.filter(
        (item) => item.pageId === page.id && item.date >= start && item.date <= end,
      ).length;

      return {
        page,
        totalChats,
        totalComments,
        loggedDays,
        avgChats,
        avgComments,
        todayReport,
        interactionCount,
      };
    });
  }, [pages, filteredReports, reports, interactions, today, start, end]);

  const recentDailyReports = useMemo(() => {
    return filteredReports.slice(0, 12);
  }, [filteredReports]);

  const filteredInteractions = useMemo(() => {
    return interactions.filter((item) => {
      if (item.date < start || item.date > end) return false;
      if (selectedPageId !== 'all' && item.pageId !== selectedPageId) return false;
      return true;
    });
  }, [interactions, start, end, selectedPageId]);

  const pagesById = useMemo(() => {
    const map = new Map<string, FacebookPage>();
    pages.forEach((p) => map.set(p.id, p));
    return map;
  }, [pages]);

  const responseStats = useMemo(
    () => computeResponseOverviewStats(filteredInteractions, nowMs),
    [filteredInteractions, nowMs],
  );

  const interactionTypeCounts = useMemo(() => {
    let comment = 0;
    let chat = 0;
    let replied = 0;
    for (const item of filteredInteractions) {
      if (item.interactionType === 'chat') chat += 1;
      else comment += 1;
      if (item.responderName || item.replyToName) replied += 1;
    }
    return {
      total: filteredInteractions.length,
      comment,
      chat,
      replied,
      fast: responseStats.fastCount,
      slow: responseStats.slowCount,
      missed: responseStats.missedCount,
    };
  }, [filteredInteractions, responseStats]);

  const scopedInteractions = useMemo(() => {
    if (interactionTypeFilter === 'all') return filteredInteractions;
    if (interactionTypeFilter === 'replied') {
      return filteredInteractions.filter((item) => Boolean(item.responderName || item.replyToName));
    }
    if (
      interactionTypeFilter === 'fast' ||
      interactionTypeFilter === 'slow' ||
      interactionTypeFilter === 'missed'
    ) {
      return filteredInteractions.filter((item) => {
        const ev = evaluateResponse(item, nowMs);
        return ev.isIncomingInquiry && ev.tier === interactionTypeFilter;
      });
    }
    return filteredInteractions.filter((item) => item.interactionType === interactionTypeFilter);
  }, [filteredInteractions, interactionTypeFilter, nowMs]);

  const recentInteractions = useMemo(() => {
    return scopedInteractions.slice(0, 15);
  }, [scopedInteractions]);

  const responderSummaries = useMemo(
    () => summarizeResponders(scopedInteractions, pagesById, nowMs),
    [scopedInteractions, pagesById, nowMs],
  );

  const unrepliedItems = useMemo(
    () =>
      scopedInteractions
        .filter((item) => !item.replyToName && !item.responderName)
        .slice(0, 15),
    [scopedInteractions],
  );

  const recentPersonSummaries = useMemo(() => {
    const map = new Map<
      string,
      {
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
    >();
    for (const item of scopedInteractions) {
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
    return Array.from(map.values())
      .sort((a, b) =>
        (b.latestOccurredAt || b.latestDate).localeCompare(a.latestOccurredAt || a.latestDate),
      )
      .slice(0, 15);
  }, [scopedInteractions, pagesById]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="bg-white border border-slate-200 rounded-xl p-5 h-28 animate-pulse" />
          ))}
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5 h-80 animate-pulse" />
      </div>
    );
  }

  if (pages.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 sm:p-12 text-center max-w-2xl mx-auto mt-6">
        <h2 className="text-xl font-semibold text-slate-900">
          ចាប់ផ្ដើមតាមដានរបាយការណ៍ Page Facebook របស់អ្នក
        </h2>
        <p className="text-sm text-slate-600 mt-2 max-w-lg mx-auto leading-relaxed">
          អ្នកអាចភ្ជាប់ Page Facebook ដោយផ្ទាល់ដើម្បីទាញទិន្នន័យ Chat និង Comment រៀងរាល់ថ្ងៃដោយស្វ័យប្រវត្តិ ឬបង្កើត Page ដោយដៃ។
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 mt-6">
          <button
            type="button"
            onClick={onNavigatePages}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Link2 className="w-4 h-4" />
            ភ្ជាប់ Page Facebook ផ្ទាល់
          </button>
          <button
            type="button"
            onClick={onOpenNewPage}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <FolderPlus className="w-4 h-4" />
            បន្ថែម Page ដោយដៃ
          </button>
          <button
            type="button"
            onClick={() => void onSeedSample()}
            disabled={seeding}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            <Database className="w-4 h-4" />
            {seeding ? 'កំពុងបញ្ចូល...' : 'បញ្ចូលទិន្នន័យសាកល្បង'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Workspace Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="ជ្រើសរើស Page Facebook"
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

          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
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

        <div className="flex flex-wrap items-center gap-2.5">
          {fbConnected && hasLinkedFbPages ? (
            <>
              <button
                type="button"
                onClick={onToggleLiveSync}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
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
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span>
                  {syncing ? 'កំពុងទាញទិន្នន័យ...' : `ទាញទិន្នន័យ FB (${activeRangeLabel})`}
                </span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onNavigatePages}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap shrink-0"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>ភ្ជាប់ Facebook Auto-Sync</span>
            </button>
          )}
          <span className="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
            {lastLiveSyncAt ? `Live: ${formatTimeOnly(lastLiveSyncAt)} · ` : ''}
            {formatDisplayDate(start)} – {formatDisplayDate(end)}
          </span>
        </div>
      </div>

      {syncMessage && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-2.5 text-xs text-blue-800">
          {syncMessage}
        </div>
      )}

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>សរុបអ្នកចូល Chat</span>
            <MessageCircle className="w-4 h-4 text-blue-600" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {formatNumber(kpis.totalChats)}
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
            <span>មធ្យម <strong className="font-mono tabular-nums text-slate-700">{formatNumber(kpis.avgChatsPerDay)}</strong>/ថ្ងៃ</span>
            <span aria-hidden="true">·</span>
            <span>ថ្ងៃនេះ <strong className="font-mono tabular-nums text-blue-700">{formatNumber(kpis.todayChatTotal)}</strong></span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>សរុប Comment</span>
            <MessageSquare className="w-4 h-4 text-teal-600" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {formatNumber(kpis.totalComments)}
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
            <span>មធ្យម <strong className="font-mono tabular-nums text-slate-700">{formatNumber(kpis.avgCommentsPerDay)}</strong>/ថ្ងៃ</span>
            <span aria-hidden="true">·</span>
            <span>ថ្ងៃនេះ <strong className="font-mono tabular-nums text-teal-700">{formatNumber(kpis.todayCommentTotal)}</strong></span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>សរុបអន្តរកម្ម (Chat + Comment)</span>
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {formatNumber(kpis.totalInteractions)}
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
            <span>Chat <strong className="font-mono tabular-nums text-slate-700">{kpis.chatShare}%</strong></span>
            <span aria-hidden="true">·</span>
            <span>Comment <strong className="font-mono tabular-nums text-slate-700">{kpis.commentShare}%</strong></span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>ការកត់ត្រាថ្ងៃនេះ</span>
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {kpis.loggedTodayCount} / {kpis.activePagesCount}
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
            <span>Page បានកត់ត្រាថ្ងៃនេះ</span>
            <span aria-hidden="true">·</span>
            <span>សរុប <strong className="font-mono tabular-nums text-slate-700">{kpis.uniqueLoggedDates}</strong> ថ្ងៃ</span>
          </div>
        </div>
      </div>

      {/* Daily Trend Chart */}
      <DailyTrendChart data={chartData} />

      {/* Page Performance Breakdown */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              សង្ខេបតាម Page Facebook នីមួយៗ
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              ទិន្នន័យថ្ងៃនេះ និងផលបូកក្នុងចន្លោះពេលដែលបានជ្រើសរើស
            </p>
          </div>
          <button
            type="button"
            onClick={onNavigateReports}
            className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap shrink-0"
          >
            មើលតារាងប្រចាំថ្ងៃ
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-5">ឈ្មោះ Page</th>
                <th className="py-2.5 px-4 text-right">Chat ថ្ងៃនេះ</th>
                <th className="py-2.5 px-4 text-right">Comment ថ្ងៃនេះ</th>
                <th className="py-2.5 px-4 text-right">សរុប Chat</th>
                <th className="py-2.5 px-4 text-right">សរុប Comment</th>
                <th className="py-2.5 px-4 text-right">មធ្យម Chat/ថ្ងៃ</th>
                <th className="py-2.5 px-5 text-right">សកម្មភាព</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {pageSummaries.map(
                ({ page, totalChats, totalComments, avgChats, todayReport, interactionCount }) => {
                  const targetMet = page.dailyChatTarget > 0 && avgChats >= page.dailyChatTarget;
                  return (
                    <tr key={page.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-5">
                        <div className="font-medium text-slate-900">{page.name}</div>
                        <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                          <span>{page.category}</span>
                          {page.fbPageId && page.autoSyncEnabled && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-blue-600">Auto-Sync</span>
                            </>
                          )}
                          {!page.isActive && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-amber-700">ផ្អាកតាមដាន</span>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {todayReport ? (
                          <span className="font-semibold text-blue-700">
                            {formatNumber(todayReport.chatCount)}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {todayReport ? (
                          <span className="font-semibold text-teal-700">
                            {formatNumber(todayReport.commentCount)}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                        {formatNumber(totalChats)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                        {formatNumber(totalComments)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        <span className={targetMet ? 'text-emerald-700 font-medium' : 'text-slate-700'}>
                          {formatNumber(avgChats)}
                        </span>
                        {page.dailyChatTarget > 0 && (
                          <span className="text-xs text-slate-400">
                            {' '}
                            / {formatNumber(page.dailyChatTarget)}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-5 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedInteractionModal({ page })}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                          >
                            <Users className="w-3.5 h-3.5" />
                            <span>ឈ្មោះអ្នក Comment / Chat</span>
                            <span className="font-mono tabular-nums">
                              ({formatNumber(interactionCount)})
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenLogReport(page.id, today)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                          >
                            <FilePlus2 className="w-3.5 h-3.5" />
                            {todayReport ? 'កែប្រែថ្ងៃនេះ' : 'កត់ត្រាថ្ងៃនេះ'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                },
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Automatic Recent Daily Reports */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              របាយការណ៍ប្រចាំថ្ងៃថ្មីៗ (ស្វ័យប្រវត្តិ)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              បង្ហាញទិន្នន័យអ្នកចូល Chat និង Comment ប្រចាំថ្ងៃថ្មីៗតាម Page នីមួយៗ ({activeRangeLabel})
            </p>
          </div>
          <button
            type="button"
            onClick={onNavigateReports}
            className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap shrink-0"
          >
            មើលរបាយការណ៍ទាំងអស់
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {recentDailyReports.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <p className="text-sm font-medium text-slate-800">
              មិនទាន់មានរបាយការណ៍ប្រចាំថ្ងៃក្នុងចន្លោះពេលនេះទេ
            </p>
            <p className="text-xs text-slate-500">
              {fbConnected && hasLinkedFbPages
                ? 'សូមចុច «ទាញទិន្នន័យ FB» ខាងលើ ដើម្បីទាញរបាយការណ៍ថ្មីៗដោយស្វ័យប្រវត្តិ។'
                : 'សូមភ្ជាប់ Facebook ឬចុច «កត់ត្រារបាយការណ៍ថ្ងៃនេះ» ដើម្បីបញ្ចូលទិន្នន័យ។'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-5">កាលបរិច្ឆេទ</th>
                  <th className="py-2.5 px-4">ឈ្មោះ Page</th>
                  <th className="py-2.5 px-4 text-right">អ្នកចូល Chat</th>
                  <th className="py-2.5 px-4 text-right">Comment</th>
                  <th className="py-2.5 px-4 text-right">សរុប</th>
                  <th className="py-2.5 px-4">ប្រភព</th>
                  <th className="py-2.5 px-5 text-right">សកម្មភាព</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {recentDailyReports.map((report) => {
                  const pageObj = pagesById.get(report.pageId);
                  const total = report.chatCount + report.commentCount;
                  return (
                    <tr key={report.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-2.5 px-5 whitespace-nowrap font-mono tabular-nums text-xs text-slate-700">
                        {formatDisplayDate(report.date)}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-slate-900">
                        {report.pageName}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-blue-700">
                        {formatNumber(report.chatCount)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-teal-700">
                        {formatNumber(report.commentCount)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-slate-800">
                        {formatNumber(total)}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap text-xs">
                        {report.syncSource === 'facebook' ? (
                          <span className="text-blue-700 font-medium">Facebook Auto</span>
                        ) : (
                          <span className="text-slate-600">ដោយដៃ</span>
                        )}
                      </td>
                      <td className="py-2.5 px-5 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          {pageObj && (
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedInteractionModal({ page: pageObj, focusDate: report.date })
                              }
                              className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap shrink-0"
                            >
                              <Users className="w-3.5 h-3.5" />
                              <span>មើលឈ្មោះ</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenLogReport(report.pageId, report.date)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-blue-700 whitespace-nowrap shrink-0"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>កែប្រែ</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onRequestDeleteReport(report)}
                            className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors"
                            aria-label={`លុបរបាយការណ៍ ${report.pageName} ថ្ងៃ ${report.date}`}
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
        )}
      </div>

      {/* Automatic Commenter, Chatter & Responder Tracking Report */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="flex flex-col gap-3 px-5 py-4 border-b border-slate-200">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                របាយការណ៍ឈ្មោះ «ឈ្មោះអ្នក Comment, អ្នក Chat និង អ្នកឆ្លើយតប» (ស្វ័យប្រវត្តិ)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                ទាញឈ្មោះអ្នក Comment (<span className="font-mono tabular-nums font-medium text-teal-700">{formatNumber(interactionTypeCounts.comment)}</span>), អ្នក Chat (<span className="font-mono tabular-nums font-medium text-blue-700">{formatNumber(interactionTypeCounts.chat)}</span>) និង តាមដានល្បឿនអ្នកឆ្លើយតប (Reply) ដោយស្វ័យប្រវត្តិ ({activeRangeLabel})
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  exportInteractionsToCsv(
                    selectedPageId === 'all'
                      ? 'គ្រប់ Page ទាំងអស់'
                      : pagesById.get(selectedPageId)?.name ?? 'Page Facebook',
                    scopedInteractions,
                  )
                }
                disabled={scopedInteractions.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>ទាញយក CSV</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onRequestDeleteAllInteractions(
                    scopedInteractions,
                    `${selectedPageId === 'all' ? 'គ្រប់ Page ទាំងអស់' : pagesById.get(selectedPageId)?.name ?? 'Page Facebook'} (${activeRangeLabel})`,
                  )
                }
                disabled={scopedInteractions.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>លុបសកម្មភាពទាំងអស់</span>
              </button>
              <button
                type="button"
                onClick={onNavigateInteractions}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap shrink-0"
              >
                មើលរបាយការណ៍ឈ្មោះទាំងអស់
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Responder Speed SLA Summary Strip */}
          {responseStats.totalInquiries > 0 && (
            <div className="bg-slate-50/80 border border-slate-200/80 rounded-lg px-3.5 py-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5 font-medium text-slate-700">
                  <Clock className="w-3.5 h-3.5 text-slate-500" />
                  <span>តាមដានល្បឿនឆ្លើយតប (Reply) ជាមួយអ្នកប្រើប្រាស់៖</span>
                </div>
                <div className="text-[11px] text-slate-500">
                  កម្រិតកំណត់៖ ≤ ៥ នាទី (លឿន) · ១០–១៥ នាទី (យឺត) · ≥ ១៥ នាទី (មិន Reply / ទុកចោល)
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() =>
                    setInteractionTypeFilter((prev) => (prev === 'fast' ? 'all' : 'fast'))
                  }
                  className={`text-left rounded-md border px-2.5 py-1.5 transition-colors ${
                    interactionTypeFilter === 'fast'
                      ? 'bg-emerald-50 border-emerald-300'
                      : 'bg-white border-slate-200 hover:border-emerald-300'
                  }`}
                >
                  <div className="text-[11px] text-emerald-700 font-medium">Reply លឿន (0–5 នាទី)</div>
                  <div className="font-mono tabular-nums font-bold text-slate-900 mt-0.5">
                    {formatNumber(responseStats.fastCount)}
                  </div>
                </button>
                <div className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5">
                  <div className="text-[11px] text-sky-700 font-medium">មធ្យម (5–10 នាទី)</div>
                  <div className="font-mono tabular-nums font-bold text-slate-900 mt-0.5">
                    {formatNumber(responseStats.moderateCount)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setInteractionTypeFilter((prev) => (prev === 'slow' ? 'all' : 'slow'))
                  }
                  className={`text-left rounded-md border px-2.5 py-1.5 transition-colors ${
                    interactionTypeFilter === 'slow'
                      ? 'bg-amber-50 border-amber-300'
                      : 'bg-white border-slate-200 hover:border-amber-300'
                  }`}
                >
                  <div className="text-[11px] text-amber-700 font-medium">Reply យឺត (10–15 នាទី)</div>
                  <div className="font-mono tabular-nums font-bold text-slate-900 mt-0.5">
                    {formatNumber(responseStats.slowCount)}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setInteractionTypeFilter((prev) => (prev === 'missed' ? 'all' : 'missed'))
                  }
                  className={`text-left rounded-md border px-2.5 py-1.5 transition-colors ${
                    interactionTypeFilter === 'missed'
                      ? 'bg-red-50 border-red-300'
                      : 'bg-white border-slate-200 hover:border-red-300'
                  }`}
                >
                  <div className="text-[11px] text-red-700 font-medium">មិន Reply (≥ 15 នាទី)</div>
                  <div className="font-mono tabular-nums font-bold text-red-700 mt-0.5">
                    {formatNumber(responseStats.missedCount)}
                    {responseStats.unrepliedMissedCount > 0 && (
                      <span className="text-[10px] font-normal text-red-600 ml-1">
                        ({formatNumber(responseStats.unrepliedMissedCount)} ទុកចោល)
                      </span>
                    )}
                  </div>
                </button>
                <div className="col-span-2 sm:col-span-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5">
                  <div className="text-[11px] text-slate-500 font-medium">ពេល Reply មធ្យម</div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5 truncate">
                    {responseStats.avgResponseMs !== null
                      ? formatDurationKhmer(responseStats.avgResponseMs)
                      : '—'}
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { key: 'all', label: `ទាំងអស់ (${formatNumber(interactionTypeCounts.total)})` },
                  { key: 'comment', label: `អ្នក Comment (${formatNumber(interactionTypeCounts.comment)})` },
                  { key: 'chat', label: `អ្នក Chat (${formatNumber(interactionTypeCounts.chat)})` },
                  { key: 'replied', label: `មានអ្នកឆ្លើយតប (${formatNumber(interactionTypeCounts.replied)})` },
                  { key: 'fast', label: `Reply លឿន (${formatNumber(interactionTypeCounts.fast)})` },
                  { key: 'slow', label: `Reply យឺត (${formatNumber(interactionTypeCounts.slow)})` },
                  { key: 'missed', label: `មិន Reply (${formatNumber(interactionTypeCounts.missed)})` },
                ] as const
              ).map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setInteractionTypeFilter(t.key)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    interactionTypeFilter === t.key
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
                onClick={() => setInteractionViewMode('timeline')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  interactionViewMode === 'timeline'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                បញ្ជីលម្អិត
              </button>
              <button
                type="button"
                onClick={() => setInteractionViewMode('responders')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  interactionViewMode === 'responders'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                តាមដានអ្នកឆ្លើយតប (Reply)
              </button>
              <button
                type="button"
                onClick={() => setInteractionViewMode('people')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  interactionViewMode === 'people'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                សង្ខេបតាមឈ្មោះ
              </button>
            </div>
          </div>
        </div>

        {scopedInteractions.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <p className="text-sm font-medium text-slate-800">
              {syncing
                ? 'កំពុងទាញឈ្មោះអ្នក Comment / Chat ពី Facebook ដោយស្វ័យប្រវត្តិ...'
                : 'មិនទាន់មានទិន្នន័យឈ្មោះអ្នក Comment ឬ Chat ក្នុងចន្លោះពេលនេះទេ'}
            </p>
            <p className="text-xs text-slate-500">
              {fbConnected && hasLinkedFbPages
                ? 'ប្រព័ន្ធនឹងទាញទិន្នន័យឈ្មោះដោយស្វ័យប្រវត្តិ ឬអ្នកអាចចុច «ទាញទិន្នន័យ FB» ខាងលើ។'
                : 'សូមភ្ជាប់គណនី Facebook ក្នុងទំព័រ «គ្រប់គ្រង Page» ដើម្បីទាញឈ្មោះអ្នក Comment / Chat ដោយស្វ័យប្រវត្តិ។'}
            </p>
          </div>
        ) : interactionViewMode === 'responders' ? (
          <div className="divide-y divide-slate-200">
            {/* Table 1: Per-Responder Speed Performance */}
            <div>
              <div className="px-5 py-2.5 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800">
                  សង្ខេបល្បឿនឆ្លើយតបតាមអ្នកឆ្លើយតប (Responder)
                </span>
                <span className="text-[11px] text-slate-500">
                  សរុបអ្នកឆ្លើយតប {formatNumber(responderSummaries.length)} នាក់/Page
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
                        <th className="py-2.5 px-4">ពេលវេលាឆ្លើយតបមធ្យម</th>
                        <th className="py-2.5 px-5">ស្ថានភាព</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {responderSummaries.map((resp) => {
                        const avgMin =
                          resp.avgDurationMs !== null ? resp.avgDurationMs / 60000 : null;
                        let verdict = 'មិនមានម៉ោងវាស់';
                        let verdictClass = 'text-slate-500';
                        if (avgMin !== null) {
                          if (avgMin <= 5) {
                            verdict = 'Reply លឿន';
                            verdictClass = 'text-emerald-700 font-medium';
                          } else if (avgMin < 10) {
                            verdict = 'Reply មធ្យម';
                            verdictClass = 'text-sky-700 font-medium';
                          } else if (avgMin < 15) {
                            verdict = 'Reply យឺត';
                            verdictClass = 'text-amber-700 font-medium';
                          } else {
                            verdict = 'ហួស ≥ ១៥ នាទី (មិន Reply)';
                            verdictClass = 'text-red-700 font-medium';
                          }
                        }
                        return (
                          <tr key={resp.key} className="hover:bg-slate-50/70 transition-colors">
                            <td className="py-2.5 px-5 font-medium text-slate-900 whitespace-nowrap">
                              {resp.responderName}
                            </td>
                            <td className="py-2.5 px-4 text-xs text-slate-600 max-w-[180px] truncate">
                              {resp.pageNames.join(', ')}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs">
                              <span className="font-semibold text-slate-900">
                                {formatNumber(resp.totalReplies)}
                              </span>
                              <span className="text-[11px] text-slate-400 ml-1">
                                ({resp.chatReplies}C / {resp.commentReplies}B)
                              </span>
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
                            <td className="py-2.5 px-4 text-xs whitespace-nowrap">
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
                            <td className={`py-2.5 px-5 text-xs whitespace-nowrap ${verdictClass}`}>
                              {verdict}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Table 2: Unanswered / Left Waiting Users */}
            {unrepliedItems.length > 0 && (
              <div>
                <div className="px-5 py-2.5 bg-red-50/60 border-b border-red-100 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-red-800">
                    អ្នកប្រើប្រាស់ដែលមិនទាន់មានអ្នកឆ្លើយតប (រាប់ពេលវេលាទុកចោលរហូតដល់បច្ចុប្បន្ន)
                  </span>
                  <span className="text-[11px] text-red-700 font-mono tabular-nums">
                    {formatNumber(responseStats.unrepliedCount)} នាក់មិនទាន់ Reply (ទុកចោល ≥ ១៥ នាទី៖{' '}
                    {formatNumber(responseStats.unrepliedMissedCount)})
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/40 text-xs font-medium text-slate-500">
                        <th className="py-2 px-5">ម៉ោងអ្នកប្រើប្រាស់ផ្ញើ</th>
                        <th className="py-2 px-4">ឈ្មោះ Page</th>
                        <th className="py-2 px-4">ប្រភេទ</th>
                        <th className="py-2 px-4">អ្នកប្រើប្រាស់</th>
                        <th className="py-2 px-4">រយៈពេលទុកចោល & ការវាយតម្លៃ</th>
                        <th className="py-2 px-5">សារ</th>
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
                            <td className="py-2.5 px-4 whitespace-nowrap text-xs font-medium">
                              {item.interactionType === 'chat' ? (
                                <span className="text-blue-700">Chat</span>
                              ) : (
                                <span className="text-teal-700">Comment</span>
                              )}
                            </td>
                            <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                              {item.actorName}
                            </td>
                            <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                              <div className={`font-medium ${getTierTextClass(ev.tier)}`}>
                                {ev.statusLabel}
                              </div>
                              <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                                រង់ចាំអស់ {ev.durationLabel}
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
        ) : interactionViewMode === 'people' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-5">ឈ្មោះអ្នកប្រើប្រាស់</th>
                  <th className="py-2.5 px-4">ឈ្មោះ Page</th>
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
                {recentPersonSummaries.map((person) => {
                  const ev = evaluateResponse(person.latestItem, nowMs);
                  return (
                    <tr key={person.key} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-2.5 px-5 font-medium text-slate-900 whitespace-nowrap">
                        {person.actorName}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-700 whitespace-nowrap">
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
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-5">ថ្ងៃ និងម៉ោងផ្ញើ</th>
                  <th className="py-2.5 px-4">ឈ្មោះ Page</th>
                  <th className="py-2.5 px-4">ប្រភេទ</th>
                  <th className="py-2.5 px-4">ឈ្មោះអ្នកប្រើប្រាស់</th>
                  <th className="py-2.5 px-4">អ្នកឆ្លើយតប & ម៉ោង Reply</th>
                  <th className="py-2.5 px-4">រយៈពេល & ល្បឿនឆ្លើយតប</th>
                  <th className="py-2.5 px-4">ខ្លឹមសារ Comment / Chat</th>
                  <th className="py-2.5 px-5 text-right">សកម្មភាព</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {recentInteractions.map((item) => {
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
        )}
      </div>

      {selectedInteractionModal && (
        <PageInteractionsModal
          page={selectedInteractionModal.page}
          interactions={interactions}
          initialRange={dateRange}
          focusDate={selectedInteractionModal.focusDate}
          fbConnected={fbConnected}
          syncing={syncing}
          onSyncPage={onSyncPage}
          onAutoSyncPageRange={(page, days) => onAutoSyncRange(days, page.id)}
          onRequestDeleteInteraction={onRequestDeleteInteraction}
          onRequestDeleteAllInteractions={onRequestDeleteAllInteractions}
          onClose={() => setSelectedInteractionModal(null)}
        />
      )}
    </div>
  );
}
