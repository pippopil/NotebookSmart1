import { EventCategory, Note, NoteCategory, PaperStyleType } from '../types';

export interface RemoteNoteRecord {
  id: string;
  ownerId: string;
  title: string;
  content: string;
  category: NoteCategory;
  tags: string[];
  isPinned: boolean;
  isArchived: boolean;
  isDeleted: boolean;
  clientCreatedAt: number;
  clientUpdatedAt: number;
  serverUpdatedAtMs?: number;
  color?: string;
  paperStyle?: PaperStyleType;
  eventDate?: string;
  eventTime?: string;
  eventCategory?: EventCategory;
  isEventDone?: boolean;
  reminderEnabled?: boolean;
  reminderDateTime?: string;
  reminderTriggered?: boolean;
  autoCalculate?: boolean;
  archivedMonth?: string;
  archivedAt?: number;
  currency?: string;
}

export interface SyncMergeResult {
  mergedNotes: Note[];
  notesToPushCreate: Note[];
  notesToPushUpdate: Note[];
  noteIdsToTombstone: Array<{ id: string; deletedAt: number }>;
  pulledCount: number;
  deletedLocallyCount: number;
  remainingLocalDeletions: Record<string, number>;
}

export const CLOUD_SCHEMA_LIMITS = {
  ID_MAX: 128,
  ID_REGEX: /^[a-zA-Z0-9_-]+$/,
  TITLE_MAX: 300,
  CONTENT_MAX: 100000,
  TAGS_MAX: 25,
  TAG_ITEM_MAX: 60,
  DISPLAY_NAME_MAX: 120,
  DEVICE_LABEL_MAX: 80,
  COLOR_MAX: 32,
  EVENT_DATE_MAX: 20,
  EVENT_TIME_MAX: 10,
  REMINDER_DT_MAX: 40,
  ARCHIVED_MONTH_MAX: 40,
  CURRENCY_MAX: 16,
} as const;

const VALID_CATEGORIES: ReadonlySet<string> = new Set<NoteCategory>([
  'note',
  'shopping',
  'event',
  'payment',
  'general',
  'budget',
  'calculation',
]);

const VALID_PAPER_STYLES: ReadonlySet<string> = new Set<PaperStyleType>([
  'grid',
  'dark-grid',
  'lines',
  'plain',
  'kraft',
  'dots',
]);

const VALID_EVENT_CATEGORIES: ReadonlySet<string> = new Set<EventCategory>([
  'meeting',
  'deadline',
  'holiday',
  'birthday',
  'trip',
  'task',
]);

export function sanitizeCloudId(rawId: string): string {
  const cleaned = String(rawId || '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, CLOUD_SCHEMA_LIMITS.ID_MAX);
  return cleaned.length > 0 ? cleaned : `note_${Date.now()}`;
}

export function sanitizeTagsForCloud(tags?: string[]): string[] {
  if (!Array.isArray(tags)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim().slice(0, CLOUD_SCHEMA_LIMITS.TAG_ITEM_MAX);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= CLOUD_SCHEMA_LIMITS.TAGS_MAX) break;
  }
  return out;
}

