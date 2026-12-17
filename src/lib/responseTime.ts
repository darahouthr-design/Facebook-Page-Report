import type { FacebookPage, PageInteraction } from '../types/report';

export type ResponseTier = 'fast' | 'moderate' | 'slow' | 'missed' | 'self_reply' | 'unknown';

export interface ResponseEvaluation {
  tier: ResponseTier;
  isReplied: boolean;
  isIncomingInquiry: boolean;
  durationMs: number | null;
  durationMinutes: number | null;
  durationLabel: string;
  statusLabel: string;
  customerTimeFull: string;
  customerClock: string;
  replyTimeFull: string;
  replyClock: string;
}

export interface ResponderPerformanceSummary {
  key: string;
  responderName: string;
  pageNames: string[];
  totalReplies: number;
  chatReplies: number;
  commentReplies: number;
  fastCount: number;
  moderateCount: number;
  slowCount: number;
  missedSlaCount: number;
  timedCount: number;
  avgDurationMs: number | null;
  minDurationMs: number | null;
  maxDurationMs: number | null;
  latestRepliedAt: string;
}

export interface ResponseOverviewStats {
  totalInquiries: number;
  repliedCount: number;
  unrepliedCount: number;
  fastCount: number;
  moderateCount: number;
  slowCount: number;
  missedCount: number;
  unrepliedMissedCount: number;
  avgResponseMs: number | null;
}

export function formatExactDateTime(isoStr: string, fallbackDate?: string): string {
  if (!isoStr) {
    if (!fallbackDate) return '—';
    const parts = fallbackDate.split('-');
    return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : fallbackDate;
  }
  const ms = Date.parse(isoStr);
  if (Number.isNaN(ms)) {
    if (!fallbackDate) return '—';
    const parts = fallbackDate.split('-');
    return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : fallbackDate;
  }
  const d = new Date(ms);
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  const hours = String(d.getHours()).padStart(2, '0');
  const mins = String(d.getMinutes()).padStart(2, '0');
  const secs = String(d.getSeconds()).padStart(2, '0');
  return `${day}/${month}/${year} ${hours}:${mins}:${secs}`;
}

export function formatExactClock(isoStr: string): string {
  if (!isoStr) return '';
  const ms = Date.parse(isoStr);
  if (Number.isNaN(ms)) return '';
  const d = new Date(ms);
  const hours = String(d.getHours()).padStart(2, '0');
  const mins = String(d.getMinutes()).padStart(2, '0');
  const secs = String(d.getSeconds()).padStart(2, '0');
  return `${hours}:${mins}:${secs}`;
}

export function formatReplyTimeSmart(customerIso: string, replyIso: string): string {
  if (!replyIso) return '';
  const rMs = Date.parse(replyIso);
  if (Number.isNaN(rMs)) return '';
  const cMs = Date.parse(customerIso);
  if (!Number.isNaN(cMs)) {
    const cDate = new Date(cMs);
    const rDate = new Date(rMs);
    const sameDay =
      cDate.getFullYear() === rDate.getFullYear() &&
      cDate.getMonth() === rDate.getMonth() &&
      cDate.getDate() === rDate.getDate();
    if (sameDay) {
      return formatExactClock(replyIso);
    }
  }
  return formatExactDateTime(replyIso);
}

