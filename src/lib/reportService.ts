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
  type SyncSource,
} from '../types/report';
import type { SyncedPageMetric } from './facebookApi';

const PAGES_COLLECTION = 'pages';
const REPORTS_COLLECTION = 'dailyReports';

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
    const q = query(
      collection(db, REPORTS_COLLECTION),
      where('ownerId', '==', uid),
      where('pageId', '==', pageId),
      limit(300),
    );
    const snap = await getDocs(q);
    if (!snap.empty) {
      const batch = writeBatch(db);
      snap.docs.forEach((docSnap) => {
        batch.delete(docSnap.ref);
      });
      batch.delete(pageRef);
      await batch.commit();
    } else {
      await deleteDoc(pageRef);
    }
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
        pageName: sanitizeText(page.name, SCHEMA_LIMITS.PAGE_NAME_MAX),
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
    if (p.fbPageId) {
      pageByFbId.set(p.fbPageId, p);
    }
  }

  const existingById = new Map<string, DailyReport>();
  for (const r of existingReports) {
    existingById.set(r.id, r);
  }

  const touchedPageIds = new Set<string>();
  let updatedCount = 0;

  for (const metric of metrics) {
    const page = pageByFbId.get(metric.fbPageId);
    if (!page) continue;
    if (!SCHEMA_LIMITS.DATE_PATTERN.test(metric.date)) continue;

    const reportId = buildReportId(page.id, metric.date);
    const existing = existingById.get(reportId);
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

    const reportRef = doc(db, REPORTS_COLLECTION, reportId);
    try {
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
          pageName: sanitizeText(page.name, SCHEMA_LIMITS.PAGE_NAME_MAX),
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

export async function deleteDailyReport(reportId: string): Promise<void> {
  const reportRef = doc(db, REPORTS_COLLECTION, reportId);
  try {
    await deleteDoc(reportRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${REPORTS_COLLECTION}/${reportId}`);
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
