import { describe, it, expect } from 'vitest';
import {
  CLOUD_SCHEMA_LIMITS,
  computeNoteSyncFingerprint,
  mergeLocalAndRemoteNotes,
  remoteRecordToLocalNote,
  sanitizeCloudId,
  sanitizeNoteDataForCloud,
  sanitizeTagsForCloud,
  type RemoteNoteRecord,
} from './syncMerge';
import type { Note } from '../types';

function makeNote(overrides: Partial<Note> = {}): Note {
  return {
    id: 'note-1',
    title: 'Test note',
    content: 'Hello world',
    createdAt: 1000,
    updatedAt: 2000,
    category: 'note',
    tags: ['#work'],
    ...overrides,
  };
}

function makeRemote(overrides: Partial<RemoteNoteRecord> = {}): RemoteNoteRecord {
  return {
    id: 'note-1',
    ownerId: 'user-1',
    title: 'Test note',
    content: 'Hello world',
    category: 'note',
    tags: ['#work'],
    isPinned: false,
    isArchived: false,
    isDeleted: false,
    clientCreatedAt: 1000,
    clientUpdatedAt: 2000,
    ...overrides,
  };
}

describe('syncMerge — sanitization & LWW conflict resolution', () => {
  it('sanitizes invalid cloud IDs and deduplicates/caps tags', () => {
    expect(sanitizeCloudId('note/with spaces$and.dots!')).toBe('note_with_spaces_and_dots_');
    expect(sanitizeCloudId('a'.repeat(200)).length).toBe(CLOUD_SCHEMA_LIMITS.ID_MAX);
    expect(sanitizeCloudId('')).toMatch(/^note_\d+$/);

    const tags = sanitizeTagsForCloud([
      '  #Work ',
      '#work',
      '',
      '   ',
      ...Array.from({ length: 40 }, (_, i) => `#t${i}_${'x'.repeat(80)}`),
    ]);
    expect(tags[0]).toBe('#Work');
    expect(tags.filter((t) => t.toLowerCase() === '#work')).toHaveLength(1);
    expect(tags).toHaveLength(CLOUD_SCHEMA_LIMITS.TAGS_MAX);
    expect(tags.every((t) => t.length <= CLOUD_SCHEMA_LIMITS.TAG_ITEM_MAX)).toBe(true);
  });

  it('falls back to safe defaults for invalid categories, timestamps, and oversized text', () => {
    const clean = sanitizeNoteDataForCloud(
      makeNote({
        category: 'invalid-cat' as Note['category'],
        createdAt: Number.NaN,
        updatedAt: -5,
        title: 'T'.repeat(500),
        content: 'C'.repeat(CLOUD_SCHEMA_LIMITS.CONTENT_MAX + 500),
      })
    );
    expect(clean.category).toBe('note');
    expect(clean.title).toHaveLength(CLOUD_SCHEMA_LIMITS.TITLE_MAX);
    expect(clean.content).toHaveLength(CLOUD_SCHEMA_LIMITS.CONTENT_MAX);
    expect(clean.clientCreatedAt).toBeGreaterThan(0);
    expect(clean.clientUpdatedAt).toBeGreaterThan(0);
  });

  it('produces identical fingerprints regardless of un-synced cached fields', () => {
    const a = makeNote({ cachedTotal: 100, lastParsedAt: 111 });
    const b = makeNote({ cachedTotal: 999, lastParsedAt: 999 });
    expect(computeNoteSyncFingerprint(a)).toBe(computeNoteSyncFingerprint(b));

    const c = makeNote({ title: 'Changed' });
    expect(computeNoteSyncFingerprint(a)).not.toBe(computeNoteSyncFingerprint(c));
  });

  it('uses serverUpdatedAtMs when it is newer than clientUpdatedAt', () => {
    const local = remoteRecordToLocalNote(
      makeRemote({ clientUpdatedAt: 2000, serverUpdatedAtMs: 5000 })
    );
    expect(local.updatedAt).toBe(5000);
  });

  it('skips push when local and remote fingerprints are identical', () => {
    const result = mergeLocalAndRemoteNotes(
      [makeNote({ id: 'same', updatedAt: 3000 })],
      [makeRemote({ id: 'same', clientUpdatedAt: 2500 })]
    );
    expect(result.mergedNotes).toHaveLength(1);
    expect(result.notesToPushCreate).toHaveLength(0);
    expect(result.notesToPushUpdate).toHaveLength(0);
    expect(result.pulledCount).toBe(0);
  });

  it('resolves offline local deletion vs remote edit correctly', () => {
    const result = mergeLocalAndRemoteNotes(
      [],
      [
        makeRemote({ id: 'keep-deleted', clientUpdatedAt: 2000 }),
        makeRemote({ id: 'resurrect-me', title: 'Edited later', clientUpdatedAt: 9000 }),
      ],
      {
        'keep-deleted': 5000,
        'resurrect-me': 5000,
      }
    );

    expect(result.noteIdsToTombstone).toEqual([{ id: 'keep-deleted', deletedAt: 5000 }]);
    expect(result.mergedNotes.map((n) => n.id)).toEqual(['resurrect-me']);
    expect(result.pulledCount).toBe(1);
  });

  it('respects remote tombstones unless local edit is strictly newer', () => {
    const result = mergeLocalAndRemoteNotes(
      [
        makeNote({ id: 'deleted-by-remote', updatedAt: 3000 }),
        makeNote({ id: 'edited-after-delete', title: 'Restored edit', updatedAt: 7000 }),
      ],
      [
        makeRemote({ id: 'deleted-by-remote', isDeleted: true, clientUpdatedAt: 4000 }),
        makeRemote({ id: 'edited-after-delete', isDeleted: true, clientUpdatedAt: 4000 }),
      ]
    );

    expect(result.deletedLocallyCount).toBe(1);
    expect(result.mergedNotes.map((n) => n.id)).toEqual(['edited-after-delete']);
  });

  it('pushes local-newer edits and sorts pinned notes before unpinned by updatedAt desc', () => {
    const result = mergeLocalAndRemoteNotes(
      [
        makeNote({ id: 'a', title: 'Local newer', updatedAt: 8000, isPinned: false }),
        makeNote({ id: 'b', title: 'Pinned older', updatedAt: 1000, isPinned: true }),
        makeNote({ id: 'c', title: 'Local only', updatedAt: 5000, isPinned: false }),
      ],
      [
        makeRemote({ id: 'a', title: 'Remote older', clientUpdatedAt: 3000 }),
        makeRemote({ id: 'b', title: 'Pinned older', isPinned: true, clientUpdatedAt: 1000 }),
      ]
    );

    expect(result.notesToPushUpdate.map((n) => n.id)).toEqual(['a']);
    expect(result.notesToPushCreate.map((n) => n.id)).toEqual(['c']);
    expect(result.mergedNotes.map((n) => n.id)).toEqual(['b', 'a', 'c']);
  });
});
