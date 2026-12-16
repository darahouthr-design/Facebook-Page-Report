import type { ManagedFacebookPageSecret } from './oauthHelpers.ts';

const GRAPH_BASE = 'https://graph.facebook.com/v21.0';
const NUMERIC_ID_REGEX = /^[0-9]+$/;

interface GraphErrorPayload {
  error?: {
    message?: string;
    code?: number;
  };
}

interface GraphAccountsResponse extends GraphErrorPayload {
  data?: Array<{
    id?: string;
    name?: string;
    category?: string;
    link?: string;
    access_token?: string;
  }>;
}

interface GraphConversationsResponse extends GraphErrorPayload {
  data?: Array<{
    id?: string;
    updated_time?: string;
  }>;
  paging?: {
    next?: string;
  };
}

interface GraphFeedResponse extends GraphErrorPayload {
  data?: Array<{
    id?: string;
    created_time?: string;
    comments?: {
      data?: Array<{
        id?: string;
        created_time?: string;
      }>;
      paging?: {
        next?: string;
      };
    };
  }>;
  paging?: {
    next?: string;
  };
}

function toLocalDateKey(isoTimestamp: string, tzOffsetMinutes: number): string | null {
  const ms = Date.parse(isoTimestamp);
  if (Number.isNaN(ms)) return null;
  // getTimezoneOffset() returns UTC - Local in minutes (e.g., -420 for UTC+7)
  const localMs = ms - tzOffsetMinutes * 60 * 1000;
  const d = new Date(localMs);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getLocalDateString(tzOffsetMinutes: number, daysAgo = 0): string {
  const localMs = Date.now() - tzOffsetMinutes * 60 * 1000 - daysAgo * 86400000;
  const d = new Date(localMs);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export async function exchangeForLongLivedToken(
  shortToken: string,
  appId: string,
  appSecret: string,
): Promise<string> {
  const params = new URLSearchParams({
    grant_type: 'fb_exchange_token',
    client_id: appId,
    client_secret: appSecret,
    fb_exchange_token: shortToken,
  });
  const resp = await fetch(`${GRAPH_BASE}/oauth/access_token?${params.toString()}`);
  if (!resp.ok) return shortToken;
  const data = (await resp.json()) as { access_token?: string };
  return data.access_token || shortToken;
}

export async function fetchManagedPages(
  userAccessToken: string,
): Promise<ManagedFacebookPageSecret[]> {
  const params = new URLSearchParams({
    fields: 'id,name,category,link,access_token',
    limit: '100',
    access_token: userAccessToken,
  });
  const resp = await fetch(`${GRAPH_BASE}/me/accounts?${params.toString()}`);
  const data = (await resp.json()) as GraphAccountsResponse;
  if (!resp.ok || data.error) {
    throw new Error(data.error?.message || 'មិនអាចទាញបញ្ជី Page Facebook បានទេ');
  }

  const list: ManagedFacebookPageSecret[] = [];
  for (const item of data.data ?? []) {
    if (item.id && NUMERIC_ID_REGEX.test(item.id) && item.access_token) {
      list.push({
        id: item.id,
        name: item.name || 'Facebook Page',
        category: item.category || 'អាជីវកម្មទូទៅ',
        link: item.link || `https://facebook.com/${item.id}`,
        pageAccessToken: item.access_token,
      });
    }
  }
  return list;
}

function isTrustedGraphNextUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    return parsed.protocol === 'https:' && parsed.hostname === 'graph.facebook.com';
  } catch {
    return false;
  }
}

export interface DailyPageMetricResult {
  fbPageId: string;
  date: string;
  chatCount: number;
  commentCount: number;
  chatSynced: boolean;
  commentSynced: boolean;
}

