import { Check, MessageCircle, MessageSquare } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

export function LoginScreen() {
  const { signInWithGoogle, signingIn, authError } = useAuth();

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl w-full mx-auto bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-2">
        {/* Left: Product value & features */}
        <div className="p-8 sm:p-10 bg-slate-900 text-white flex flex-col justify-between">
          <div>
            <div className="inline-flex items-center gap-3">
              <img
                src="/assets/aistudio/Facebook_Page_Analytics_Report1_feec98c9.png"
                alt="Facebook Page Report Logo"
                referrerPolicy="no-referrer"
                className="w-12 h-12 rounded-xl object-cover shrink-0"
              />
              <span className="text-lg font-bold tracking-tight whitespace-nowrap">
                PagePulse
              </span>
            </div>

            <h1 className="mt-8 text-2xl sm:text-3xl font-bold leading-snug tracking-tight" style={{ textWrap: 'balance' }}>
              គ្រប់គ្រងរបាយការណ៍ Page Facebook ប្រចាំថ្ងៃ
            </h1>
            <p className="mt-3 text-sm text-slate-300 leading-relaxed">
              ប្រមូលផ្ដុំ និងតាមដានលទ្ធផលប្រចាំថ្ងៃរបស់គ្រប់ Page អាជីវកម្មអ្នកឱ្យមានរបៀបរៀបរយ និងត្រឹមត្រូវ។
            </p>
          </div>

          <ul className="mt-8 space-y-3 text-sm text-slate-200 border-t border-slate-800 pt-6">
            <li className="flex items-start gap-2.5">
              <MessageCircle className="w-4 h-4 text-blue-400 mt-0.5 shrink-0" />
              <span>កត់ត្រាចំនួនអ្នកចូល Chat ប្រចាំថ្ងៃតាម Page នីមួយៗ</span>
            </li>
            <li className="flex items-start gap-2.5">
              <MessageSquare className="w-4 h-4 text-teal-400 mt-0.5 shrink-0" />
              <span>តាមដានចំនួន Comment និងប្រៀបធៀបជាមួយគោលដៅប្រចាំថ្ងៃ</span>
            </li>
            <li className="flex items-start gap-2.5">
              <Check className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
              <span>មើលក្រាហ្វិកនិន្នាការប្រចាំខែ និងទាញយករបាយការណ៍ជាឯកសារ CSV</span>
            </li>
          </ul>
        </div>

        {/* Right: Sign in action */}
        <div className="p-8 sm:p-10 flex flex-col justify-center">
          <h2 className="text-lg font-semibold text-slate-900">
            ចូលប្រើប្រាស់ប្រព័ន្ធ
          </h2>
          <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
            សូមភ្ជាប់ជាមួយគណនី Google របស់អ្នក ដើម្បីរក្សាទុកទិន្នន័យ Page និងរបាយការណ៍ប្រចាំថ្ងៃដោយសុវត្ថិភាព។
          </p>

          {authError && (
            <div className="mt-4 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
              {authError}
            </div>
          )}

          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            disabled={signingIn}
            className="mt-6 w-full inline-flex items-center justify-center gap-3 px-4 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
              />
            </svg>
            {signingIn ? 'កំពុងភ្ជាប់គណនី...' : 'ចូលប្រើដោយគណនី Google'}
          </button>

          <p className="mt-6 text-xs text-slate-400 leading-relaxed">
            ទិន្នន័យរបស់អ្នកត្រូវបានការពារជាឯកជនសម្រាប់តែគណនីរបស់អ្នកប៉ុណ្ណោះ។
          </p>
        </div>
      </div>
    </div>
  );
}
