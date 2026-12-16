import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { MessageCircle, MessageSquare, X } from 'lucide-react';
import { getTodayDateString } from '../lib/dateUtils';
import { buildReportId } from '../lib/reportService';
import {
  SCHEMA_LIMITS,
  type DailyReport,
  type DailyReportInput,
  type FacebookPage,
} from '../types/report';

interface ReportFormModalProps {
  isOpen: boolean;
  pages: FacebookPage[];
  existingReports: DailyReport[];
  initialPageId?: string;
  initialDate?: string;
  onClose: () => void;
  onSubmit: (page: FacebookPage, input: DailyReportInput) => Promise<void>;
}

export function ReportFormModal({
  isOpen,
  pages,
  existingReports,
  initialPageId,
  initialDate,
  onClose,
  onSubmit,
}: ReportFormModalProps) {
  const activePages = useMemo(
    () => pages.filter((p) => p.isActive || p.id === initialPageId),
    [pages, initialPageId],
  );

  const [pageId, setPageId] = useState('');
  const [date, setDate] = useState(getTodayDateString());
  const [chatCount, setChatCount] = useState('0');
  const [commentCount, setCommentCount] = useState('0');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const existingMatch = useMemo(() => {
    if (!pageId || !date) return undefined;
    const expectedId = buildReportId(pageId, date);
    return existingReports.find((r) => r.id === expectedId);
  }, [existingReports, pageId, date]);

  useEffect(() => {
    if (!isOpen) return;
    const defaultPage = initialPageId || activePages[0]?.id || '';
    const defaultDate = initialDate || getTodayDateString();
    setPageId(defaultPage);
    setDate(defaultDate);
    setError(null);
  }, [isOpen, initialPageId, initialDate, activePages]);

  useEffect(() => {
    if (!isOpen) return;
    if (existingMatch) {
      setChatCount(String(existingMatch.chatCount));
      setCommentCount(String(existingMatch.commentCount));
      setNote(existingMatch.note || '');
    } else {
      setChatCount('0');
      setCommentCount('0');
      setNote('');
    }
  }, [isOpen, existingMatch]);

  if (!isOpen) return null;

  const selectedPage = pages.find((p) => p.id === pageId);

  const incrementField = (setter: React.Dispatch<React.SetStateAction<string>>, delta: number) => {
    setter((prev) => {
      const current = parseInt(prev, 10);
      const next = (Number.isNaN(current) ? 0 : current) + delta;
      return String(Math.max(0, Math.min(SCHEMA_LIMITS.COUNT_MAX, next)));
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedPage) {
      setError('សូមជ្រើសរើស Page Facebook ជាមុនសិន។');
      return;
    }
    if (!SCHEMA_LIMITS.DATE_PATTERN.test(date)) {
      setError('សូមជ្រើសរើសកាលបរិច្ឆេទត្រឹមត្រូវ។');
      return;
    }

    const parsedChat = parseInt(chatCount, 10);
    const parsedComment = parseInt(commentCount, 10);
    if (Number.isNaN(parsedChat) || parsedChat < 0 || Number.isNaN(parsedComment) || parsedComment < 0) {
      setError('ចំនួន Chat និង Comment ត្រូវតែជាលេខវិជ្ជមាន ឬ ០។');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onSubmit(selectedPage, {
        pageId: selectedPage.id,
        date,
        chatCount: parsedChat,
        commentCount: parsedComment,
        note,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'មិនអាចរក្សាទុករបាយការណ៍បានទេ។');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 id="report-modal-title" className="text-base font-semibold text-slate-900">
            {existingMatch ? 'កែសម្រួលរបាយការណ៍ប្រចាំថ្ងៃ' : 'កត់ត្រារបាយការណ៍ប្រចាំថ្ងៃ'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg transition-colors"
            aria-label="បិទ"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="report-page" className="block text-xs font-medium text-slate-700 mb-1.5">
                Page Facebook
              </label>
              <select
                id="report-page"
                value={pageId}
                onChange={(e) => setPageId(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
              >
                {activePages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="report-date" className="block text-xs font-medium text-slate-700 mb-1.5">
                កាលបរិច្ឆេទ
              </label>
              <input
                id="report-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
              />
            </div>
          </div>

          {existingMatch && (
            <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              Page នេះមានរបាយការណ៍សម្រាប់ថ្ងៃ {date} រួចហើយ — ការរក្សាទុកនឹងកែប្រែទិន្នន័យនេះ។
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-4 border border-slate-200 rounded-lg bg-slate-50/50">
              <div className="flex items-center justify-between mb-2">
                <label
                  htmlFor="report-chat"
                  className="flex items-center gap-1.5 text-xs font-medium text-slate-700"
                >
                  <MessageCircle className="w-3.5 h-3.5 text-blue-600" />
                  <span>ចំនួនអ្នកចូល Chat</span>
                </label>
                {selectedPage && selectedPage.dailyChatTarget > 0 && (
                  <span className="text-[11px] font-mono tabular-nums text-slate-500">
                    គោលដៅ {selectedPage.dailyChatTarget}
                  </span>
                )}
              </div>
              <input
                id="report-chat"
                type="number"
                min={0}
                max={SCHEMA_LIMITS.COUNT_MAX}
                value={chatCount}
                onChange={(e) => setChatCount(e.target.value)}
                required
                className="w-full px-3 py-2 text-lg font-mono tabular-nums font-semibold bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
              />
              <div className="flex items-center gap-1.5 mt-2">
                {[1, 5, 10].map((step) => (
                  <button
                    key={step}
                    type="button"
                    onClick={() => incrementField(setChatCount, step)}
                    className="flex-1 py-1 text-xs font-mono tabular-nums font-medium text-slate-600 bg-white border border-slate-200 rounded hover:bg-slate-100 transition-colors"
                  >
                    +{step}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-4 border border-slate-200 rounded-lg bg-slate-50/50">
              <div className="flex items-center justify-between mb-2">
                <label
                  htmlFor="report-comment"
                  className="flex items-center gap-1.5 text-xs font-medium text-slate-700"
                >
                  <MessageSquare className="w-3.5 h-3.5 text-teal-600" />
                  <span>ចំនួន Comment</span>
                </label>
                {selectedPage && selectedPage.dailyCommentTarget > 0 && (
                  <span className="text-[11px] font-mono tabular-nums text-slate-500">
                    គោលដៅ {selectedPage.dailyCommentTarget}
                  </span>
                )}
              </div>
              <input
                id="report-comment"
                type="number"
                min={0}
                max={SCHEMA_LIMITS.COUNT_MAX}
                value={commentCount}
                onChange={(e) => setCommentCount(e.target.value)}
                required
                className="w-full px-3 py-2 text-lg font-mono tabular-nums font-semibold bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
              />
              <div className="flex items-center gap-1.5 mt-2">
                {[1, 5, 10].map((step) => (
                  <button
                    key={step}
                    type="button"
                    onClick={() => incrementField(setCommentCount, step)}
                    className="flex-1 py-1 text-xs font-mono tabular-nums font-medium text-slate-600 bg-white border border-slate-200 rounded hover:bg-slate-100 transition-colors"
                  >
                    +{step}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="report-note" className="text-xs font-medium text-slate-700">
                កំណត់ចំណាំប្រចាំថ្ងៃ (ស្រេចចិត្ត)
              </label>
              <span className="text-[11px] font-mono tabular-nums text-slate-400">
                {note.length}/{SCHEMA_LIMITS.NOTE_MAX}
              </span>
            </div>
            <textarea
              id="report-note"
              rows={2}
              maxLength={SCHEMA_LIMITS.NOTE_MAX}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="ឧ. ថ្ងៃនេះមាន Boost Post ថ្មី ឬ Live លក់ពេលល្ងាច..."
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 resize-none"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              បោះបង់
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              {saving ? 'កំពុងរក្សាទុក...' : existingMatch ? 'ធ្វើបច្ចុប្បន្នភាព' : 'រក្សាទុករបាយការណ៍'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
