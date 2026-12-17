export interface FacebookAuthStatus {
  configured: boolean;
  connected: boolean;
  callbackUrl: string;
  autoSyncCount: number;
}

export interface ManagedFacebookPage {
  id: string;
  name: string;
  category: string;
  link: string;
}

export interface SyncedPageMetric {
  fbPageId: string;
  date: string;
  chatCount: number;
  commentCount: number;
  chatSynced?: boolean;
  commentSynced?: boolean;
  chatError?: string;
}

export interface SyncedPageInteraction {
  fbPageId: string;
  interactionType: 'comment' | 'chat';
  externalId: string;
  actorId: string;
  actorName: string;
  message: string;
  date: string;
  occurredAt: string;
  permalinkUrl: string;
  responderId?: string;
  responderName?: string;
  replyMessage?: string;
  repliedAt?: string;
  replyToName?: string;
}

export interface SyncResponse {
  results: SyncedPageMetric[];
  interactions: SyncedPageInteraction[];
  errors: Array<{ fbPageId: string; message: string }>;
  syncedAt: string;
}

export function isTrustedOAuthOrigin(origin: string): boolean {
  return origin === window.location.origin;
}

async function safeReadJson<T>(resp: Response, fallbackError: string): Promise<T> {
  const contentType = resp.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error(fallbackError);
  }
  try {
    return (await resp.json()) as T;
  } catch {
    throw new Error(fallbackError);
  }
}

export async function getFacebookAuthStatus(): Promise<FacebookAuthStatus> {
  const resp = await fetch('/api/auth/status', { credentials: 'include' });
  const body = await safeReadJson<FacebookAuthStatus>(
    resp,
    'មិនអាចភ្ជាប់ទៅកាន់ Backend API (/api/auth/status) បានទេ។ សូមប្រាកដថាអ្នកបាន Deploy ជាមួយ Serverless API (/api/index) ឬបើកកម្មវិធីលើ AI Studio URL។',
  );
  if (!resp.ok) {
    throw new Error('មិនអាចពិនិត្យស្ថានភាពភ្ជាប់ Facebook បានទេ។');
  }
  return body;
}

export async function getFacebookAuthUrl(options?: {
  includeBusiness?: boolean;
}): Promise<string> {
  const qs = options?.includeBusiness ? '?includeBusiness=1' : '';
  const resp = await fetch(`/api/auth/url${qs}`, { credentials: 'include' });
  const body = await safeReadJson<{ url?: string; error?: string }>(
    resp,
    'Backend API (/api/auth/url) មិនឆ្លើយតបជាទម្រង់ JSON ទេ។',
  );
  if (!resp.ok || !body.url) {
    throw new Error(body.error || 'មិនអាចបង្កើតតំណភ្ជាប់ Facebook OAuth បានទេ។');
  }
  return body.url;
}

export async function disconnectFacebook(): Promise<void> {
  const resp = await fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'include',
  });
  if (!resp.ok) {
    throw new Error('មិនអាចផ្ដាច់គណនី Facebook បានទេ។');
  }
}

export async function fetchManagedFacebookPages(): Promise<ManagedFacebookPage[]> {
  const resp = await fetch('/api/facebook/pages', { credentials: 'include' });
  const body = await safeReadJson<{ pages?: ManagedFacebookPage[]; error?: string }>(
    resp,
    'ម៉ាស៊ីនមេកំពុងរៀបចំ ឬឆ្លើយតបយឺតបន្តិច (/api/facebook/pages)។ សូមព្យាយាមម្ដងទៀត។',
  );
  if (!resp.ok) {
    throw new Error(body.error || 'មិនអាចទាញបញ្ជី Page Facebook បានទេ។');
  }
  return body.pages ?? [];
}

export async function syncFacebookPages(
  fbPageIds: string[],
  dates: string[],
  registerAutoSync = true,
): Promise<SyncResponse> {
  const resp = await fetch('/api/facebook/sync', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fbPageIds,
      dates,
      tzOffsetMinutes: new Date().getTimezoneOffset(),
      registerAutoSync,
    }),
  });
  const body = await safeReadJson<SyncResponse & { error?: string }>(
    resp,
    'ម៉ាស៊ីនមេកំពុងរៀបចំ ឬឆ្លើយតបយឺតបន្តិច (/api/facebook/sync)។ សូមព្យាយាមម្ដងទៀត។',
  );
  if (!resp.ok) {
    throw new Error(body.error || 'មិនអាចទាញទិន្នន័យពី Facebook Page បានទេ។');
  }
  return body;
}
