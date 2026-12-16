import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Database,
  FilePlus2,
  FolderPlus,
  Link2,
  MessageCircle,
  MessageSquare,
  RefreshCw,
} from 'lucide-react';
import { DailyTrendChart, type DailyChartPoint } from './DailyTrendChart';
import {
  enumerateDatesBetween,
  formatDisplayDate,
  formatNumber,
  getDateRangeBounds,
  getTodayDateString,
  type DateRangeKey,
} from '../lib/dateUtils';
import type { DailyReport, FacebookPage } from '../types/report';

interface OverviewViewProps {
  pages: FacebookPage[];
  reports: DailyReport[];
  loading: boolean;
  seeding: boolean;
  fbConnected: boolean;
  syncing: boolean;
  onSyncNow: (days: number) => Promise<void>;
  onSeedSample: () => Promise<void>;
  onOpenNewPage: () => void;
  onNavigatePages: () => void;
  onOpenLogReport: (pageId?: string, date?: string) => void;
  onNavigateReports: () => void;
}

const RANGE_OPTIONS: { key: DateRangeKey; label: string }[] = [
  { key: '7d', label: '៧ ថ្ងៃ' },
  { key: '14d', label: '១៤ ថ្ងៃ' },
  { key: '30d', label: '៣០ ថ្ងៃ' },
  { key: 'month', label: 'ខែនេះ' },
];

export function OverviewView({
  pages,
  reports,
  loading,
  seeding,
  fbConnected,
  syncing,
  onSyncNow,
  onSeedSample,
  onOpenNewPage,
  onNavigatePages,
  onOpenLogReport,
  onNavigateReports,
}: OverviewViewProps) {
  const [selectedPageId, setSelectedPageId] = useState<string>('all');
  const [dateRange, setDateRange] = useState<DateRangeKey>('7d');

  const today = getTodayDateString();
  const { start, end } = useMemo(() => getDateRangeBounds(dateRange), [dateRange]);
  const hasLinkedFbPages = useMemo(() => pages.some((p) => Boolean(p.fbPageId)), [pages]);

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

      return {
        page,
        totalChats,
        totalComments,
        loggedDays,
        avgChats,
        avgComments,
        todayReport,
      };
    });
  }, [pages, filteredReports, reports, today]);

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

        <div className="flex items-center gap-3">
          {fbConnected && hasLinkedFbPages ? (
            <button
              type="button"
              onClick={() => void onSyncNow(2)}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'កំពុងទាញទិន្នន័យ...' : 'ទាញទិន្នន័យ FB ឥឡូវនេះ'}</span>
            </button>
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
            {formatDisplayDate(start)} – {formatDisplayDate(end)}
          </span>
        </div>
      </div>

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
              {pageSummaries.map(({ page, totalChats, totalComments, avgChats, todayReport }) => {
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
                        <span className="text-xs text-slate-400"> / {formatNumber(page.dailyChatTarget)}</span>
                      )}
                    </td>
                    <td className="py-3 px-5 text-right">
                      <button
                        type="button"
                        onClick={() => onOpenLogReport(page.id, today)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        <FilePlus2 className="w-3.5 h-3.5" />
                        {todayReport ? 'កែប្រែថ្ងៃនេះ' : 'កត់ត្រាថ្ងៃនេះ'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
