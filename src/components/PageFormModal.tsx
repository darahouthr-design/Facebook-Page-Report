import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { ManagedFacebookPage } from '../lib/facebookApi';
import {
  SCHEMA_LIMITS,
  type FacebookPage,
  type FacebookPageInput,
} from '../types/report';

const CATEGORY_PRESETS = [
  'លក់សម្លៀកបំពាក់',
  'គ្រឿងសំអាង និងសម្រស់',
  'គ្រឿងអេឡិចត្រូនិច',
  'ភោជនីយដ្ឋាន និងអាហារ',
  'អចលនទ្រព្យ',
  'សេវាកម្មទូទៅ',
];

interface PageFormModalProps {
  isOpen: boolean;
  editingPage: FacebookPage | null;
  managedFacebookPages: ManagedFacebookPage[];
  onClose: () => void;
  onSubmit: (input: FacebookPageInput) => Promise<void>;
}

export function PageFormModal({
  isOpen,
  editingPage,
  managedFacebookPages,
  onClose,
  onSubmit,
}: PageFormModalProps) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState(CATEGORY_PRESETS[0]);
  const [pageHandle, setPageHandle] = useState('');
  const [fbPageId, setFbPageId] = useState('');
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(false);
  const [dailyChatTarget, setDailyChatTarget] = useState('30');
  const [dailyCommentTarget, setDailyCommentTarget] = useState('20');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (editingPage) {
      setName(editingPage.name);
      setCategory(editingPage.category);
      setPageHandle(editingPage.pageHandle || '');
      setFbPageId(editingPage.fbPageId || '');
      setAutoSyncEnabled(Boolean(editingPage.autoSyncEnabled));
      setDailyChatTarget(String(editingPage.dailyChatTarget));
      setDailyCommentTarget(String(editingPage.dailyCommentTarget));
      setIsActive(editingPage.isActive);
    } else {
      setName('');
      setCategory(CATEGORY_PRESETS[0]);
      setPageHandle('');
      setFbPageId('');
      setAutoSyncEnabled(false);
      setDailyChatTarget('30');
      setDailyCommentTarget('20');
      setIsActive(true);
    }
    setError(null);
  }, [isOpen, editingPage]);

  if (!isOpen) return null;

  const handleSelectFbPage = (selectedId: string) => {
    setFbPageId(selectedId);
    if (selectedId) {
      setAutoSyncEnabled(true);
      const match = managedFacebookPages.find((p) => p.id === selectedId);
      if (match && !name.trim()) {
        setName(match.name);
        setCategory(match.category);
        setPageHandle(match.link);
      }
    } else {
      setAutoSyncEnabled(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('សូមបញ្ចូលឈ្មោះ Page Facebook។');
      return;
    }
    if (!category.trim()) {
      setError('សូមបញ្ចូលប្រភេទអាជីវកម្ម។');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onSubmit({
        name,
        category,
        pageHandle,
        fbPageId,
        autoSyncEnabled: Boolean(fbPageId && autoSyncEnabled),
        dailyChatTarget: parseInt(dailyChatTarget, 10) || 0,
        dailyCommentTarget: parseInt(dailyCommentTarget, 10) || 0,
        isActive,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'មិនអាចរក្សាទុក Page បានទេ។');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="page-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 id="page-modal-title" className="text-base font-semibold text-slate-900">
            {editingPage ? 'កែសម្រួលព័ត៌មាន Page' : 'បន្ថែម Page Facebook ថ្មី'}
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

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
              {error}
            </div>
          )}

          {managedFacebookPages.length > 0 && (
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
              <label htmlFor="fb-page-link" className="block text-xs font-medium text-slate-700">
                ភ្ជាប់ជាមួយ Facebook Page ផ្ទាល់ (ទាញទិន្នន័យស្វ័យប្រវត្តិ)
              </label>
              <select
                id="fb-page-link"
                value={fbPageId}
                onChange={(e) => handleSelectFbPage(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
              >
                <option value="">មិនភ្ជាប់ (កត់ត្រាដោយដៃ)</option>
                {managedFacebookPages.map((fb) => (
                  <option key={fb.id} value={fb.id}>
                    {fb.name} ({fb.id})
                  </option>
                ))}
              </select>
              {fbPageId && (
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoSyncEnabled}
                    onChange={(e) => setAutoSyncEnabled(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span className="text-xs text-slate-700">
                    បើកការទាញទិន្នន័យ Chat និង Comment រៀងរាល់ថ្ងៃដោយស្វ័យប្រវត្តិ
                  </span>
                </label>
              )}
            </div>
          )}

          <div>
            <label htmlFor="page-name" className="block text-xs font-medium text-slate-700 mb-1.5">
              ឈ្មោះ Page Facebook
            </label>
            <input
              id="page-name"
              type="text"
              maxLength={SCHEMA_LIMITS.PAGE_NAME_MAX}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="ឧ. Angkor Urban Fashion"
              required
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="page-category" className="block text-xs font-medium text-slate-700 mb-1.5">
                ប្រភេទអាជីវកម្ម
              </label>
              <input
                id="page-category"
                type="text"
                list="page-category-presets"
                maxLength={SCHEMA_LIMITS.CATEGORY_MAX}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
              />
              <datalist id="page-category-presets">
                {CATEGORY_PRESETS.map((preset) => (
                  <option key={preset} value={preset} />
                ))}
              </datalist>
            </div>

            <div>
              <label htmlFor="page-handle" className="block text-xs font-medium text-slate-700 mb-1.5">
                Link ឬ @Username (ស្រេចចិត្ត)
              </label>
              <input
                id="page-handle"
                type="text"
                maxLength={SCHEMA_LIMITS.HANDLE_MAX}
                value={pageHandle}
                onChange={(e) => setPageHandle(e.target.value)}
                placeholder="fb.com/yourpage"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="page-chat-target" className="block text-xs font-medium text-slate-700 mb-1.5">
                គោលដៅ Chat / ថ្ងៃ
              </label>
              <input
                id="page-chat-target"
                type="number"
                min={0}
                max={SCHEMA_LIMITS.TARGET_MAX}
                value={dailyChatTarget}
                onChange={(e) => setDailyChatTarget(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
              />
            </div>

            <div>
              <label htmlFor="page-comment-target" className="block text-xs font-medium text-slate-700 mb-1.5">
                គោលដៅ Comment / ថ្ងៃ
              </label>
              <input
                id="page-comment-target"
                type="number"
                min={0}
                max={SCHEMA_LIMITS.TARGET_MAX}
                value={dailyCommentTarget}
                onChange={(e) => setDailyCommentTarget(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
              />
            </div>
          </div>

          <label className="flex items-center gap-2.5 pt-1 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <span className="text-sm text-slate-700">Page កំពុងដំណើរការតាមដានប្រចាំថ្ងៃ</span>
          </label>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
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
              {saving ? 'កំពុងរក្សាទុក...' : editingPage ? 'រក្សាទុកការកែប្រែ' : 'បង្កើត Page'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