export function formatDurationKhmer(durationMs: number): string {
  const safeMs = Math.max(0, durationMs);
  const totalSeconds = Math.floor(safeMs / 1000);
  if (totalSeconds < 60) {
    return `${totalSeconds} វិនាទី`;
  }
  const totalMinutes = Math.floor(totalSeconds / 60);
  const remSeconds = totalSeconds % 60;
  if (totalMinutes < 60) {
    return remSeconds > 0
      ? `${totalMinutes} នាទី ${remSeconds} វិនាទី`
      : `${totalMinutes} នាទី`;
  }
  const totalHours = Math.floor(totalMinutes / 60);
  const remMinutes = totalMinutes % 60;
  if (totalHours < 24) {
    return remMinutes > 0
      ? `${totalHours} ម៉ោង ${remMinutes} នាទី`
      : `${totalHours} ម៉ោង`;
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return remHours > 0 ? `${days} ថ្ងៃ ${remHours} ម៉ោង` : `${days} ថ្ងៃ`;
}

function classifyMinutes(minutes: number, isReplied: boolean): { tier: ResponseTier; label: string } {
  // User-defined rules:
  // 0..5 minutes -> Reply លឿន
  // 10..15 minutes -> Reply យឺត
  // >= 15 minutes -> ចាត់ចូលមិន Reply
  // (5..10 minutes gap -> Reply មធ្យម / រង់ចាំ ៥–១០ នាទី)
  if (minutes <= 5) {
    return {
      tier: 'fast',
      label: isReplied ? 'Reply លឿន' : 'ក្នុងចន្លោះ Reply លឿន',
    };
  }
  if (minutes < 10) {
    return {
      tier: 'moderate',
      label: isReplied ? 'Reply មធ្យម (៥–១០ នាទី)' : 'កំពុងរង់ចាំ (៥–១០ នាទី)',
    };
  }
  if (minutes < 15) {
    return {
      tier: 'slow',
      label: isReplied ? 'Reply យឺត (១០–១៥ នាទី)' : 'Reply យឺត (មិនទាន់ឆ្លើយតប)',
    };
  }
  return {
    tier: 'missed',
    label: isReplied ? 'ចាត់ចូលមិន Reply (≥ ១៥ នាទី)' : 'មិន Reply / ទុកចោល (≥ ១៥ នាទី)',
  };
}

export function evaluateResponse(
  item: PageInteraction,
  nowMs: number = Date.now(),
): ResponseEvaluation {
  const customerTimeFull = formatExactDateTime(item.occurredAt, item.date);
  const customerClock = formatExactClock(item.occurredAt);
  const replyTimeFull = item.repliedAt ? formatReplyTimeSmart(item.occurredAt, item.repliedAt) : '';
  const replyClock = formatExactClock(item.repliedAt);

  // When a row itself represents a reply from (B) to (A) in Comments, mark as peer reply
  if (item.replyToName) {
    return {
      tier: 'self_reply',
      isReplied: true,
      isIncomingInquiry: false,
      durationMs: null,
      durationMinutes: null,
      durationLabel: '',
      statusLabel: `ឆ្លើយតបទៅ ${item.replyToName}`,
      customerTimeFull,
      customerClock,
      replyTimeFull,
      replyClock,
    };
  }

  const startMs = item.occurredAt ? Date.parse(item.occurredAt) : Number.NaN;
  const hasResponder = Boolean(item.responderName);
  const endMs = item.repliedAt ? Date.parse(item.repliedAt) : Number.NaN;

  if (Number.isNaN(startMs)) {
    return {
      tier: 'unknown',
      isReplied: hasResponder,
      isIncomingInquiry: true,
      durationMs: null,
      durationMinutes: null,
      durationLabel: 'មិនមានម៉ោងច្បាស់លាស់',
      statusLabel: hasResponder ? 'បាន Reply' : 'មិនទាន់ឆ្លើយតប',
      customerTimeFull,
      customerClock,
      replyTimeFull,
      replyClock,
    };
  }

  if (hasResponder) {
    if (Number.isNaN(endMs)) {
      return {
        tier: 'unknown',
        isReplied: true,
        isIncomingInquiry: true,
        durationMs: null,
        durationMinutes: null,
        durationLabel: 'មិនមានម៉ោង Reply',
        statusLabel: 'បាន Reply',
        customerTimeFull,
        customerClock,
        replyTimeFull,
        replyClock,
      };
    }
    const diffMs = Math.max(0, endMs - startMs);
    const diffMin = diffMs / 60000;
    const { tier, label } = classifyMinutes(diffMin, true);
    return {
      tier,
      isReplied: true,
      isIncomingInquiry: true,
      durationMs: diffMs,
      durationMinutes: diffMin,
      durationLabel: formatDurationKhmer(diffMs),
      statusLabel: label,
      customerTimeFull,
      customerClock,
      replyTimeFull,
      replyClock,
    };
  }

  // Not yet replied — measure elapsed waiting time from customer's message up to now
  const elapsedMs = Math.max(0, nowMs - startMs);
  const elapsedMin = elapsedMs / 60000;
  const { tier, label } = classifyMinutes(elapsedMin, false);
  return {
    tier,
    isReplied: false,
    isIncomingInquiry: true,
    durationMs: elapsedMs,
    durationMinutes: elapsedMin,
    durationLabel: formatDurationKhmer(elapsedMs),
    statusLabel: label,
    customerTimeFull,
    customerClock,
    replyTimeFull,
    replyClock,
  };
}

export function computeResponseOverviewStats(
  interactions: PageInteraction[],
  nowMs: number = Date.now(),
): ResponseOverviewStats {
  let totalInquiries = 0;
  let repliedCount = 0;
  let unrepliedCount = 0;
  let fastCount = 0;
  let moderateCount = 0;
  let slowCount = 0;
  let missedCount = 0;
  let unrepliedMissedCount = 0;
  let totalRepliedDurationMs = 0;
  let timedRepliedCount = 0;

  for (const item of interactions) {
    const ev = evaluateResponse(item, nowMs);
    if (!ev.isIncomingInquiry) continue;
    totalInquiries += 1;
    if (ev.isReplied) {
      repliedCount += 1;
      if (ev.durationMs !== null) {
        totalRepliedDurationMs += ev.durationMs;
        timedRepliedCount += 1;
      }
    } else {
      unrepliedCount += 1;
      if (ev.tier === 'missed') {
        unrepliedMissedCount += 1;
      }
    }

    if (ev.tier === 'fast') fastCount += 1;
    else if (ev.tier === 'moderate') moderateCount += 1;
    else if (ev.tier === 'slow') slowCount += 1;
    else if (ev.tier === 'missed') missedCount += 1;
  }

  return {
    totalInquiries,
    repliedCount,
    unrepliedCount,
    fastCount,
    moderateCount,
    slowCount,
    missedCount,
    unrepliedMissedCount,
    avgResponseMs:
      timedRepliedCount > 0 ? Math.round(totalRepliedDurationMs / timedRepliedCount) : null,
  };
}

export function summarizeResponders(
  interactions: PageInteraction[],
  pagesById: Map<string, FacebookPage>,
  nowMs: number = Date.now(),
): ResponderPerformanceSummary[] {
  const map = new Map<
    string,
    ResponderPerformanceSummary & {
      pageSet: Set<string>;
      totalDurationMs: number;
    }
  >();

  for (const item of interactions) {
    const ev = evaluateResponse(item, nowMs);
    if (!ev.isIncomingInquiry || !ev.isReplied || !item.responderName) continue;

    const responderKey = item.responderId || item.responderName.trim().toLowerCase();
    const displayPage = pagesById.get(item.pageId)?.name ?? item.pageName;
    let entry = map.get(responderKey);
    if (!entry) {
      entry = {
        key: responderKey,
        responderName: item.responderName.trim(),
        pageNames: [displayPage],
        pageSet: new Set([displayPage]),
        totalReplies: 0,
        chatReplies: 0,
        commentReplies: 0,
        fastCount: 0,
        moderateCount: 0,
        slowCount: 0,
        missedSlaCount: 0,
        timedCount: 0,
        totalDurationMs: 0,
        avgDurationMs: null,
        minDurationMs: null,
        maxDurationMs: null,
        latestRepliedAt: item.repliedAt || item.occurredAt || item.date,
      };
      map.set(responderKey, entry);
    } else if (!entry.pageSet.has(displayPage)) {
      entry.pageSet.add(displayPage);
      entry.pageNames.push(displayPage);
    }

    entry.totalReplies += 1;
    if (item.interactionType === 'chat') entry.chatReplies += 1;
    else entry.commentReplies += 1;

    if (ev.tier === 'fast') entry.fastCount += 1;
    else if (ev.tier === 'moderate') entry.moderateCount += 1;
    else if (ev.tier === 'slow') entry.slowCount += 1;
    else if (ev.tier === 'missed') entry.missedSlaCount += 1;

    if (ev.durationMs !== null) {
      entry.timedCount += 1;
      entry.totalDurationMs += ev.durationMs;
      entry.minDurationMs =
        entry.minDurationMs === null ? ev.durationMs : Math.min(entry.minDurationMs, ev.durationMs);
      entry.maxDurationMs =
        entry.maxDurationMs === null ? ev.durationMs : Math.max(entry.maxDurationMs, ev.durationMs);
    }

    const replyTime = item.repliedAt || item.occurredAt || item.date;
    if (replyTime > entry.latestRepliedAt) {
      entry.latestRepliedAt = replyTime;
    }
  }

  return Array.from(map.values())
    .map((entry) => ({
      key: entry.key,
      responderName: entry.responderName,
      pageNames: entry.pageNames,
      totalReplies: entry.totalReplies,
      chatReplies: entry.chatReplies,
      commentReplies: entry.commentReplies,
      fastCount: entry.fastCount,
      moderateCount: entry.moderateCount,
      slowCount: entry.slowCount,
      missedSlaCount: entry.missedSlaCount,
      timedCount: entry.timedCount,
      avgDurationMs:
        entry.timedCount > 0 ? Math.round(entry.totalDurationMs / entry.timedCount) : null,
      minDurationMs: entry.minDurationMs,
      maxDurationMs: entry.maxDurationMs,
      latestRepliedAt: entry.latestRepliedAt,
    }))
    .sort((a, b) => b.totalReplies - a.totalReplies);
}