export function sanitizeNoteDataForCloud(
  note: Note
): Omit<RemoteNoteRecord, 'ownerId' | 'serverUpdatedAtMs'> {
  const safeId = sanitizeCloudId(note.id);
  const safeCategory: NoteCategory = VALID_CATEGORIES.has(note.category)
    ? note.category
    : 'note';

  const result: Omit<RemoteNoteRecord, 'ownerId' | 'serverUpdatedAtMs'> = {
    id: safeId,
    title: String(note.title || '').slice(0, CLOUD_SCHEMA_LIMITS.TITLE_MAX),
    content: String(note.content || '').slice(0, CLOUD_SCHEMA_LIMITS.CONTENT_MAX),
    category: safeCategory,
    tags: sanitizeTagsForCloud(note.tags),
    isPinned: Boolean(note.isPinned),
    isArchived: Boolean(note.isArchived),
    isDeleted: false,
    clientCreatedAt:
      typeof note.createdAt === 'number' && Number.isFinite(note.createdAt) && note.createdAt >= 0
        ? Math.floor(note.createdAt)
        : Date.now(),
    clientUpdatedAt:
      typeof note.updatedAt === 'number' && Number.isFinite(note.updatedAt) && note.updatedAt >= 0
        ? Math.floor(note.updatedAt)
        : Date.now(),
  };

  if (typeof note.color === 'string' && note.color.trim()) {
    result.color = note.color.trim().slice(0, CLOUD_SCHEMA_LIMITS.COLOR_MAX);
  }
  if (note.paperStyle && VALID_PAPER_STYLES.has(note.paperStyle)) {
    result.paperStyle = note.paperStyle;
  }
  if (typeof note.eventDate === 'string' && note.eventDate.trim()) {
    result.eventDate = note.eventDate.trim().slice(0, CLOUD_SCHEMA_LIMITS.EVENT_DATE_MAX);
  }
  if (typeof note.eventTime === 'string' && note.eventTime.trim()) {
    result.eventTime = note.eventTime.trim().slice(0, CLOUD_SCHEMA_LIMITS.EVENT_TIME_MAX);
  }
  if (note.eventCategory && VALID_EVENT_CATEGORIES.has(note.eventCategory)) {
    result.eventCategory = note.eventCategory;
  }
  if (typeof note.isEventDone === 'boolean') {
    result.isEventDone = note.isEventDone;
  }
  if (typeof note.reminderEnabled === 'boolean') {
    result.reminderEnabled = note.reminderEnabled;
  }
  if (typeof note.reminderDateTime === 'string' && note.reminderDateTime.trim()) {
    result.reminderDateTime = note.reminderDateTime
      .trim()
      .slice(0, CLOUD_SCHEMA_LIMITS.REMINDER_DT_MAX);
  }
  if (typeof note.reminderTriggered === 'boolean') {
    result.reminderTriggered = note.reminderTriggered;
  }
  if (typeof note.autoCalculate === 'boolean') {
    result.autoCalculate = note.autoCalculate;
  }
  if (typeof note.archivedMonth === 'string' && note.archivedMonth.trim()) {
    result.archivedMonth = note.archivedMonth
      .trim()
      .slice(0, CLOUD_SCHEMA_LIMITS.ARCHIVED_MONTH_MAX);
  }
  if (typeof note.archivedAt === 'number' && Number.isFinite(note.archivedAt) && note.archivedAt >= 0) {
    result.archivedAt = Math.floor(note.archivedAt);
  }
  if (typeof note.currency === 'string' && note.currency.trim()) {
    result.currency = note.currency.trim().slice(0, CLOUD_SCHEMA_LIMITS.CURRENCY_MAX);
  }

  return result;
}

/**
 * Deterministic fingerprint of syncable note fields so no-op writes are skipped.
 */
export function computeNoteSyncFingerprint(note: Note): string {
  const clean = sanitizeNoteDataForCloud(note);
  return JSON.stringify({
    title: clean.title,
    content: clean.content,
    category: clean.category,
    tags: clean.tags,
    isPinned: clean.isPinned,
    isArchived: clean.isArchived,
    color: clean.color || '',
    paperStyle: clean.paperStyle || '',
    eventDate: clean.eventDate || '',
    eventTime: clean.eventTime || '',
    eventCategory: clean.eventCategory || '',
    isEventDone: Boolean(clean.isEventDone),
    reminderEnabled: Boolean(clean.reminderEnabled),
    reminderDateTime: clean.reminderDateTime || '',
    reminderTriggered: Boolean(clean.reminderTriggered),
    autoCalculate: clean.autoCalculate ?? true,
    archivedMonth: clean.archivedMonth || '',
    archivedAt: clean.archivedAt || 0,
    currency: clean.currency || '',
  });
}

export function remoteRecordToLocalNote(record: RemoteNoteRecord): Note {
  const effectiveUpdatedAt = Math.max(
    record.clientUpdatedAt || 0,
    record.serverUpdatedAtMs || 0
  ) || Date.now();

  return {
    id: record.id,
    title: record.title || '',
    content: record.content || '',
    createdAt: record.clientCreatedAt || effectiveUpdatedAt,
    updatedAt: effectiveUpdatedAt,
    category: VALID_CATEGORIES.has(record.category) ? record.category : 'note',
    tags: Array.isArray(record.tags) ? record.tags : [],
    isPinned: Boolean(record.isPinned),
    isArchived: Boolean(record.isArchived),
    ...(record.color ? { color: record.color } : {}),
    ...(record.paperStyle ? { paperStyle: record.paperStyle } : {}),
    ...(record.eventDate ? { eventDate: record.eventDate } : {}),
    ...(record.eventTime ? { eventTime: record.eventTime } : {}),
    ...(record.eventCategory ? { eventCategory: record.eventCategory } : {}),
    ...(typeof record.isEventDone === 'boolean' ? { isEventDone: record.isEventDone } : {}),
    ...(typeof record.reminderEnabled === 'boolean'
      ? { reminderEnabled: record.reminderEnabled }
      : {}),
    ...(record.reminderDateTime ? { reminderDateTime: record.reminderDateTime } : {}),
    ...(typeof record.reminderTriggered === 'boolean'
      ? { reminderTriggered: record.reminderTriggered }
      : {}),
    ...(typeof record.autoCalculate === 'boolean' ? { autoCalculate: record.autoCalculate } : {}),
    ...(record.archivedMonth ? { archivedMonth: record.archivedMonth } : {}),
    ...(typeof record.archivedAt === 'number' ? { archivedAt: record.archivedAt } : {}),
    ...(record.currency ? { currency: record.currency } : {}),
  };
}

