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
    snippet?: string;
    participants?: {
      data?: Array<{
        id?: string;
        name?: string;
      }>;
    };
    senders?: {
      data?: Array<{
        id?: string;
        name?: string;
      }>;
    };
    messages?: {
      data?: Array<{
        id?: string;
        created_time?: string;
        from?: {
          id?: string;
          name?: string;
        };
        message?: string;
      }>;
    };
  }>;
  paging?: {
    next?: string;
  };
}

interface GraphCommentNode {
  id?: string;
  created_time?: string;
  message?: string;
  permalink_url?: string;
  from?: {
    id?: string;
    name?: string;
  };
  comments?: {
    data?: GraphCommentNode[];
    paging?: {
      next?: string;
    };
  };
}

interface GraphFeedResponse extends GraphErrorPayload {
  data?: Array<{
    id?: string;
    created_time?: string;
    permalink_url?: string;
    comments?: {
      data?: GraphCommentNode[];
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

async function collectPaginatedPages(
  initialUrl: string,
  userAccessToken: string,
  seenIds: Set<string>,
  list: ManagedFacebookPageSecret[],
  throwOnError: boolean,
  maxLoops = 10,
): Promise<void> {
  let nextUrl: string | null = initialUrl;
  let pageLoops = 0;

  while (nextUrl && pageLoops < maxLoops) {
    const accountsRes: { ok: boolean; body: GraphAccountsResponse & { paging?: { next?: string } } } =
      await fetchGraphJson<GraphAccountsResponse & { paging?: { next?: string } }>(nextUrl, 8000);
    const data = accountsRes.body;
    if (!accountsRes.ok || data.error) {
      if (throwOnError) {
        throw new Error(data.error?.message || 'មិនអាចទាញបញ្ជី Page Facebook បានទេ');
      }
      return;
    }

    for (const item of data.data ?? []) {
      if (!item.id || !NUMERIC_ID_REGEX.test(item.id) || seenIds.has(item.id)) {
        continue;
      }
      let pageToken = item.access_token;
      if (!pageToken) {
        try {
          const tokenUrl = `${GRAPH_BASE}/${encodeURIComponent(item.id)}?${new URLSearchParams({
            fields: 'access_token',
            access_token: userAccessToken,
          }).toString()}`;
          const singleRes = await fetchGraphJson<{ access_token?: string }>(tokenUrl, 4000);
          if (singleRes.ok && singleRes.body.access_token) {
            pageToken = singleRes.body.access_token;
          }
        } catch {
          // Ignore single-page token lookup failure
        }
      }
      if (pageToken) {
        seenIds.add(item.id);
        list.push({
          id: item.id,
          name: item.name || 'Facebook Page',
          category: item.category || 'អាជីវកម្មទូទៅ',
          link: item.link || `https://facebook.com/${item.id}`,
          pageAccessToken: pageToken,
        });
      }
    }

    nextUrl =
      data.paging?.next && isTrustedGraphNextUrl(data.paging.next) ? data.paging.next : null;
    pageLoops += 1;
  }
}

export async function fetchManagedPages(
  userAccessToken: string,
): Promise<ManagedFacebookPageSecret[]> {
  const list: ManagedFacebookPageSecret[] = [];
  const seenIds = new Set<string>();
  const fields = 'id,name,category,link,access_token';

  const accountsUrl = `${GRAPH_BASE}/me/accounts?${new URLSearchParams({
    fields,
    limit: '100',
    access_token: userAccessToken,
  }).toString()}`;

  await collectPaginatedPages(accountsUrl, userAccessToken, seenIds, list, true, 10);

  // Best-effort supplemental endpoints for Meta Business Suite / Business Portfolio pages
  const assignedUrl = `${GRAPH_BASE}/me/assigned_pages?${new URLSearchParams({
    fields,
    limit: '100',
    access_token: userAccessToken,
  }).toString()}`;

  const businessesUrl = `${GRAPH_BASE}/me/businesses?${new URLSearchParams({
    fields: 'id',
    limit: '25',
    access_token: userAccessToken,
  }).toString()}`;

  await Promise.allSettled([
    collectPaginatedPages(assignedUrl, userAccessToken, seenIds, list, false, 5),
    (async () => {
      const bizRes = await fetchGraphJson<{ data?: Array<{ id?: string }> }>(businessesUrl, 5000);
      if (!bizRes.ok || !Array.isArray(bizRes.body.data)) return;
      const bizIds = bizRes.body.data
        .map((b) => b.id)
        .filter((id): id is string => Boolean(id && NUMERIC_ID_REGEX.test(id)))
        .slice(0, 10);
      await Promise.allSettled(
        bizIds.flatMap((bizId) => [
          collectPaginatedPages(
            `${GRAPH_BASE}/${encodeURIComponent(bizId)}/owned_pages?${new URLSearchParams({
              fields,
              limit: '100',
              access_token: userAccessToken,
            }).toString()}`,
            userAccessToken,
            seenIds,
            list,
            false,
            3,
          ),
          collectPaginatedPages(
            `${GRAPH_BASE}/${encodeURIComponent(bizId)}/client_pages?${new URLSearchParams({
              fields,
              limit: '100',
              access_token: userAccessToken,
            }).toString()}`,
            userAccessToken,
            seenIds,
            list,
            false,
            3,
          ),
        ]),
      );
    })(),
  ]);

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

async function fetchGraphJson<T>(url: string, timeoutMs = 8000): Promise<{ ok: boolean; body: T }> {
  const resp = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  const text = await resp.text();
  try {
    return { ok: resp.ok, body: JSON.parse(text) as T };
  } catch {
    throw new Error('Facebook Graph API មិនឆ្លើយតបជាទម្រង់ JSON ទេ');
  }
}

function sanitizeSafeExternalId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned || `item_${Date.now()}`;
}

function sanitizeActorId(raw: string | undefined): string {
  if (!raw) return '';
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

function sanitizePermalink(raw: string | undefined): string {
  if (!raw) return '';
  try {
    const u = new URL(raw);
    if (u.protocol === 'https:' && u.hostname.endsWith('facebook.com')) {
      return raw.slice(0, 300);
    }
  } catch {
    // Ignore invalid permalink
  }
  return '';
}

export interface DailyPageMetricResult {
  fbPageId: string;
  date: string;
  chatCount: number;
  commentCount: number;
  chatSynced: boolean;
  commentSynced: boolean;
  chatError?: string;
}

export interface SyncedInteractionItem {
  fbPageId: string;
  interactionType: 'comment' | 'chat';
  externalId: string;
  actorId: string;
  actorName: string;
  message: string;
  date: string;
  occurredAt: string;
  permalinkUrl: string;
  responderId: string;
  responderName: string;
  replyMessage: string;
  repliedAt: string;
  replyToName: string;
}

export async function fetchDailyPageMetrics(
  fbPageId: string,
  pageAccessToken: string,
  targetDates: string[],
  tzOffsetMinutes: number,
): Promise<{
  metrics: DailyPageMetricResult[];
  interactions: SyncedInteractionItem[];
}> {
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

  const interactions: SyncedInteractionItem[] = [];
  const seenExternalIds = new Set<string>();

  let chatSynced = false;
  let commentSynced = false;
  let chatErrorMsg: string | null = null;
  let commentErrorMsg: string | null = null;
  const deadlineMs = Date.now() + 18000;

  // 1. Fetch active conversations (Chats) per day (optional if pages_messaging is unavailable)
  try {
    const buildConversationsUrl = (variant: { platform?: string; fields: string }) => {
      const qs = new URLSearchParams({
        fields: variant.fields,
        limit: '50',
        access_token: pageAccessToken,
      });
      if (variant.platform) {
        qs.set('platform', variant.platform);
      }
      return `${GRAPH_BASE}/${encodeURIComponent(fbPageId)}/conversations?${qs.toString()}`;
    };

    const convVariants: Array<{ platform?: string; fields: string }> = [
      {
        platform: 'messenger',
        fields:
          'id,updated_time,participants,messages.limit(20){id,from,message,created_time},snippet',
      },
      {
        platform: 'messenger',
        fields: 'id,updated_time,participants,messages.limit(10){from,message,created_time}',
      },
      {
        platform: 'messenger',
        fields: 'id,updated_time,participants,messages.limit(5){from,message,created_time}',
      },
      {
        fields: 'id,updated_time,participants,messages.limit(5){from,message,created_time}',
      },
      {
        platform: 'messenger',
        fields: 'id,updated_time,participants',
      },
      {
        fields: 'id,updated_time,participants',
      },
    ];

    let variantIndex = 0;
    let convUrl: string | null = buildConversationsUrl(convVariants[0]);

    let convPages = 0;
    while (convUrl && convPages < 5 && Date.now() < deadlineMs) {
      const convRes: { ok: boolean; body: GraphConversationsResponse } =
        await fetchGraphJson<GraphConversationsResponse>(convUrl);
      const body: GraphConversationsResponse = convRes.body;
      if (!convRes.ok || body.error) {
        const errCode = body.error?.code;
        const errMsg = body.error?.message || 'មិនអាចទាញទិន្នន័យ Chat ពី Facebook Page បានទេ';
        const isFieldOrParamError =
          convPages === 0 &&
          (errCode === 100 || /nonexisting field|unsupported|invalid parameter/i.test(errMsg));
        if (isFieldOrParamError && variantIndex + 1 < convVariants.length) {
          variantIndex += 1;
          convUrl = buildConversationsUrl(convVariants[variantIndex]);
          continue;
        }
        throw new Error(errCode ? `(#${errCode}) ${errMsg}` : errMsg);
      }

      let hitOlderThanRange = false;
      for (const conv of body.data ?? []) {
        if (!conv.updated_time) continue;
        const dateKey = toLocalDateKey(conv.updated_time, tzOffsetMinutes);
        if (!dateKey) continue;
        if (dateSet.has(dateKey)) {
          chatCounts.set(dateKey, (chatCounts.get(dateKey) ?? 0) + 1);
          const participants = conv.participants?.data ?? [];
          const senders = conv.senders?.data ?? [];
          const rawMessages = conv.messages?.data ?? [];
          const msgSenders = rawMessages
            .map((m) => m.from)
            .filter((f): f is { id?: string; name?: string } => Boolean(f));
          const visitor =
            participants.find((p) => p.id && p.id !== fbPageId && Boolean(p.name?.trim())) ??
            senders.find((s) => s.id && s.id !== fbPageId && Boolean(s.name?.trim())) ??
            msgSenders.find((m) => m.id && m.id !== fbPageId && Boolean(m.name?.trim())) ??
            participants.find((p) => p.id && p.id !== fbPageId) ??
            senders.find((s) => s.id && s.id !== fbPageId) ??
            msgSenders.find((m) => m.id && m.id !== fbPageId) ??
            participants[0] ??
            senders[0] ??
            msgSenders[0];

          const isSameAsVisitor = (id?: string, name?: string) => {
            if (visitor?.id && id) return id === visitor.id;
            if (visitor?.name && name) return name.trim() === visitor.name.trim();
            return false;
          };

          const sortedMsgs = [...rawMessages].sort((a, b) => {
            const ta = a.created_time ? Date.parse(a.created_time) : 0;
            const tb = b.created_time ? Date.parse(b.created_time) : 0;
            return (Number.isNaN(ta) ? 0 : ta) - (Number.isNaN(tb) ? 0 : tb);
          });

          const isVisitorMsg = (m: (typeof sortedMsgs)[number]) =>
            Boolean(m.from && m.from.id !== fbPageId && isSameAsVisitor(m.from.id, m.from.name));

          const isResponderMsg = (m: (typeof sortedMsgs)[number]) =>
            Boolean(
              m.from &&
                (m.from.id === fbPageId ||
                  (!isSameAsVisitor(m.from.id, m.from.name) && Boolean(m.from.name?.trim()))),
            );

          let customerTurnTime = conv.updated_time;
          let chosenReplyMsg: (typeof sortedMsgs)[number] | undefined;
          let visitorLatestMsg: (typeof sortedMsgs)[number] | undefined;
          let hasUnrepliedTrailingCustomerMsg = false;

          if (sortedMsgs.length > 0) {
            const lastMsg = sortedMsgs[sortedMsgs.length - 1];
            if (isVisitorMsg(lastMsg)) {
              // Customer sent the latest message(s) and has NOT been replied to yet
              hasUnrepliedTrailingCustomerMsg = true;
              let startIdx = sortedMsgs.length - 1;
              while (startIdx > 0 && isVisitorMsg(sortedMsgs[startIdx - 1])) {
                startIdx -= 1;
              }
              customerTurnTime = sortedMsgs[startIdx].created_time || conv.updated_time;
              for (let i = sortedMsgs.length - 1; i >= startIdx; i -= 1) {
                if (sortedMsgs[i].message?.trim()) {
                  visitorLatestMsg = sortedMsgs[i];
                  break;
                }
              }
            } else {
              // Find the trailing responder block and the customer turn immediately before it
              let replyBlockStart = sortedMsgs.length - 1;
              while (replyBlockStart > 0 && isResponderMsg(sortedMsgs[replyBlockStart - 1])) {
                replyBlockStart -= 1;
              }
              const replyBlock = sortedMsgs.slice(replyBlockStart);
              const nonPageReplyInBlock = replyBlock.find(
                (m) =>
                  m.from &&
                  m.from.id !== fbPageId &&
                  !isSameAsVisitor(m.from.id, m.from.name) &&
                  Boolean(m.from.name?.trim()),
              );
              chosenReplyMsg =
                nonPageReplyInBlock ??
                replyBlock.find((m) => Boolean(m.from?.name?.trim())) ??
                replyBlock[0];

              if (replyBlockStart > 0) {
                let visitorEnd = replyBlockStart - 1;
                while (visitorEnd >= 0 && !isVisitorMsg(sortedMsgs[visitorEnd])) {
                  visitorEnd -= 1;
                }
                if (visitorEnd >= 0) {
                  let visitorStart = visitorEnd;
                  while (visitorStart > 0 && isVisitorMsg(sortedMsgs[visitorStart - 1])) {
                    visitorStart -= 1;
                  }
                  customerTurnTime =
                    sortedMsgs[visitorStart].created_time ||
                    chosenReplyMsg?.created_time ||
                    conv.updated_time;
                  for (let i = visitorEnd; i >= visitorStart; i -= 1) {
                    if (sortedMsgs[i].message?.trim()) {
                      visitorLatestMsg = sortedMsgs[i];
                      break;
                    }
                  }
                } else {
                  customerTurnTime = chosenReplyMsg?.created_time || conv.updated_time;
                }
              } else {
                customerTurnTime = chosenReplyMsg?.created_time || conv.updated_time;
              }
            }
          }

          const fallbackOtherParticipant = hasUnrepliedTrailingCustomerMsg
            ? undefined
            : participants.find(
                (p) =>
                  p.id !== fbPageId &&
                  !isSameAsVisitor(p.id, p.name) &&
                  Boolean(p.name?.trim()),
              ) ??
              senders.find(
                (s) =>
                  s.id !== fbPageId &&
                  !isSameAsVisitor(s.id, s.name) &&
                  Boolean(s.name?.trim()),
              );

          const responderActor = hasUnrepliedTrailingCustomerMsg
            ? undefined
            : chosenReplyMsg?.from ?? fallbackOtherParticipant;
          const responderName = (responderActor?.name || '').trim().slice(0, 120);
          const responderId = sanitizeActorId(responderActor?.id);
          const replyMessage = hasUnrepliedTrailingCustomerMsg
            ? ''
            : (chosenReplyMsg?.message || '').trim().slice(0, 300);
          const repliedAt = hasUnrepliedTrailingCustomerMsg
            ? ''
            : (chosenReplyMsg?.created_time || '').trim().slice(0, 40);

          const fallbackVisitorMsg = sortedMsgs
            .slice()
            .reverse()
            .find((m) => m.from?.id !== fbPageId && Boolean(m.message?.trim()));

          const latestMsgText =
            (visitorLatestMsg?.message || '').trim() ||
            (fallbackVisitorMsg?.message || '').trim() ||
            (conv.snippet || '').trim() ||
            (rawMessages[0]?.message || '').trim();
          const externalId = sanitizeSafeExternalId(`chat_${conv.id || `${dateKey}_${convPages}`}`);
          if (!seenExternalIds.has(externalId)) {
            seenExternalIds.add(externalId);
            interactions.push({
              fbPageId,
              interactionType: 'chat',
              externalId,
              actorId: sanitizeActorId(visitor?.id),
              actorName: (visitor?.name || '').trim().slice(0, 120) || 'អតិថិជន Messenger',
              message: latestMsgText.slice(0, 300),
              date: dateKey,
              occurredAt: (customerTurnTime || conv.updated_time).slice(0, 40),
              permalinkUrl: '',
              responderId,
              responderName,
              replyMessage,
              repliedAt,
              replyToName: '',
            });
          }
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

  // 2. Fetch comments, nested replies, and commenter names across recent Page posts
  try {
    let feedUrl: string | null = `${GRAPH_BASE}/${encodeURIComponent(fbPageId)}/feed?${new URLSearchParams({
      fields:
        'id,created_time,permalink_url,comments.order(reverse_chronological).limit(100){id,created_time,from{id,name},message,permalink_url,comments.order(reverse_chronological).limit(50){id,created_time,from{id,name},message,permalink_url}}',
      limit: '25',
      access_token: pageAccessToken,
    }).toString()}`;

    const recordComment = (
      comment: GraphCommentNode,
      postPermalink: string,
      parentAuthorName = '',
    ) => {
      const commentAuthorName =
        (comment.from?.name || '').trim().slice(0, 120) || 'អ្នកប្រើប្រាស់ Facebook';
      const commentAuthorId = comment.from?.id || '';
      const childReplies = comment.comments?.data ?? [];

      const nonSelfReplies = childReplies
        .filter((reply) => {
          const rName = (reply.from?.name || '').trim();
          const rId = reply.from?.id || '';
          if (!rName && !rId) return false;
          if (commentAuthorId && rId) return rId !== commentAuthorId;
          return rName !== commentAuthorName;
        })
        .sort((a, b) => {
          const ta = a.created_time ? Date.parse(a.created_time) : 0;
          const tb = b.created_time ? Date.parse(b.created_time) : 0;
          return (Number.isNaN(ta) ? 0 : ta) - (Number.isNaN(tb) ? 0 : tb);
        });

      const userReply = nonSelfReplies.find((r) => r.from?.id !== fbPageId);
      const bestReply = userReply ?? nonSelfReplies[0];

      if (comment.created_time) {
        const isPageSelf = Boolean(comment.from?.id && comment.from.id === fbPageId);
        const dateKey = toLocalDateKey(comment.created_time, tzOffsetMinutes);
        if (!isPageSelf && dateKey && dateSet.has(dateKey)) {
          commentCounts.set(dateKey, (commentCounts.get(dateKey) ?? 0) + 1);
          const externalId = sanitizeSafeExternalId(
            `cmt_${comment.id || `${dateKey}_${interactions.length}`}`,
          );
          if (!seenExternalIds.has(externalId)) {
            seenExternalIds.add(externalId);
            interactions.push({
              fbPageId,
              interactionType: 'comment',
              externalId,
              actorId: sanitizeActorId(comment.from?.id),
              actorName: commentAuthorName,
              message: (comment.message || '').trim().slice(0, 300),
              date: dateKey,
              occurredAt: comment.created_time.slice(0, 40),
              permalinkUrl: sanitizePermalink(comment.permalink_url) || postPermalink,
              responderId: sanitizeActorId(bestReply?.from?.id),
              responderName: (bestReply?.from?.name || '').trim().slice(0, 120),
              replyMessage: (bestReply?.message || '').trim().slice(0, 300),
              repliedAt: (bestReply?.created_time || '').trim().slice(0, 40),
              replyToName: parentAuthorName.slice(0, 120),
            });
          }
        }
      }

      for (const reply of childReplies) {
        recordComment(reply, postPermalink, commentAuthorName);
      }
    };

    let feedPages = 0;
    while (feedUrl && feedPages < 4 && Date.now() < deadlineMs) {
      const feedRes: { ok: boolean; body: GraphFeedResponse } =
        await fetchGraphJson<GraphFeedResponse>(feedUrl);
      const body: GraphFeedResponse = feedRes.body;
      if (!feedRes.ok || body.error) {
        throw new Error(body.error?.message || 'មិនអាចទាញទិន្នន័យ Comment ពី Facebook Page បានទេ');
      }

      for (const post of body.data ?? []) {
        const postPermalink = sanitizePermalink(post.permalink_url);
        const firstPageComments = post.comments?.data ?? [];
        for (const comment of firstPageComments) {
          recordComment(comment, postPermalink);
        }

        let nextCommentUrl = post.comments?.paging?.next;
        let commentPages = 0;
        while (
          nextCommentUrl &&
          isTrustedGraphNextUrl(nextCommentUrl) &&
          commentPages < 2 &&
          Date.now() < deadlineMs
        ) {
          try {
            const { ok: cOk, body: cBody } = await fetchGraphJson<{
              data?: GraphCommentNode[];
              paging?: { next?: string };
            }>(nextCommentUrl, 6000);
            if (!cOk) break;
            for (const comment of cBody.data ?? []) {
              recordComment(comment, postPermalink);
            }
            nextCommentUrl = cBody.paging?.next;
            commentPages += 1;
          } catch {
            break;
          }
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

  const chatItems = interactions
    .filter((i) => i.interactionType === 'chat')
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  const commentItems = interactions
    .filter((i) => i.interactionType === 'comment')
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

  const balancedInteractions = [...chatItems.slice(0, 200), ...commentItems.slice(0, 200)].sort(
    (a, b) => b.occurredAt.localeCompare(a.occurredAt),
  );

  return {
    metrics: sortedDates.map((date) => ({
      fbPageId,
      date,
      chatCount: chatCounts.get(date) ?? 0,
      commentCount: commentCounts.get(date) ?? 0,
      chatSynced,
      commentSynced,
      ...(chatSynced ? {} : chatErrorMsg ? { chatError: chatErrorMsg } : {}),
    })),
    interactions: balancedInteractions.slice(0, 400),
  };
}
