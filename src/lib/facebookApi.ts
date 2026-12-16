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
}

export interface SyncResponse {
  results: SyncedPageMetric[];
  errors: Array<{ fbPageId: string; message: string }>;
  syncedAt: string;
}

export function isTrustedOAuthOrigin(origin: string): boolean {
  return origin === window.location.origin;
}

export async function getFacebookAuthStatus(): Promise<FacebookAuthStatus> {
  const resp = await fetch('/api/auth/status', { credentials: 'include' });
  if (!resp.ok) {
    throw new Error('មិនអាចពិនិត្យស្ថានភាពការភ្ជាប់ Facebook បានទេ។');
  }
  return (await resp.json()) as FacebookAuthStatus;
}

export async function getFacebookAuthUrl(): Promise<string> {
  const resp = await fetch('/api/auth/url', { credentials: 'include' });
  const body = (await resp.json()) as { url?: string; error?: string };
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
  const body = (await resp.json()) as { pages?: ManagedFacebookPage[]; error?: string };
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
  const body = (await resp.json()) as SyncResponse & { error?: string };
  if (!resp.ok) {
    throw new Error(body.error || 'មិនអាចទាញទិន្នន័យពី Facebook Page បានទេ។');
  }
  return body;
}
