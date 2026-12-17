import type { Timestamp } from 'firebase/firestore';

export const SCHEMA_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_\-]+$/,
  FB_PAGE_ID_PATTERN: /^[a-zA-Z0-9_\-]*$/,
  DATE_PATTERN: /^\d{4}-\d{2}-\d{2}$/,
  PAGE_NAME_MIN: 1,
  PAGE_NAME_MAX: 80,
  CATEGORY_MIN: 1,
  CATEGORY_MAX: 50,
  HANDLE_MAX: 80,
  FB_PAGE_ID_MAX: 64,
  LAST_SYNCED_MAX: 40,
  NOTE_MAX: 300,
  ACTOR_ID_MAX: 64,
  ACTOR_NAME_MAX: 120,
  EXTERNAL_ID_MAX: 128,
  PERMALINK_MAX: 300,
  TARGET_MIN: 0,
  TARGET_MAX: 100000,
  COUNT_MIN: 0,
  COUNT_MAX: 1000000,
} as const;

export type SyncSource = 'manual' | 'facebook';
export type InteractionType = 'comment' | 'chat';

export interface FacebookPage {
  id: string;
  ownerId: string;
  name: string;
  category: string;
  pageHandle: string;
  fbPageId: string;
  autoSyncEnabled: boolean;
  lastSyncedAt: string;
  dailyChatTarget: number;
  dailyCommentTarget: number;
  isActive: boolean;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface FacebookPageInput {
  name: string;
  category: string;
  pageHandle: string;
  fbPageId?: string;
  autoSyncEnabled?: boolean;
  dailyChatTarget: number;
  dailyCommentTarget: number;
  isActive: boolean;
}

export interface DailyReport {
  id: string;
  ownerId: string;
  pageId: string;
  pageName: string;
  date: string; // YYYY-MM-DD
  chatCount: number;
  commentCount: number;
  note: string;
  syncSource: SyncSource;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface DailyReportInput {
  pageId: string;
  date: string;
  chatCount: number;
  commentCount: number;
  note: string;
  syncSource?: SyncSource;
}

export interface PageInteraction {
  id: string;
  ownerId: string;
  pageId: string;
  fbPageId: string;
  pageName: string;
  interactionType: InteractionType;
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
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function sanitizeText(value: string, maxLength: number): string {
  return value.trim().slice(0, maxLength);
}
