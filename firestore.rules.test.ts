import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  CLOUD_SCHEMA_LIMITS,
  computeNoteSyncFingerprint,
  mergeLocalAndRemoteNotes,
  RemoteNoteRecord,
  sanitizeCloudId,
  sanitizeNoteDataForCloud,
} from './src/utils/syncMerge';
import { Note } from './src/types';

describe('Firestore Security Rules & Blueprint Contract (Dirty Dozen Verification)', () => {
  const rulesText = fs.readFileSync(path.resolve(__dirname, 'firestore.rules'), 'utf8');
  const blueprint = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, 'firebase-blueprint.json'), 'utf8')
  );

  it('enforces default-deny catch-all, rules_version 2, and email_verified owner checks', () => {
    expect(rulesText).toContain("rules_version = '2';");
    expect(rulesText).toContain('match /{document=**}');
    expect(rulesText).toContain('allow read, write: if false;');
    expect(rulesText).toContain('request.auth.token.email_verified == true');
    expect(rulesText).toContain('hasValidParentUser(userId)');
    expect(rulesText).toContain('incoming().createdAt == request.time');
    expect(rulesText).toContain('incoming().updatedAt == request.time');
    expect(rulesText).toContain('existing().isDeleted == false');
  });

  it('secures every collection declared in firebase-blueprint.json with owner-bound list queries', () => {
    const paths = Object.keys(blueprint.firestore);
    expect(paths).toContain('/users/{userId}');
    expect(paths).toContain('/users/{userId}/notes/{noteId}');
    expect(paths).toContain('/users/{userId}/devices/{deviceId}');

    expect(rulesText).toContain('match /users/{userId}');
    expect(rulesText).toContain('allow list: if false;');
    expect(rulesText).toContain('match /notes/{noteId}');
    expect(rulesText).toContain('match /devices/{deviceId}');
    expect(rulesText).toContain('resource.data.ownerId == request.auth.uid');
    expect(rulesText).toContain('(resource == null || resource.data.ownerId == request.auth.uid)');
  });

  it('synchronizes blueprint maxLength constants verbatim with firestore.rules and client sanitizer', () => {
    const noteProps = blueprint.entities.SyncedNote.properties;
    expect(noteProps.title.maxLength).toBe(CLOUD_SCHEMA_LIMITS.TITLE_MAX);
    expect(noteProps.content.maxLength).toBe(CLOUD_SCHEMA_LIMITS.CONTENT_MAX);
    expect(rulesText).toContain(`data.title.size() <= ${noteProps.title.maxLength}`);
    expect(rulesText).toContain(`data.content.size() <= ${noteProps.content.maxLength}`);
    expect(rulesText).toContain('tags.size() <= 25');
    expect(rulesText).toContain('tags[0].size() <= 60');
  });

  it('sanitizes poisoned IDs, oversized titles/content, and unbounded tags before Firestore write', () => {
    const poisonedNote: Note = {
      id: 'bad..id$with/slashes!'.repeat(10),
      title: 'A'.repeat(600),
      content: 'B'.repeat(120000),
      createdAt: 1700000000000,
      updatedAt: 1700000001000,
      category: 'payment',
      tags: Array.from({ length: 40 }, (_, i) => `#tag_${i}_${'x'.repeat(80)}`),
    };

    const clean = sanitizeNoteDataForCloud(poisonedNote);
    expect(clean.id.length).toBeLessThanOrEqual(CLOUD_SCHEMA_LIMITS.ID_MAX);
    expect(CLOUD_SCHEMA_LIMITS.ID_REGEX.test(clean.id)).toBe(true);
    expect(clean.title.length).toBe(CLOUD_SCHEMA_LIMITS.TITLE_MAX);
    expect(clean.content.length).toBe(CLOUD_SCHEMA_LIMITS.CONTENT_MAX);
    expect(clean.tags.length).toBe(CLOUD_SCHEMA_LIMITS.TAGS_MAX);
    expect(clean.tags.every((t) => t.length <= CLOUD_SCHEMA_LIMITS.TAG_ITEM_MAX)).toBe(true);
    expect(sanitizeCloudId('')).toMatch(/^note_\d+$/);
  });

  it('merges local and remote notes cleanly with LWW conflict resolution and tombstone propagation', () => {
    const localNotes: Note[] = [
      {
        id: 'note-shared',
        title: 'Local older',
        content: 'Old content',
        createdAt: 1000,
        updatedAt: 2000,
        category: 'note',
        tags: ['#work'],
      },
      {
        id: 'note-local-only',
        title: 'Created offline',
        content: 'New local note',
        createdAt: 3000,
        updatedAt: 3500,
        category: 'shopping',
        tags: ['#shopping'],
      },
      {
        id: 'note-remote-deleted',
        title: 'Should disappear',
        content: 'Deleted on phone',
        createdAt: 1000,
        updatedAt: 1500,
        category: 'note',
        tags: [],
      },
    ];

    const remoteDocs: RemoteNoteRecord[] = [
      {
        id: 'note-shared',
        ownerId: 'u1',
        title: 'Remote newer',
        content: 'Updated on tablet',
        category: 'note',
        tags: ['#work'],
        isPinned: true,
        isArchived: false,
        isDeleted: false,
        clientCreatedAt: 1000,
        clientUpdatedAt: 5000,
      },
      {
        id: 'note-remote-only',
        ownerId: 'u1',
        title: 'Created on phone',
        content: 'Hello from phone',
        category: 'event',
        tags: ['#personal'],
        isPinned: false,
        isArchived: false,
        isDeleted: false,
        clientCreatedAt: 4000,
        clientUpdatedAt: 4500,
      },
      {
        id: 'note-remote-deleted',
        ownerId: 'u1',
        title: '',
        content: '',
        category: 'note',
        tags: [],
        isPinned: false,
        isArchived: false,
        isDeleted: true,
        clientCreatedAt: 1000,
        clientUpdatedAt: 4800,
      },
      {
        id: 'note-deleted-locally',
        ownerId: 'u1',
        title: 'Was on cloud',
        content: 'User deleted on laptop offline',
        category: 'note',
        tags: [],
        isPinned: false,
        isArchived: false,
        isDeleted: false,
        clientCreatedAt: 1000,
        clientUpdatedAt: 2000,
      },
    ];

    const result = mergeLocalAndRemoteNotes(localNotes, remoteDocs, {
      'note-deleted-locally': 6000,
    });

    expect(result.mergedNotes.map((n) => n.id)).toEqual([
      'note-shared',
      'note-remote-only',
      'note-local-only',
    ]);
    expect(result.mergedNotes[0].title).toBe('Remote newer');
    expect(result.notesToPushCreate.map((n) => n.id)).toEqual(['note-local-only']);
    expect(result.notesToPushUpdate).toEqual([]);
    expect(result.noteIdsToTombstone).toEqual([{ id: 'note-deleted-locally', deletedAt: 6000 }]);
    expect(result.pulledCount).toBe(2);
    expect(result.deletedLocallyCount).toBe(1);
    expect(computeNoteSyncFingerprint(result.mergedNotes[0])).toContain('Remote newer');
  });
});
