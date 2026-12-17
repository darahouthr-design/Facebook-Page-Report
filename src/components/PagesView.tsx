import {
  CheckCircle2,
  FilePlus2,
  FolderPlus,
  Link2,
  PauseCircle,
  Pencil,
  Trash2,
  Users,
} from 'lucide-react';
import { FacebookConnectPanel } from './FacebookConnectPanel';
import { formatNumber, getTodayDateString } from '../lib/dateUtils';
import type { FacebookAuthStatus, ManagedFacebookPage } from '../lib/facebookApi';
import type { DailyReport, FacebookPage } from '../types/report';

interface PagesViewProps {
  pages: FacebookPage[];
  reports: DailyReport[];
  loading: boolean;
  fbStatus: FacebookAuthStatus | null;
  fbStatusError: string | null;
  managedFacebookPages: ManagedFacebookPage[];
  syncing: boolean;
  syncMessage: string | null;
  onRefreshFbStatus: () => Promise<void>;
  onDisconnectFb: () => Promise<void>;
  onImportFbPage: (fbPage: ManagedFacebookPage) => Promise<void>;
  onImportAllFbPages: () => Promise<void>;
  onSyncNow: (days: number) => Promise<void>;
  onToggleAutoSync: (page: FacebookPage) => Promise<void>;
  onOpenNewPage: () => void;
  onEditPage: (page: FacebookPage) => void;
  onToggleActive: (page: FacebookPage) => Promise<void>;
  onRequestDeletePage: (page: FacebookPage) => void;
  onOpenLogReport: (pageId: string, date: string) => void;
  onInspectPageInteractions: (page: FacebookPage) => void;
}

export function PagesView({
  pages,
  reports,
  loading,
  fbStatus,
  fbStatusError,
  managedFacebookPages,
  syncing,
  syncMessage,
  onRefreshFbStatus,
  onDisconnectFb,
  onImportFbPage,
  onImportAllFbPages,
  onSyncNow,
  onToggleAutoSync,
  onOpenNewPage,
  onEditPage,
  onToggleActive,
  onRequestDeletePage,
  onOpenLogReport,
  onInspectPageInteractions,
}: PagesViewProps) {
  const today = getTodayDateString();

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-14 bg-slate-100 rounded animate-pulse" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <FacebookConnectPanel
        status={fbStatus}
        statusError={fbStatusError}
        managedPages={managedFacebookPages}
        trackedPages={pages}
        syncing={syncing}
        syncMessage={syncMessage}
        onRefreshStatus={onRefreshFbStatus}
        onDisconnect={onDisconnectFb}
        onImportFacebookPage={onImportFbPage}
        onImportAllFacebookPages={onImportAllFbPages}
        onSyncNow={onSyncNow}
        onToggleAutoSync={onToggleAutoSync}
      />

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            បញ្ជី Page Facebook ({pages.length})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            គ្រប់គ្រងឈ្មោះ Page គោលដៅប្រចាំថ្ងៃ និងការភ្ជាប់ទាញទិន្នន័យស្វ័យប្រវត្តិ
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenNewPage}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <FolderPlus className="w-4 h-4" />
          បន្ថែម Page ថ្មី
        </button>
      </div>

      {pages.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <p className="text-sm font-medium text-slate-800">មិនទាន់មាន Page Facebook នៅឡើយទេ</p>
          <p className="text-xs text-slate-500 mt-1">
            សូមភ្ជាប់គណនី Facebook ខាងលើ ឬចុច «បន្ថែម Page ថ្មី» ដើម្បីចាប់ផ្ដើមតាមដាន។
          </p>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-5">ឈ្មោះ Page</th>
                  <th className="py-2.5 px-4">ប្រភេទ · ការភ្ជាប់</th>
                  <th className="py-2.5 px-4 text-right">គោលដៅ Chat/ថ្ងៃ</th>
                  <th className="py-2.5 px-4 text-right">គោលដៅ Comment/ថ្ងៃ</th>
                  <th className="py-2.5 px-4 text-right">ចំនួនថ្ងៃកត់ត្រា</th>
                  <th className="py-2.5 px-4">ស្ថានភាព</th>
                  <th className="py-2.5 px-5 text-right">សកម្មភាព</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {pages.map((page) => {
                  const pageReports = reports.filter((r) => r.pageId === page.id);
                  return (
                    <tr key={page.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-5 font-medium text-slate-900">
                        {page.name}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>{page.category}</span>
                          {page.fbPageId && (
                            <>
                              <span aria-hidden="true" className="text-slate-300">·</span>
                              <span className="inline-flex items-center gap-1 text-blue-700 font-medium">
                                <Link2 className="w-3 h-3" />
                                {page.autoSyncEnabled ? 'Auto-Sync' : 'បានភ្ជាប់ FB'}
                              </span>
                            </>
                          )}
                        </div>
                        {page.lastSyncedAt && (
                          <div className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5">
                            Sync ចុងក្រោយ: {page.lastSyncedAt.slice(0, 16).replace('T', ' ')}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-blue-700 font-medium">
                        {formatNumber(page.dailyChatTarget)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-teal-700 font-medium">
                        {formatNumber(page.dailyCommentTarget)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        {formatNumber(pageReports.length)}
                      </td>
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => void onToggleActive(page)}
                          className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                            page.isActive
                              ? 'text-emerald-700 hover:text-emerald-800'
                              : 'text-amber-700 hover:text-amber-800'
                          }`}
                          title="ចុចដើម្បីប្ដូរស្ថានភាព"
                        >
                          {page.isActive ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>សកម្ម</span>
                            </>
                          ) : (
                            <>
                              <PauseCircle className="w-3.5 h-3.5" />
                              <span>ផ្អាក</span>
                            </>
                          )}
                        </button>
                      </td>
                      <td className="py-3 px-5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onInspectPageInteractions(page)}
                            className="p-1.5 text-slate-500 hover:text-teal-700 hover:bg-teal-50 rounded-md transition-colors"
                            aria-label={`មើលឈ្មោះអ្នក Comment / Chat របស់ ${page.name}`}
                            title="មើលឈ្មោះអ្នក Comment / Chat"
                          >
                            <Users className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenLogReport(page.id, today)}
                            className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded-md transition-colors"
                            aria-label={`កត់ត្រាថ្ងៃនេះសម្រាប់ ${page.name}`}
                            title="កត់ត្រាថ្ងៃនេះ"
                          >
                            <FilePlus2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditPage(page)}
                            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                            aria-label={`កែសម្រួល ${page.name}`}
                            title="កែសម្រួល"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onRequestDeletePage(page)}
                            className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors"
                            aria-label={`លុប ${page.name}`}
                            title="លុប Page"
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
