import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  ARCHIVED_BUDGETS_KEY,
  ARCHIVED_SHOPPING_KEY,
  INITIAL_NOTES,
  LAST_VERSION_KEY,
  PRE_UPDATE_BACKUP_KEY,
  SAFE_BACKUP_KEY,
  STORAGE_KEY,
  USER_INITIALIZED_KEY,
  ensurePreUpdateBackupAndMigrate,
  getGlobalAutoCalculate,
  getLiteMode,
  loadArchivedBudgets,
  loadArchivedShopping,
  loadNotes,
  saveArchivedBudgets,
  saveArchivedShopping,
  saveGlobalAutoCalculate,
  saveLiteMode,
  saveNotes,
} from './storage';
import type { Note } from '../types';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function makeNote(id: string, title: string, content = 'Test'): Note {
  return {
    id,
    title,
    content,
    createdAt: 1000,
    updatedAt: 2000,
    category: 'note',
    tags: [],
  };
}

describe('storage service — persistence, backups, recovery, and preferences', () => {
  const originalLocalStorage = globalThis.localStorage;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
      writable: true,
    });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(globalThis, 'localStorage', {
      value: originalLocalStorage,
      configurable: true,
      writable: true,
    });
  });

  it('initializes sample notes only on a brand-new install and marks user initialized', () => {
    const loaded = loadNotes();
    expect(loaded.length).toBe(INITIAL_NOTES.length);
    expect(localStorage.getItem(USER_INITIALIZED_KEY)).toBe('true');
    expect(localStorage.getItem(SAFE_BACKUP_KEY)).toBeTruthy();
  });

  it('never re-injects demo notes after an initialized user intentionally empties their list', () => {
    saveNotes([], true);
    expect(loadNotes()).toEqual([]);
  });

  it('recovers notes from safe backup when primary JSON is corrupted', () => {
    const userNotes = [makeNote('u1', 'Important user note', '100 + 200')];
    saveNotes(userNotes);
    localStorage.setItem(STORAGE_KEY, '{broken');

    const recovered = loadNotes();
    expect(recovered).toHaveLength(1);
    expect(recovered[0].id).toBe('u1');
    expect(recovered[0].title).toBe('Important user note');
  });

  it('migrates legacy storage keys into the primary STORAGE_KEY', () => {
    const legacyNotes = [makeNote('legacy-1', 'Legacy note')];
    localStorage.setItem('smart_notes_data', JSON.stringify(legacyNotes));

    const loaded = loadNotes();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].id).toBe('legacy-1');
    expect(localStorage.getItem(STORAGE_KEY)).toBeTruthy();
  });

  it('creates a pre-update snapshot when version changes without losing existing notes', () => {
    const userNotes = [makeNote('u-keep', 'Keep across update')];
    saveNotes(userNotes);
    localStorage.setItem(LAST_VERSION_KEY, '2.0.5');

    ensurePreUpdateBackupAndMigrate('2.0.6');
    const snap = JSON.parse(localStorage.getItem(PRE_UPDATE_BACKUP_KEY) || '{}');
    expect(snap.fromVersion).toBe('2.0.5');
    expect(snap.toVersion).toBe('2.0.6');
    expect(JSON.parse(snap.raw)[0].id).toBe('u-keep');
    expect(localStorage.getItem(LAST_VERSION_KEY)).toBe('2.0.6');
  });

  it('persists lite mode and global auto-calculate preferences', () => {
    expect(getGlobalAutoCalculate()).toBe(true);
    saveGlobalAutoCalculate(false);
    expect(getGlobalAutoCalculate()).toBe(false);

    expect(getLiteMode()).toBe(false);
    saveLiteMode(true);
    expect(getLiteMode()).toBe(true);
  });

  it('round-trips archived budgets and shopping trips while respecting initialized state', () => {
    localStorage.setItem(USER_INITIALIZED_KEY, 'true');
    expect(loadArchivedBudgets()).toEqual([]);
    expect(loadArchivedShopping()).toEqual([]);

    const budget = [
      {
        id: 'b1',
        year: 2026,
        month: 12,
        monthName: 'Декабрь 2026',
        closedAt: Date.now(),
        totalIncome: 1000,
        totalExpenses: 400,
        netBalance: 600,
        currency: 'руб',
        notesCount: 1,
        notesSnapshot: [],
      },
    ];
    saveArchivedBudgets(budget);
    expect(JSON.parse(localStorage.getItem(ARCHIVED_BUDGETS_KEY) || '[]')).toHaveLength(1);
    expect(loadArchivedBudgets()[0].id).toBe('b1');

    const trip = [
      {
        id: 's1',
        sourceNoteId: 'n1',
        title: 'Trip',
        completedAt: Date.now(),
        monthName: 'Декабрь 2026',
        itemsCount: 1,
        totalSpent: 150,
        currency: 'руб',
        items: [],
      },
    ];
    saveArchivedShopping(trip);
    expect(JSON.parse(localStorage.getItem(ARCHIVED_SHOPPING_KEY) || '[]')).toHaveLength(1);
    expect(loadArchivedShopping()[0].id).toBe('s1');
  });
});