/**
 * Pure Last-Write-Wins bidirectional merge between local notes, remote Firestore records,
 * and pending local deletions recorded offline or in manual sync mode.
 */
export function mergeLocalAndRemoteNotes(
  localNotes: Note[],
  remoteRecords: RemoteNoteRecord[],
  localDeletedMap: Record<string, number> = {}
): SyncMergeResult {
  const localMap = new Map<string, Note>();
  for (const n of localNotes) {
    localMap.set(sanitizeCloudId(n.id), n);
  }

  const remoteMap = new Map<string, RemoteNoteRecord>();
  for (const r of remoteRecords) {
    remoteMap.set(sanitizeCloudId(r.id), r);
  }

  const allIds = new Set<string>([
    ...localMap.keys(),
    ...remoteMap.keys(),
    ...Object.keys(localDeletedMap),
  ]);

  const mergedNotes: Note[] = [];
  const notesToPushCreate: Note[] = [];
  const notesToPushUpdate: Note[] = [];
  const noteIdsToTombstone: Array<{ id: string; deletedAt: number }> = [];
  const remainingLocalDeletions: Record<string, number> = {};
  let pulledCount = 0;
  let deletedLocallyCount = 0;

  for (const id of allIds) {
    const local = localMap.get(id);
    const remote = remoteMap.get(id);
    const localDeletedAt = localDeletedMap[id];

    // Case 1: Locally deleted while offline/manual
    if (localDeletedAt && !local) {
      if (remote && !remote.isDeleted) {
        const remoteTs = Math.max(remote.clientUpdatedAt || 0, remote.serverUpdatedAtMs || 0);
        if (localDeletedAt >= remoteTs) {
          noteIdsToTombstone.push({ id, deletedAt: localDeletedAt });
        } else {
          // Remote was modified AFTER local deletion -> resurrect from remote
          mergedNotes.push(remoteRecordToLocalNote(remote));
          pulledCount++;
        }
      }
      continue;
    }

    // Case 2: Only exists locally -> push create to cloud
    if (local && !remote) {
      mergedNotes.push(local);
      notesToPushCreate.push(local);
      continue;
    }

    // Case 3: Only exists remotely
    if (!local && remote) {
      if (remote.isDeleted) {
        continue;
      }
      mergedNotes.push(remoteRecordToLocalNote(remote));
      pulledCount++;
      continue;
    }

    // Case 4: Exists both locally and remotely
    if (local && remote) {
      const remoteTs = Math.max(remote.clientUpdatedAt || 0, remote.serverUpdatedAtMs || 0);
      const localTs = local.updatedAt || 0;

      if (remote.isDeleted) {
        if (remoteTs >= localTs) {
          deletedLocallyCount++;
          continue;
        }
        // Local note is strictly newer than a remote tombstone -> keep locally (user recreated/edited)
        mergedNotes.push(local);
        continue;
      }

      const remoteAsLocal = remoteRecordToLocalNote(remote);
      const localHash = computeNoteSyncFingerprint(local);
      const remoteHash = computeNoteSyncFingerprint(remoteAsLocal);

      if (localHash === remoteHash) {
        // Content identical — keep the one with newer timestamp, zero writes needed
        mergedNotes.push(remoteTs >= localTs ? remoteAsLocal : local);
        continue;
      }

      if (remoteTs > localTs) {
        mergedNotes.push(remoteAsLocal);
        pulledCount++;
      } else {
        mergedNotes.push(local);
        notesToPushUpdate.push(local);
      }
    }
  }

  mergedNotes.sort((a, b) => {
    if (Boolean(a.isPinned) !== Boolean(b.isPinned)) {
      return a.isPinned ? -1 : 1;
    }
    return (b.updatedAt || 0) - (a.updatedAt || 0);
  });

  return {
    mergedNotes,
    notesToPushCreate,
    notesToPushUpdate,
    noteIdsToTombstone,
    pulledCount,
    deletedLocallyCount,
    remainingLocalDeletions,
  };
}