export async function fetchDailyPageMetrics(
  fbPageId: string,
  pageAccessToken: string,
  targetDates: string[],
  tzOffsetMinutes: number,
): Promise<DailyPageMetricResult[]> {
  if (!NUMERIC_ID_REGEX.test(fbPageId)) {
    throw new Error('Invalid Facebook Page ID');
  }

  const sortedDates = [...targetDates].sort();
  const earliestDate = sortedDates[0];
  const dateSet = new Set(sortedDates);

  const chatCounts = new Map<string, number>();
  const commentCounts = new Map<string, number>();
  for (const d of sortedDates) {
    chatCounts.set(d, 0);
    commentCounts.set(d, 0);
  }

  let chatSynced = false;
  let commentSynced = false;
  let chatErrorMsg: string | null = null;
  let commentErrorMsg: string | null = null;

  // 1. Fetch active conversations (Chats) per day (optional if pages_messaging is unavailable)
  try {
    let convUrl: string | null = `${GRAPH_BASE}/${encodeURIComponent(fbPageId)}/conversations?${new URLSearchParams({
      fields: 'id,updated_time',
      limit: '100',
      access_token: pageAccessToken,
    }).toString()}`;

    let convPages = 0;
    while (convUrl && convPages < 5) {
      const resp = await fetch(convUrl);
      const body = (await resp.json()) as GraphConversationsResponse;
      if (!resp.ok || body.error) {
        throw new Error(body.error?.message || 'មិនអាចទាញទិន្នន័យ Chat ពី Facebook Page បានទេ');
      }

      let hitOlderThanRange = false;
      for (const conv of body.data ?? []) {
        if (!conv.updated_time) continue;
        const dateKey = toLocalDateKey(conv.updated_time, tzOffsetMinutes);
        if (!dateKey) continue;
        if (dateSet.has(dateKey)) {
          chatCounts.set(dateKey, (chatCounts.get(dateKey) ?? 0) + 1);
        } else if (earliestDate && dateKey < earliestDate) {
          hitOlderThanRange = true;
        }
      }

      if (hitOlderThanRange || !body.paging?.next || !isTrustedGraphNextUrl(body.paging.next)) {
        convUrl = null;
      } else {
        convUrl = body.paging.next;
      }
      convPages += 1;
    }
    chatSynced = true;
  } catch (err) {
    chatErrorMsg = err instanceof Error ? err.message : 'Conversations permission unavailable';
  }

  // 2. Fetch comments across recent Page posts
  try {
    let feedUrl: string | null = `${GRAPH_BASE}/${encodeURIComponent(fbPageId)}/feed?${new URLSearchParams({
      fields: 'id,created_time,comments.limit(100){id,created_time}',
      limit: '25',
      access_token: pageAccessToken,
    }).toString()}`;

    let feedPages = 0;
    while (feedUrl && feedPages < 4) {
      const resp = await fetch(feedUrl);
      const body = (await resp.json()) as GraphFeedResponse;
      if (!resp.ok || body.error) {
        throw new Error(body.error?.message || 'មិនអាចទាញទិន្នន័យ Comment ពី Facebook Page បានទេ');
      }

      for (const post of body.data ?? []) {
        const firstPageComments = post.comments?.data ?? [];
        for (const comment of firstPageComments) {
          if (!comment.created_time) continue;
          const dateKey = toLocalDateKey(comment.created_time, tzOffsetMinutes);
          if (dateKey && dateSet.has(dateKey)) {
            commentCounts.set(dateKey, (commentCounts.get(dateKey) ?? 0) + 1);
          }
        }

        let nextCommentUrl = post.comments?.paging?.next;
        let commentPages = 0;
        while (nextCommentUrl && isTrustedGraphNextUrl(nextCommentUrl) && commentPages < 3) {
          const cResp = await fetch(nextCommentUrl);
          if (!cResp.ok) break;
          const cBody = (await cResp.json()) as {
            data?: Array<{ created_time?: string }>;
            paging?: { next?: string };
          };
          for (const comment of cBody.data ?? []) {
            if (!comment.created_time) continue;
            const dateKey = toLocalDateKey(comment.created_time, tzOffsetMinutes);
            if (dateKey && dateSet.has(dateKey)) {
              commentCounts.set(dateKey, (commentCounts.get(dateKey) ?? 0) + 1);
            }
          }
          nextCommentUrl = cBody.paging?.next;
          commentPages += 1;
        }
      }

      if (!body.paging?.next || !isTrustedGraphNextUrl(body.paging.next)) {
        feedUrl = null;
      } else {
        feedUrl = body.paging.next;
      }
      feedPages += 1;
    }
    commentSynced = true;
  } catch (err) {
    commentErrorMsg = err instanceof Error ? err.message : 'Feed comments unavailable';
  }

  if (!chatSynced && !commentSynced) {
    throw new Error(
      commentErrorMsg || chatErrorMsg || 'មិនអាចទាញទិន្នន័យ Chat និង Comment ពី Facebook Page បានទេ',
    );
  }

  return sortedDates.map((date) => ({
    fbPageId,
    date,
    chatCount: chatCounts.get(date) ?? 0,
    commentCount: commentCounts.get(date) ?? 0,
    chatSynced,
    commentSynced,
  }));
}
