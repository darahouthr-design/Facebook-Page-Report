import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreErrors';
import {
  clampInt,
  sanitizeText,
  SCHEMA_LIMITS,
  type DailyReport,
  type DailyReportInput,
  type FacebookPage,
  type FacebookPageInput,
  type PageInteraction,
  type SyncSource,
} from '../types/report';
import type { SyncedPageInteraction, SyncedPageMetric } from './facebookApi';

const PAGES_COLLECTION = 'pages';
const REPORTS_COLLECTION = 'dailyReports';
const INTERACTIONS_COLLECTION = 'pageInteractions';

export function subscribePages(
  uid: string,
  onData: (pages: FacebookPage[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const q = query(
    collection(db, PAGES_COLLECTION),
    where('ownerId', '==', uid),
    limit(100),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items: FacebookPage[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          ownerId: String(d.ownerId ?? ''),
          name: String(d.name ?? ''),
          category: String(d.category ?? ''),
          pageHandle: String(d.pageHandle ?? ''),
          fbPageId: String(d.fbPageId ?? ''),
          autoSyncEnabled: Boolean(d.autoSyncEnabled ?? false),
          lastSyncedAt: String(d.lastSyncedAt ?? ''),
          dailyChatTarget: Number(d.dailyChatTarget ?? 0),
          dailyCommentTarget: Number(d.dailyCommentTarget ?? 0),
          isActive: Boolean(d.isActive ?? true),
          createdAt: d.createdAt ?? null,
          updatedAt: d.updatedAt ?? null,
        };
      });
      items.sort((a, b) => a.name.localeCompare(b.name, 'km'));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, PAGES_COLLECTION);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export function subscribeDailyReports(
  uid: string,
  onData: (reports: DailyReport[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const q = query(
    collection(db, REPORTS_COLLECTION),
    where('ownerId', '==', uid),
    limit(500),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items: DailyReport[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        const rawSource = d.syncSource === 'facebook' ? 'facebook' : 'manual';
        return {
          id: docSnap.id,
          ownerId: String(d.ownerId ?? ''),
          pageId: String(d.pageId ?? ''),
          pageName: String(d.pageName ?? ''),
          date: String(d.date ?? ''),
          chatCount: Number(d.chatCount ?? 0),
          commentCount: Number(d.commentCount ?? 0),
          note: String(d.note ?? ''),
          syncSource: rawSource,
          createdAt: d.createdAt ?? null,
          updatedAt: d.updatedAt ?? null,
        };
      });
      items.sort((a, b) => {
        const dateCmp = b.date.localeCompare(a.date);
        if (dateCmp !== 0) return dateCmp;
        return a.pageName.localeCompare(b.pageName, 'km');
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, REPORTS_COLLECTION);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export function subscribePageInteractions(
  uid: string,
  onData: (interactions: PageInteraction[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const q = query(
    collection(db, INTERACTIONS_COLLECTION),
    where('ownerId', '==', uid),
    limit(1000),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items: PageInteraction[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        const interactionType = d.interactionType === 'chat' ? 'chat' : 'comment';
        return {
          id: docSnap.id,
          ownerId: String(d.ownerId ?? ''),
          pageId: String(d.pageId ?? ''),
          fbPageId: String(d.fbPageId ?? ''),
          pageName: String(d.pageName ?? ''),
          interactionType,
          externalId: String(d.externalId ?? ''),
          actorId: String(d.actorId ?? ''),
          actorName: String(d.actorName ?? ''),
          message: String(d.message ?? ''),
          date: String(d.date ?? ''),
          occurredAt: String(d.occurredAt ?? ''),
          permalinkUrl: String(d.permalinkUrl ?? ''),
          responderId: String(d.responderId ?? ''),
          responderName: String(d.responderName ?? ''),
          replyMessage: String(d.replyMessage ?? ''),
          repliedAt: String(d.repliedAt ?? ''),
          replyToName: String(d.replyToName ?? ''),
          createdAt: d.createdAt ?? null,
          updatedAt: d.updatedAt ?? null,
        };
      });
      items.sort((a, b) => {
        const timeCmp = (b.occurredAt || b.date).localeCompare(a.occurredAt || a.date);
        if (timeCmp !== 0) return timeCmp;
        return a.actorName.localeCompare(b.actorName, 'km');
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, INTERACTIONS_COLLECTION);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export async function createPage(uid: string, input: FacebookPageInput): Promise<string> {
  const name = sanitizeText(input.name, SCHEMA_LIMITS.PAGE_NAME_MAX);
  const category = sanitizeText(input.category, SCHEMA_LIMITS.CATEGORY_MAX);
  const pageHandle = sanitizeText(input.pageHandle, SCHEMA_LIMITS.HANDLE_MAX);
  const fbPageId = sanitizeText(input.fbPageId ?? '', SCHEMA_LIMITS.FB_PAGE_ID_MAX);

  if (name.length < SCHEMA_LIMITS.PAGE_NAME_MIN) {
    throw new Error('សូមបញ្ចូលឈ្មោះ Page');
  }
  if (category.length < SCHEMA_LIMITS.CATEGORY_MIN) {
    throw new Error('សូមជ្រើសរើសប្រភេទ Page');
  }
  if (!SCHEMA_LIMITS.FB_PAGE_ID_PATTERN.test(fbPageId)) {
    throw new Error('លេខសម្គាល់ Facebook Page មិនត្រឹមត្រូវ');
  }

  const pageRef = doc(collection(db, PAGES_COLLECTION));
  const payload = {
    ownerId: uid,
    name,
    category,
    pageHandle,
    fbPageId,
    autoSyncEnabled: Boolean(fbPageId && input.autoSyncEnabled),
    dailyChatTarget: clampInt(input.dailyChatTarget, SCHEMA_LIMITS.TARGET_MIN, SCHEMA_LIMITS.TARGET_MAX),
    dailyCommentTarget: clampInt(input.dailyCommentTarget, SCHEMA_LIMITS.TARGET_MIN, SCHEMA_LIMITS.TARGET_MAX),
    isActive: Boolean(input.isActive),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(pageRef, payload);
    return pageRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${PAGES_COLLECTION}/${pageRef.id}`);
  }
}

export async function updatePage(
  uid: string,
  pageId: string,
  previousName: string,
  input: FacebookPageInput,
): Promise<void> {
  const name = sanitizeText(input.name, SCHEMA_LIMITS.PAGE_NAME_MAX);
  const category = sanitizeText(input.category, SCHEMA_LIMITS.CATEGORY_MAX);
  const pageHandle = sanitizeText(input.pageHandle, SCHEMA_LIMITS.HANDLE_MAX);
  const fbPageId = sanitizeText(input.fbPageId ?? '', SCHEMA_LIMITS.FB_PAGE_ID_MAX);

  if (name.length < SCHEMA_LIMITS.PAGE_NAME_MIN) {
    throw new Error('សូមបញ្ចូលឈ្មោះ Page');
  }
  if (category.length < SCHEMA_LIMITS.CATEGORY_MIN) {
    throw new Error('សូមជ្រើសរើសប្រភេទ Page');
  }
  if (!SCHEMA_LIMITS.FB_PAGE_ID_PATTERN.test(fbPageId)) {
    throw new Error('លេខសម្គាល់ Facebook Page មិនត្រឹមត្រូវ');
  }

  const pageRef = doc(db, PAGES_COLLECTION, pageId);
  try {
    await updateDoc(pageRef, {
      name,
      category,
      pageHandle,
      fbPageId,
      autoSyncEnabled: Boolean(fbPageId && input.autoSyncEnabled),
      dailyChatTarget: clampInt(input.dailyChatTarget, SCHEMA_LIMITS.TARGET_MIN, SCHEMA_LIMITS.TARGET_MAX),
      dailyCommentTarget: clampInt(input.dailyCommentTarget, SCHEMA_LIMITS.TARGET_MIN, SCHEMA_LIMITS.TARGET_MAX),
      isActive: Boolean(input.isActive),
      updatedAt: serverTimestamp(),
    });

    if (name !== previousName) {
      const q = query(
        collection(db, REPORTS_COLLECTION),
        where('ownerId', '==', uid),
        where('pageId', '==', pageId),
        limit(200),
      );
      const snap = await getDocs(q);
      if (!snap.empty) {
        const batch = writeBatch(db);
        snap.docs.forEach((d) => {
          batch.update(d.ref, {
            pageName: name,
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${PAGES_COLLECTION}/${pageId}`);
  }
}

export async function togglePageActive(pageId: string, isActive: boolean): Promise<void> {
  const pageRef = doc(db, PAGES_COLLECTION, pageId);
  try {
    await updateDoc(pageRef, {
      isActive,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${PAGES_COLLECTION}/${pageId}`);
  }
}

export async function togglePageAutoSync(pageId: string, autoSyncEnabled: boolean): Promise<void> {
  const pageRef = doc(db, PAGES_COLLECTION, pageId);
  try {
    await updateDoc(pageRef, {
      autoSyncEnabled,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${PAGES_COLLECTION}/${pageId}`);
  }
}

export async function deletePageAndReports(uid: string, pageId: string): Promise<void> {
  const pageRef = doc(db, PAGES_COLLECTION, pageId);
  try {
    const [reportsSnap, interactionsSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, REPORTS_COLLECTION),
          where('ownerId', '==', uid),
          where('pageId', '==', pageId),
          limit(200),
        ),
      ),
      getDocs(
        query(
          collection(db, INTERACTIONS_COLLECTION),
          where('ownerId', '==', uid),
          where('pageId', '==', pageId),
          limit(250),
        ),
      ),
    ]);

    const batch = writeBatch(db);
    reportsSnap.docs.forEach((docSnap) => batch.delete(docSnap.ref));
    interactionsSnap.docs.forEach((docSnap) => batch.delete(docSnap.ref));
    batch.delete(pageRef);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${PAGES_COLLECTION}/${pageId}`);
  }
}

export function buildReportId(pageId: string, date: string): string {
  return `${pageId}_${date}`;
}

export async function upsertDailyReport(
  uid: string,
  page: FacebookPage,
  input: DailyReportInput,
): Promise<void> {
  if (!SCHEMA_LIMITS.DATE_PATTERN.test(input.date)) {
    throw new Error('ទម្រង់កាលបរិច្ឆេទមិនត្រឹមត្រូវ');
  }
  if (!SCHEMA_LIMITS.ID_PATTERN.test(page.id)) {
    throw new Error('លេខសម្គាល់ Page មិនត្រឹមត្រូវ');
  }

  const reportId = buildReportId(page.id, input.date);
  const reportRef = doc(db, REPORTS_COLLECTION, reportId);
  const chatCount = clampInt(input.chatCount, SCHEMA_LIMITS.COUNT_MIN, SCHEMA_LIMITS.COUNT_MAX);
  const commentCount = clampInt(input.commentCount, SCHEMA_LIMITS.COUNT_MIN, SCHEMA_LIMITS.COUNT_MAX);
  const note = sanitizeText(input.note, SCHEMA_LIMITS.NOTE_MAX);
  const syncSource: SyncSource = input.syncSource === 'facebook' ? 'facebook' : 'manual';

  try {
    const existingSnap = await getDoc(reportRef);
    if (existingSnap.exists()) {
      await updateDoc(reportRef, {
        chatCount,
        commentCount,
        note,
        syncSource,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(reportRef, {
        ownerId: uid,
        pageId: page.id,
        pageName: sanitizeText(page.name, SCHEMA_LIMITS.PAGE_NAME_MAX) || 'Facebook Page',
        date: input.date,
        chatCount,
        commentCount,
        note,
        syncSource,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${REPORTS_COLLECTION}/${reportId}`);
  }
}

export async function applySyncedMetricsToFirestore(
  uid: string,
  pages: FacebookPage[],
  existingReports: DailyReport[],
  metrics: SyncedPageMetric[],
  syncedAt: string,
): Promise<number> {
  const pageByFbId = new Map<string, FacebookPage>();
  for (const p of pages) {
    if (p.fbPageId && SCHEMA_LIMITS.ID_PATTERN.test(p.id)) {
      pageByFbId.set(p.fbPageId, p);
    }
  }

  const existingById = new Map<string, DailyReport>();
  for (const r of existingReports) {
    existingById.set(r.id, r);
  }

  const touchedPageIds = new Set<string>();
  const verifiedPageExists = new Map<string, boolean>();
  let updatedCount = 0;

  for (const metric of metrics) {
    const page = pageByFbId.get(metric.fbPageId);
    if (!page) continue;
    if (!SCHEMA_LIMITS.DATE_PATTERN.test(metric.date)) continue;

    const reportId = buildReportId(page.id, metric.date);
    if (!SCHEMA_LIMITS.ID_PATTERN.test(reportId)) continue;
    const reportRef = doc(db, REPORTS_COLLECTION, reportId);
    let existing: Pick<DailyReport, 'chatCount' | 'commentCount' | 'syncSource'> | undefined =
      existingById.get(reportId);

    try {
      let parentExists = verifiedPageExists.get(page.id);
      if (parentExists === undefined) {
        const pageSnap = await getDoc(doc(db, PAGES_COLLECTION, page.id));
        parentExists = pageSnap.exists() && pageSnap.data()?.ownerId === uid;
        verifiedPageExists.set(page.id, parentExists);
      }
      if (!parentExists) {
        touchedPageIds.delete(page.id);
        continue;
      }

      if (!existing) {
        const snap = await getDoc(reportRef);
        if (snap.exists()) {
          const d = snap.data();
          existing = {
            chatCount: Number(d.chatCount ?? 0),
            commentCount: Number(d.commentCount ?? 0),
            syncSource: d.syncSource === 'facebook' ? 'facebook' : 'manual',
          };
        }
      }

      const rawChat =
        metric.chatSynced === false && existing ? existing.chatCount : metric.chatCount;
      const rawComment =
        metric.commentSynced === false && existing ? existing.commentCount : metric.commentCount;

      const chatCount = clampInt(rawChat, SCHEMA_LIMITS.COUNT_MIN, SCHEMA_LIMITS.COUNT_MAX);
      const commentCount = clampInt(rawComment, SCHEMA_LIMITS.COUNT_MIN, SCHEMA_LIMITS.COUNT_MAX);

      touchedPageIds.add(page.id);

      // Skip no-op report writes when counts already match
      if (
        existing &&
        existing.chatCount === chatCount &&
        existing.commentCount === commentCount &&
        existing.syncSource === 'facebook'
      ) {
        continue;
      }

      if (existing) {
        await updateDoc(reportRef, {
          chatCount,
          commentCount,
          syncSource: 'facebook',
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(reportRef, {
          ownerId: uid,
          pageId: page.id,
          pageName: sanitizeText(page.name, SCHEMA_LIMITS.PAGE_NAME_MAX) || 'Facebook Page',
          date: metric.date,
          chatCount,
          commentCount,
          note: '',
          syncSource: 'facebook',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      updatedCount += 1;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${REPORTS_COLLECTION}/${reportId}`);
    }
  }

  const safeSyncedAt = sanitizeText(syncedAt, SCHEMA_LIMITS.LAST_SYNCED_MAX);
  for (const pageId of touchedPageIds) {
    if (verifiedPageExists.get(pageId) !== true) continue;
    const pageRef = doc(db, PAGES_COLLECTION, pageId);
    try {
      await updateDoc(pageRef, {
        lastSyncedAt: safeSyncedAt,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `${PAGES_COLLECTION}/${pageId}`);
    }
  }

  return updatedCount;
}

export function buildInteractionId(pageId: string, externalId: string): string {
  const combined = `${pageId}_${externalId}`.replace(/[^a-zA-Z0-9_-]/g, '_');
  return combined.slice(0, 128);
}

export async function applySyncedInteractionsToFirestore(
  uid: string,
  pages: FacebookPage[],
  existingInteractions: PageInteraction[],
  interactions: SyncedPageInteraction[],
  excludedIds?: Set<string>,
): Promise<number> {
  if (!interactions || interactions.length === 0) return 0;

  const pageByFbId = new Map<string, FacebookPage>();
  for (const p of pages) {
    if (p.fbPageId) {
      pageByFbId.set(p.fbPageId, p);
    }
  }

  const existingById = new Map<
    string,
    Pick<
      PageInteraction,
      | 'actorId'
      | 'actorName'
      | 'message'
      | 'occurredAt'
      | 'permalinkUrl'
      | 'pageName'
      | 'responderId'
      | 'responderName'
      | 'replyMessage'
      | 'repliedAt'
      | 'replyToName'
    >
  >();
  for (const item of existingInteractions) {
    existingById.set(item.id, item);
  }

  interface PreparedInteraction {
    interactionId: string;
    page: FacebookPage;
    fbPageId: string;
    pageName: string;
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
    existing?: Pick<
      PageInteraction,
      | 'actorId'
      | 'actorName'
      | 'message'
      | 'occurredAt'
      | 'permalinkUrl'
      | 'pageName'
      | 'responderId'
      | 'responderName'
      | 'replyMessage'
      | 'repliedAt'
      | 'replyToName'
    >;
  }

  const candidates: PreparedInteraction[] = [];
  const seenIds = new Set<string>();

  for (const item of interactions) {
    const page = pageByFbId.get(item.fbPageId);
    if (!page) continue;
    if (!SCHEMA_LIMITS.DATE_PATTERN.test(item.date)) continue;

    const externalId = item.externalId
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, SCHEMA_LIMITS.EXTERNAL_ID_MAX);
    if (!externalId || !SCHEMA_LIMITS.ID_PATTERN.test(externalId)) continue;

    const interactionId = buildInteractionId(page.id, externalId);
    if (!SCHEMA_LIMITS.ID_PATTERN.test(interactionId) || seenIds.has(interactionId)) continue;
    if (excludedIds && excludedIds.has(interactionId)) continue;
    seenIds.add(interactionId);

    const pageName = sanitizeText(page.name, SCHEMA_LIMITS.PAGE_NAME_MAX) || 'Facebook Page';
    const actorName =
      sanitizeText(item.actorName, SCHEMA_LIMITS.ACTOR_NAME_MAX) || 'អ្នកប្រើប្រាស់ Facebook';
    const actorId = (item.actorId || '')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, SCHEMA_LIMITS.ACTOR_ID_MAX);
    const message = sanitizeText(item.message || '', SCHEMA_LIMITS.NOTE_MAX);
    const occurredAt = sanitizeText(item.occurredAt || '', SCHEMA_LIMITS.LAST_SYNCED_MAX);
    const permalinkUrl = sanitizeText(item.permalinkUrl || '', SCHEMA_LIMITS.PERMALINK_MAX);
    const responderId = (item.responderId || '')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, SCHEMA_LIMITS.ACTOR_ID_MAX);
    const responderName = sanitizeText(item.responderName || '', SCHEMA_LIMITS.ACTOR_NAME_MAX);
    const replyMessage = sanitizeText(item.replyMessage || '', SCHEMA_LIMITS.NOTE_MAX);
    const repliedAt = sanitizeText(item.repliedAt || '', SCHEMA_LIMITS.LAST_SYNCED_MAX);
    const replyToName = sanitizeText(item.replyToName || '', SCHEMA_LIMITS.ACTOR_NAME_MAX);
    const fbPageId = sanitizeText(page.fbPageId, SCHEMA_LIMITS.FB_PAGE_ID_MAX);
    const interactionType = item.interactionType === 'chat' ? 'chat' : 'comment';

    const existing = existingById.get(interactionId);
    if (
      existing &&
      existing.actorName === actorName &&
      existing.actorId === actorId &&
      existing.message === message &&
      existing.occurredAt === occurredAt &&
      existing.permalinkUrl === permalinkUrl &&
      existing.pageName === pageName &&
      existing.responderId === responderId &&
      existing.responderName === responderName &&
      existing.replyMessage === replyMessage &&
      existing.repliedAt === repliedAt &&
      existing.replyToName === replyToName
    ) {
      continue;
    }

    candidates.push({
      interactionId,
      page,
      fbPageId,
      pageName,
      interactionType,
      externalId,
      actorId,
      actorName,
      message,
      date: item.date,
      occurredAt,
      permalinkUrl,
      responderId,
      responderName,
      replyMessage,
      repliedAt,
      replyToName,
      existing,
    });
  }

  if (candidates.length === 0) return 0;

  // Verify parent Page documents once per unique page.id
  const verifiedPageExists = new Map<string, boolean>();
  const uniquePageIds = Array.from(new Set(candidates.map((c) => c.page.id)));
  try {
    await Promise.all(
      uniquePageIds.map(async (pageId) => {
        const pageSnap = await getDoc(doc(db, PAGES_COLLECTION, pageId));
        verifiedPageExists.set(pageId, pageSnap.exists() && pageSnap.data()?.ownerId === uid);
      }),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, PAGES_COLLECTION);
  }

  const validCandidates = candidates.filter((c) => verifiedPageExists.get(c.page.id) === true);
  if (validCandidates.length === 0) return 0;

  // For candidates missing from in-memory cache, verify existence in Firestore so we never call set on existing docs
  const missingCacheCandidates = validCandidates.filter((c) => !c.existing);
  const GET_CHUNK = 20;
  for (let i = 0; i < missingCacheCandidates.length; i += GET_CHUNK) {
    const chunk = missingCacheCandidates.slice(i, i + GET_CHUNK);
    try {
      await Promise.all(
        chunk.map(async (c) => {
          const snap = await getDoc(doc(db, INTERACTIONS_COLLECTION, c.interactionId));
          if (snap.exists()) {
            const d = snap.data();
            c.existing = {
              actorId: String(d.actorId ?? ''),
              actorName: String(d.actorName ?? ''),
              message: String(d.message ?? ''),
              occurredAt: String(d.occurredAt ?? ''),
              permalinkUrl: String(d.permalinkUrl ?? ''),
              pageName: String(d.pageName ?? ''),
              responderId: String(d.responderId ?? ''),
              responderName: String(d.responderName ?? ''),
              replyMessage: String(d.replyMessage ?? ''),
              repliedAt: String(d.repliedAt ?? ''),
              replyToName: String(d.replyToName ?? ''),
            };
          }
        }),
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, INTERACTIONS_COLLECTION);
    }
  }

  const toWrite = validCandidates.filter((c) => {
    if (!c.existing) return true;
    return !(
      c.existing.actorName === c.actorName &&
      c.existing.actorId === c.actorId &&
      c.existing.message === c.message &&
      c.existing.occurredAt === c.occurredAt &&
      c.existing.permalinkUrl === c.permalinkUrl &&
      c.existing.pageName === c.pageName &&
      c.existing.responderId === c.responderId &&
      c.existing.responderName === c.responderName &&
      c.existing.replyMessage === c.replyMessage &&
      c.existing.repliedAt === c.repliedAt &&
      c.existing.replyToName === c.replyToName
    );
  });

  if (toWrite.length === 0) return 0;

  const WRITE_CHUNK = 100;
  let savedCount = 0;
  for (let i = 0; i < toWrite.length; i += WRITE_CHUNK) {
    const chunk = toWrite.slice(i, i + WRITE_CHUNK);
    const batch = writeBatch(db);
    for (const c of chunk) {
      const docRef = doc(db, INTERACTIONS_COLLECTION, c.interactionId);
      if (c.existing) {
        batch.update(docRef, {
          actorId: c.actorId,
          actorName: c.actorName,
          message: c.message,
          occurredAt: c.occurredAt,
          permalinkUrl: c.permalinkUrl,
          pageName: c.pageName,
          responderId: c.responderId,
          responderName: c.responderName,
          replyMessage: c.replyMessage,
          repliedAt: c.repliedAt,
          replyToName: c.replyToName,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(docRef, {
          ownerId: uid,
          pageId: c.page.id,
          fbPageId: c.fbPageId,
          pageName: c.pageName,
          interactionType: c.interactionType,
          externalId: c.externalId,
          actorId: c.actorId,
          actorName: c.actorName,
          message: c.message,
          date: c.date,
          occurredAt: c.occurredAt,
          permalinkUrl: c.permalinkUrl,
          responderId: c.responderId,
          responderName: c.responderName,
          replyMessage: c.replyMessage,
          repliedAt: c.repliedAt,
          replyToName: c.replyToName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
    try {
      await batch.commit();
      savedCount += chunk.length;
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `${INTERACTIONS_COLLECTION}/${chunk[0]?.interactionId ?? ''}`,
      );
    }
  }

  return savedCount;
}

export async function deleteDailyReport(reportId: string): Promise<void> {
  const reportRef = doc(db, REPORTS_COLLECTION, reportId);
  try {
    await deleteDoc(reportRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${REPORTS_COLLECTION}/${reportId}`);
  }
}

export async function deleteDailyReportsBatch(reportIds: string[]): Promise<void> {
  if (reportIds.length === 0) return;
  const CHUNK = 100;
  for (let i = 0; i < reportIds.length; i += CHUNK) {
    const chunk = reportIds.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    for (const id of chunk) {
      batch.delete(doc(db, REPORTS_COLLECTION, id));
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${REPORTS_COLLECTION}/${chunk[0] ?? ''}`);
    }
  }
}

export async function deletePageInteraction(interactionId: string): Promise<void> {
  const docRef = doc(db, INTERACTIONS_COLLECTION, interactionId);
  try {
    await deleteDoc(docRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${INTERACTIONS_COLLECTION}/${interactionId}`);
  }
}

export async function deletePageInteractionsBatch(interactionIds: string[]): Promise<void> {
  if (interactionIds.length === 0) return;
  const CHUNK = 100;
  for (let i = 0; i < interactionIds.length; i += CHUNK) {
    const chunk = interactionIds.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    for (const id of chunk) {
      batch.delete(doc(db, INTERACTIONS_COLLECTION, id));
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.DELETE,
        `${INTERACTIONS_COLLECTION}/${chunk[0] ?? ''}`,
      );
    }
  }
}

function formatDateOffset(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export async function seedSampleData(uid: string): Promise<void> {
  const page1Ref = doc(collection(db, PAGES_COLLECTION));
  const page2Ref = doc(collection(db, PAGES_COLLECTION));

  const samplePages = [
    {
      ref: page1Ref,
      name: 'Angkor Urban Fashion',
      category: 'លក់សម្លៀកបំពាក់',
      pageHandle: 'fb.com/angkorurbanfashion',
      dailyChatTarget: 45,
      dailyCommentTarget: 30,
    },
    {
      ref: page2Ref,
      name: 'Phnom Penh Tech Hub',
      category: 'គ្រឿងអេឡិចត្រូនិច',
      pageHandle: 'fb.com/pptechhub',
      dailyChatTarget: 35,
      dailyCommentTarget: 25,
    },
  ];

  try {
    const pagesBatch = writeBatch(db);
    samplePages.forEach((p) => {
      pagesBatch.set(p.ref, {
        ownerId: uid,
        name: p.name,
        category: p.category,
        pageHandle: p.pageHandle,
        fbPageId: '',
        autoSyncEnabled: false,
        dailyChatTarget: p.dailyChatTarget,
        dailyCommentTarget: p.dailyCommentTarget,
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    await pagesBatch.commit();

    const sampleMetrics = [
      { daysAgo: 3, p1Chat: 38, p1Com: 24, p1Note: 'Post ម៉ូតអាវថ្មី', p2Chat: 29, p2Com: 19, p2Note: 'Review កាសថ្មី' },
      { daysAgo: 2, p1Chat: 46, p1Com: 31, p1Note: 'Boost Video ផ្សព្វផ្សាយ', p2Chat: 34, p2Com: 22, p2Note: 'ប្រូម៉ូសិនចុងសប្តាហ៍' },
      { daysAgo: 1, p1Chat: 52, p1Com: 37, p1Note: 'Live លក់ពេលល្ងាច', p2Chat: 41, p2Com: 28, p2Note: 'សំណួរអំពីតម្លៃ Laptop' },
      { daysAgo: 0, p1Chat: 49, p1Com: 29, p1Note: 'របាយការណ៍ប្រចាំថ្ងៃនេះ', p2Chat: 37, p2Com: 25, p2Note: 'អតិថិជនសួរពីការដឹកជញ្ជូន' },
    ];

    const reportsBatch = writeBatch(db);
    sampleMetrics.forEach((row) => {
      const dateStr = formatDateOffset(row.daysAgo);
      reportsBatch.set(doc(db, REPORTS_COLLECTION, buildReportId(page1Ref.id, dateStr)), {
        ownerId: uid,
        pageId: page1Ref.id,
        pageName: samplePages[0].name,
        date: dateStr,
        chatCount: row.p1Chat,
        commentCount: row.p1Com,
        note: row.p1Note,
        syncSource: 'manual',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      reportsBatch.set(doc(db, REPORTS_COLLECTION, buildReportId(page2Ref.id, dateStr)), {
        ownerId: uid,
        pageId: page2Ref.id,
        pageName: samplePages[1].name,
        date: dateStr,
        chatCount: row.p2Chat,
        commentCount: row.p2Com,
        note: row.p2Note,
        syncSource: 'manual',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    await reportsBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${PAGES_COLLECTION} & ${REPORTS_COLLECTION}`);
  }
}
