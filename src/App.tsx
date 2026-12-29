/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useRef, useCallback, Suspense, lazy } from 'react';
import type { User } from 'firebase/auth';
import { Note, SyncStatus, ArchivedBudgetMonth, ArchivedShoppingTrip, SecurityConfig, NoteCategory, EventCategory } from './types';
import { STARTER_SHOPPING_CONTENT, STARTER_TODO_CONTENT } from './utils/shoppingParser';
import {
  loadNotes,
  saveNotes,
  enrichNoteMetadata,
  forceRecalculateAllNotes,
  loadArchivedBudgets,
  saveArchivedBudgets,
  loadArchivedShopping,
  saveArchivedShopping,
  restoreNotesFromIndexedDBIfEmpty,
  getGlobalAutoCalculate,
  saveGlobalAutoCalculate,
  getLiteMode,
  saveLiteMode,
  ensurePreUpdateBackupAndMigrate,
} from './services/storage';
import {
  loadSecurityConfig,
  saveSecurityConfig,
  isAutoLockExpired,
} from './services/security';
import {
  isFirebaseProvisioned,
  getAutoSyncEnabled,
  setAutoSyncEnabled,
  getCurrentDeviceId,
  setCurrentDeviceLabel,
  signInWithGoogle,
  signOutUser,
  subscribeToAuthState,
  subscribeToUserCloudNotes,
  queueAutoSyncNote,
  syncNoteDeletionToCloud,
  recordPendingLocalDeletion,
  performManualFullSync,
  updateUserAutoSyncPreference,
  upsertCurrentDevice,
  fetchConnectedDevices,
  removeConnectedDevice,
} from './services/firebase';
import { mergeLocalAndRemoteNotes, sanitizeCloudId } from './utils/syncMerge';
import {
  sendPushNotification,
  subscribeToInAppAlerts,
  InAppAlert,
} from './services/notifications';
import { extractSmartTagsLocally } from './services/aiTagging';
import {
  syncWidgetFromNotes,
  scheduleNativeAlarm,
  cancelNativeAlarm,
  nativeHaptic,
  getPendingNativeSharedContent,
  getPendingNativeAction,
  saveNativeBackup,
} from './services/nativeBridge';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { useSwipeBack } from './hooks/useSwipeBack';
import { Header } from './components/Header';
import { BottomNav } from './components/BottomNav';
import { VirtualizedNotesGrid } from './components/VirtualizedNotesGrid';
import { LockScreen } from './components/LockScreen';
import { CalendarMonthWidget } from './components/CalendarMonthWidget';
import type { NoteTemplate } from './components/QuickTemplatesModal';
import { detectCountryFromTimezone } from './services/countryDetect';
import { TimezoneMode, getSavedTimezoneMode, saveTimezoneMode, getActiveTodayDateStr } from './services/timezone';
import { APP_VERSION } from './version';

const NoteEditor = lazy(() =>
  import('./components/NoteEditor').then((m) => ({ default: m.NoteEditor }))
);
const ShoppingView = lazy(() =>
  import('./components/ShoppingView').then((m) => ({ default: m.ShoppingView }))
);
const CalculatorView = lazy(() =>
  import('./components/CalculatorView').then((m) => ({ default: m.CalculatorView }))
);
const EventsView = lazy(() =>
  import('./components/EventsView').then((m) => ({ default: m.EventsView }))
);
const ArchiveView = lazy(() =>
  import('./components/ArchiveView').then((m) => ({ default: m.ArchiveView }))
);
const SecuritySettingsModal = lazy(() =>
  import('./components/SecuritySettingsModal').then((m) => ({ default: m.SecuritySettingsModal }))
);
const SyncAndGitHubModal = lazy(() =>
  import('./components/SyncAndGitHubModal').then((m) => ({ default: m.SyncAndGitHubModal }))
);
const ChangelogModal = lazy(() =>
  import('./components/ChangelogModal').then((m) => ({ default: m.ChangelogModal }))
);
const QuickTemplatesModal = lazy(() =>
  import('./components/QuickTemplatesModal').then((m) => ({ default: m.QuickTemplatesModal }))
);
const ShareNoteModal = lazy(() =>
  import('./components/ShareNoteModal').then((m) => ({ default: m.ShareNoteModal }))
);
const AboutView = lazy(() =>
  import('./components/AboutView').then((m) => ({ default: m.AboutView }))
);
const AppSettingsModal = lazy(() =>
  import('./components/AppSettingsModal').then((m) => ({ default: m.AppSettingsModal }))
);
import { checkAndApplyAppUpdate } from './services/appUpdater';
import { extractShoppingItems } from './utils/shoppingParser';
import {
  Plus,
  Search,
  Pin,
  FileText,
  Calculator,
  ShoppingCart,
  Calendar,
  Sparkles,
  WifiOff,
  Archive,
  Bell,
  X,
  Tag,
} from 'lucide-react';

export default function App() {
  const [notes, setNotes] = useState<Note[]>(() => {
    ensurePreUpdateBackupAndMigrate(APP_VERSION);
    return loadNotes();
  });
  const [sharingNote, setSharingNote] = useState<Note | null>(null);
  const [archivedBudgets, setArchivedBudgets] = useState<ArchivedBudgetMonth[]>(() =>
    loadArchivedBudgets()
  );
  const [archivedShopping, setArchivedShopping] = useState<ArchivedShoppingTrip[]>(() =>
    loadArchivedShopping()
  );
  const [inAppAlert, setInAppAlert] = useState<InAppAlert | null>(null);

  const [activeTab, setActiveTab] = useState<'notes' | 'shopping' | 'events' | 'calc' | 'sync' | 'archive' | 'about'>('notes');
  const [activeCategoryFilter, setActiveCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedNote, setSelectedNote] = useState<Note | null>(null);
  const [shoppingTargetNote, setShoppingTargetNote] = useState<Note | null>(null);
  const [isChangelogOpen, setIsChangelogOpen] = useState<boolean>(false);
  const [isTemplatesOpen, setIsTemplatesOpen] = useState<boolean>(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [timezoneMode, setTimezoneMode] = useState<TimezoneMode>(() => getSavedTimezoneMode());
  const [globalAutoCalculate, setGlobalAutoCalculate] = useState<boolean>(() => getGlobalAutoCalculate());
  const hasCompletedIdbRecoveryRef = useRef<boolean>(false);
  const mainScrollRef = useRef<HTMLDivElement>(null);

  // Initialize Lite Mode class and listen for DB migration rollback warnings (R-INFRA-01, R-INFRA-05)
  useEffect(() => {
    saveLiteMode(getLiteMode());
    const handleMigrationError = (ev: Event) => {
      const detail = (ev as CustomEvent<{ error?: string }>).detail;
      setInAppAlert({
        id: `migration-err-${Date.now()}`,
        title: 'Откат миграции данных',
        body:
          detail?.error ||
          'Обнаружена ошибка обновления схемы базы данных. Данные автоматически восстановлены из резервной копии.',
        noteId: '',
        category: 'note',
        timestamp: Date.now(),
      });
    };
    window.addEventListener('notebook_migration_error', handleMigrationError);
    return () => window.removeEventListener('notebook_migration_error', handleMigrationError);
  }, []);

  // Automatically check for new GitHub releases shortly after launch when online
  useEffect(() => {
    const timer = setTimeout(() => {
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        void checkAndApplyAppUpdate({ silent: true });
      }
    }, 2500);
    return () => clearTimeout(timer);
  }, []);

  const handleGlobalAutoCalculateChange = (enabled: boolean) => {
    nativeHaptic('light');
    saveGlobalAutoCalculate(enabled);
    setGlobalAutoCalculate(enabled);
    setNotes((prev) => prev.map((n) => enrichNoteMetadata(n, enabled)));
    setSelectedNote((prev) => (prev ? enrichNoteMetadata(prev, enabled) : null));
  };

  const handleForceRecalculateAll = () => {
    nativeHaptic('light');
    setNotes((prev) => {
      const recalculated = forceRecalculateAllNotes(prev, globalAutoCalculate);
      saveNotes(recalculated);
      return recalculated;
    });
    setSelectedNote((prev) => (prev ? enrichNoteMetadata(prev, globalAutoCalculate, true) : null));
  };

  const handleImportIcsEvents = (importedEvents: Note[]) => {
    if (importedEvents.length === 0) return;
    nativeHaptic('success');
    const enriched = importedEvents.map((ev) => enrichNoteMetadata(ev, globalAutoCalculate));
    setNotes((prev) => {
      const next = [...enriched, ...prev];
      saveNotes(next);
      return next;
    });
  };
  const [showHomeCalendarWidget, setShowHomeCalendarWidget] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('notebook_show_home_calendar');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const toggleHomeCalendarWidget = () => {
    setShowHomeCalendarWidget((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('notebook_show_home_calendar', String(next));
      } catch {}
      return next;
    });
  };
  const activeHolidayCountry = useMemo(() => {
    try {
      const mode = localStorage.getItem('notebook_holiday_mode');
      if (mode === 'current_location') return detectCountryFromTimezone();
      if (mode === 'manual_select') return localStorage.getItem('notebook_holiday_country') || 'RU';
    } catch {}
    return 'RU';
  }, [activeTab]);

  // Listen for timezone changes dispatched from settings or subcomponents
  useEffect(() => {
    const handleTzChange = (e: Event) => {
      const customEvent = e as CustomEvent<{ mode: TimezoneMode }>;
      if (customEvent.detail?.mode) {
        setTimezoneMode(customEvent.detail.mode);
      } else {
        setTimezoneMode(getSavedTimezoneMode());
      }
    };
    window.addEventListener('notebook_timezone_changed', handleTzChange);
    return () => window.removeEventListener('notebook_timezone_changed', handleTzChange);
  }, []);

  // Local Passcode & Biometric Security
  const [securityConfig, setSecurityConfig] = useState<SecurityConfig>(() => loadSecurityConfig());
  const [isUnlocked, setIsUnlocked] = useState<boolean>(false);
  const [lastUnlockedAt, setLastUnlockedAt] = useState<number>(0);
  const [isSecurityModalOpen, setIsSecurityModalOpen] = useState<boolean>(false);
  const [pendingNoteToOpen, setPendingNoteToOpen] = useState<Note | null>(null);
  const [isLockScreenOpenForNote, setIsLockScreenOpenForNote] = useState<boolean>(false);

  // Check if a category is configured as protected
  const isCategoryProtected = (cat: string) => {
    if (!securityConfig.isPasscodeSet) return false;
    if (cat === 'calc' || cat === 'payment' || cat === 'budget') return securityConfig.protectFinance;
    if (cat === 'shopping') return securityConfig.protectShopping;
    if (cat === 'archive') return securityConfig.protectArchive;
    return false;
  };

  // Check if a category or tab is currently locked
  const isSectionLocked = (cat: string) => {
    if (!isCategoryProtected(cat)) return false;
    if (!isUnlocked) return true;
    if (isAutoLockExpired(lastUnlockedAt, securityConfig.autoLockMinutes)) {
      return true;
    }
    return false;
  };

  // Auto-lock when tab is hidden or timeout expires
  useEffect(() => {
    const handleVisibilityOrBlur = () => {
      if (!securityConfig.isPasscodeSet) return;
      if (document.visibilityState === 'hidden') {
        if (securityConfig.autoLockMinutes === 0) {
          setIsUnlocked(false);
        }
      } else if (document.visibilityState === 'visible') {
        if (isAutoLockExpired(lastUnlockedAt, securityConfig.autoLockMinutes)) {
          setIsUnlocked(false);
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrBlur);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrBlur);
    };
  }, [securityConfig, lastUnlockedAt]);

  const handleUnlockSuccess = () => {
    setIsUnlocked(true);
    setLastUnlockedAt(Date.now());
    if (pendingNoteToOpen) {
      setSelectedNote(pendingNoteToOpen);
      setPendingNoteToOpen(null);
    }
    setIsLockScreenOpenForNote(false);
  };

  const handleLockNow = () => {
    setIsUnlocked(false);
    setLastUnlockedAt(0);
  };

  const isOnline = useOnlineStatus();
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [autoSyncEnabled, setAutoSyncEnabledState] = useState<boolean>(() => getAutoSyncEnabled());
  const autoSyncEnabledRef = useRef<boolean>(autoSyncEnabled);
  autoSyncEnabledRef.current = autoSyncEnabled;
  const notesRef = useRef<Note[]>(notes);
  notesRef.current = notes;
  const globalAutoCalculateRef = useRef<boolean>(globalAutoCalculate);
  globalAutoCalculateRef.current = globalAutoCalculate;
  const isManualSyncRunningRef = useRef<boolean>(false);

  const [syncStatus, setSyncStatus] = useState<SyncStatus>({
    isConfigured: isFirebaseProvisioned(),
    isConnected: false,
    lastSyncedAt: 0,
    syncMethod: 'local',
    authReady: false,
    userUid: null,
    userEmail: null,
    userDisplayName: null,
    userPhotoUrl: null,
    autoSyncEnabled: getAutoSyncEnabled(),
    isSyncing: false,
    pendingChangesCount: 0,
    lastSyncSummary: null,
    lastSyncError: null,
    connectedDevices: [],
    currentDeviceId: getCurrentDeviceId(),
  });

  const formatSyncErrorMessage = useCallback((err: unknown): string => {
    const raw = err instanceof Error ? err.message : String(err);
    if (raw.includes('Quota exceeded')) {
      return 'Достигнут дневной лимит бесплатной квоты облачной базы данных. Квота сбросится завтра (00:00 Pacific).';
    }
    if (raw.includes('popup-closed-by-user') || raw.includes('cancelled-popup-request')) {
      return 'Окно входа Google было закрыто до завершения авторизации.';
    }
    if (raw.includes('network-request-failed') || raw.includes('client is offline')) {
      return 'Нет подключения к сети. Проверьте интернет и повторите попытку.';
    }
    try {
      const parsed = JSON.parse(raw);
      if (parsed?.error) {
        return `Ошибка облачной синхронизации (${parsed.operationType || 'sync'}): ${parsed.error}`;
      }
    } catch {
      // ignore non-JSON errors
    }
    return `Ошибка синхронизации: ${raw}`;
  }, []);

  const syncNoteChange = useCallback(
    (note: Note) => {
      if (!firebaseUser) return;
      if (autoSyncEnabled && isOnline) {
        queueAutoSyncNote(
          firebaseUser,
          note,
          () => {
            setSyncStatus((prev) => ({
              ...prev,
              isConnected: true,
              lastSyncedAt: Date.now(),
              lastSyncError: null,
              lastSyncSummary: 'Автосинхронизация выполнена',
            }));
          },
          (err) => {
            setSyncStatus((prev) => ({
              ...prev,
              lastSyncError: formatSyncErrorMessage(err),
            }));
          }
        );
      } else {
        setSyncStatus((prev) => ({
          ...prev,
          pendingChangesCount: (prev.pendingChangesCount || 0) + 1,
        }));
      }
    },
    [firebaseUser, autoSyncEnabled, isOnline, formatSyncErrorMessage]
  );

  const syncNoteDelete = useCallback(
    (noteId: string) => {
      const deletedAt = Date.now();
      recordPendingLocalDeletion(noteId, deletedAt);
      if (!firebaseUser) return;
      if (autoSyncEnabled && isOnline) {
        syncNoteDeletionToCloud(firebaseUser, noteId, deletedAt)
          .then(() => {
            setSyncStatus((prev) => ({
              ...prev,
              isConnected: true,
              lastSyncedAt: Date.now(),
              lastSyncError: null,
            }));
          })
          .catch((err) => {
            setSyncStatus((prev) => ({
              ...prev,
              lastSyncError: formatSyncErrorMessage(err),
            }));
          });
      } else {
        setSyncStatus((prev) => ({
          ...prev,
          pendingChangesCount: (prev.pendingChangesCount || 0) + 1,
        }));
      }
    },
    [firebaseUser, autoSyncEnabled, isOnline, formatSyncErrorMessage]
  );

  const runManualSyncForUser = useCallback(
    async (user: User, modeOverride?: 'auto' | 'manual') => {
      if (isManualSyncRunningRef.current) return;
      isManualSyncRunningRef.current = true;
      const effectiveMode = modeOverride ?? (autoSyncEnabledRef.current ? 'auto' : 'manual');

      setSyncStatus((prev) => ({
        ...prev,
        isSyncing: true,
        lastSyncError: null,
      }));

      try {
        const report = await performManualFullSync(user, notesRef.current, effectiveMode);
        const enrichedMerged = report.mergedNotes.map((n) =>
          enrichNoteMetadata(n, globalAutoCalculateRef.current)
        );
        setNotes(enrichedMerged);
        setSelectedNote((prevSel) => {
          if (!prevSel) return null;
          const updatedSel = enrichedMerged.find((n) => n.id === prevSel.id);
          return updatedSel || null;
        });

        const summaryParts: string[] = [];
        if (report.pushedCount > 0) summaryParts.push(`отправлено: ${report.pushedCount}`);
        if (report.pulledCount > 0) summaryParts.push(`получено: ${report.pulledCount}`);
        if (report.deletedCount > 0) summaryParts.push(`удалено: ${report.deletedCount}`);
        const summary =
          summaryParts.length > 0 ? `Готово (${summaryParts.join(', ')})` : 'Все устройства актуальны';

        setSyncStatus((prev) => ({
          ...prev,
          isConfigured: true,
          isConnected: true,
          syncMethod: 'firebase',
          isSyncing: false,
          pendingChangesCount: 0,
          lastSyncedAt: report.syncedAt,
          lastSyncSummary: summary,
          lastSyncError: null,
          connectedDevices: report.devices,
        }));
      } catch (err) {
        setSyncStatus((prev) => ({
          ...prev,
          isSyncing: false,
          lastSyncError: formatSyncErrorMessage(err),
        }));
      } finally {
        isManualSyncRunningRef.current = false;
      }
    },
    [formatSyncErrorMessage]
  );

  const handleManualSync = useCallback(async () => {
    if (!firebaseUser) {
      setActiveTab('sync');
      return;
    }
    nativeHaptic('light');
    await runManualSyncForUser(firebaseUser);
  }, [firebaseUser, runManualSyncForUser]);

  const handleSignInGoogle = useCallback(async () => {
    setSyncStatus((prev) => ({ ...prev, lastSyncError: null }));
    try {
      await signInWithGoogle();
    } catch (err) {
      setSyncStatus((prev) => ({
        ...prev,
        lastSyncError: formatSyncErrorMessage(err),
      }));
    }
  }, [formatSyncErrorMessage]);

  const handleSignOut = useCallback(async () => {
    try {
      await signOutUser();
    } catch (err) {
      setSyncStatus((prev) => ({
        ...prev,
        lastSyncError: formatSyncErrorMessage(err),
      }));
    }
  }, [formatSyncErrorMessage]);

  const handleToggleAutoSync = useCallback(
    async (enabled: boolean) => {
      nativeHaptic('light');
      setAutoSyncEnabled(enabled);
      setAutoSyncEnabledState(enabled);
      setSyncStatus((prev) => ({
        ...prev,
        autoSyncEnabled: enabled,
        lastSyncError: null,
      }));
      if (firebaseUser && isOnline) {
        try {
          await updateUserAutoSyncPreference(firebaseUser, enabled);
          await upsertCurrentDevice(firebaseUser, enabled ? 'auto' : 'manual');
          const devices = await fetchConnectedDevices(firebaseUser.uid);
          setSyncStatus((prev) => ({ ...prev, connectedDevices: devices }));
          if (enabled) {
            await runManualSyncForUser(firebaseUser, 'auto');
          }
        } catch (err) {
          setSyncStatus((prev) => ({
            ...prev,
            lastSyncError: formatSyncErrorMessage(err),
          }));
        }
      }
    },
    [firebaseUser, isOnline, runManualSyncForUser, formatSyncErrorMessage]
  );

  const handleRenameDevice = useCallback(
    async (newLabel: string) => {
      setCurrentDeviceLabel(newLabel);
      if (firebaseUser && isOnline) {
        try {
          await upsertCurrentDevice(firebaseUser, autoSyncEnabled ? 'auto' : 'manual');
          const devices = await fetchConnectedDevices(firebaseUser.uid);
          setSyncStatus((prev) => ({ ...prev, connectedDevices: devices }));
        } catch (err) {
          setSyncStatus((prev) => ({
            ...prev,
            lastSyncError: formatSyncErrorMessage(err),
          }));
        }
      }
    },
    [firebaseUser, isOnline, autoSyncEnabled, formatSyncErrorMessage]
  );

  const handleRemoveDevice = useCallback(
    async (deviceId: string) => {
      if (!firebaseUser || !isOnline) return;
      try {
        await removeConnectedDevice(firebaseUser.uid, deviceId);
        const devices = await fetchConnectedDevices(firebaseUser.uid);
        setSyncStatus((prev) => ({ ...prev, connectedDevices: devices }));
      } catch (err) {
        setSyncStatus((prev) => ({
          ...prev,
          lastSyncError: formatSyncErrorMessage(err),
        }));
      }
    },
    [firebaseUser, isOnline, formatSyncErrorMessage]
  );

  // Auto-restore user notes from IndexedDB if localStorage was cleared during app update
  useEffect(() => {
    restoreNotesFromIndexedDBIfEmpty().then((recovered) => {
      hasCompletedIdbRecoveryRef.current = true;
      if (recovered && recovered.length > 0) {
        const autoCalc = getGlobalAutoCalculate();
        setNotes((prevNotes) => {
          if (prevNotes.length === 0) {
            return recovered.map((n) => enrichNoteMetadata(n, autoCalc));
          }
          return prevNotes;
        });
      }
    });
  }, []);

  // Save notes locally whenever they change & sync with Android Home Screen Widget
  useEffect(() => {
    saveNotes(notes, hasCompletedIdbRecoveryRef.current);
    syncWidgetFromNotes(notes);
  }, [notes]);

  // Save archived budgets locally
  useEffect(() => {
    saveArchivedBudgets(archivedBudgets);
  }, [archivedBudgets]);

  // Save archived shopping locally
  useEffect(() => {
    saveArchivedShopping(archivedShopping);
  }, [archivedShopping]);

  // Listen to in-app notification alerts
  useEffect(() => {
    const unsub = subscribeToInAppAlerts((alert) => {
      setInAppAlert(alert);
    });
    return () => unsub();
  }, []);

  // Step 3: Handle native Android launcher shortcuts and incoming shared content (ACTION_SEND)
  useEffect(() => {
    const handleSharedText = (title: string, text: string) => {
      if (!text || !text.trim()) return;
      nativeHaptic('success');

      const isShopping = text.includes('- [ ]') || /купить|список покупок|магазин/i.test(title + ' ' + text);
      const category: NoteCategory = isShopping ? 'shopping' : 'note';

      const newNote: Note = {
        id: `note-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        title: title.trim() || (isShopping ? '🛒 Список из приложения' : '📝 Принятая заметка'),
        content: text.trim(),
        createdAt: Date.now(),
        updatedAt: Date.now(),
        category,
        paperStyle: 'grid',
        isPinned: true,
        tags: extractSmartTagsLocally(title, text, category),
      };

      const enriched = enrichNoteMetadata(newNote, getGlobalAutoCalculate());
      setNotes((prev) => [enriched, ...prev]);
      setSelectedNote(enriched);
      setActiveTab('notes');
      syncNoteChange(enriched);
    };

    const handleNativeAction = (action: string) => {
      if (!action) return;
      nativeHaptic('medium');
      if (action === 'new-note') {
        handleCreateNewNote('note');
      } else if (action === 'shopping') {
        setActiveTab('shopping');
      } else if (action === 'calc') {
        setActiveTab('calc');
      } else if (action === 'event') {
        handleCreateNewNote('event');
      } else if (action === 'events') {
        setSelectedNote(null);
        setActiveTab('events');
      }
    };

    // 1. Check if app was started with pending shared content or shortcut
    const pendingShare = getPendingNativeSharedContent();
    if (pendingShare && pendingShare.text) {
      handleSharedText(pendingShare.title, pendingShare.text);
    }

    const pendingAct = getPendingNativeAction();
    if (pendingAct) {
      handleNativeAction(pendingAct);
    }

    // 2. Set global window callbacks for runtime events (when app is already running in background)
    window.onNativeSharedContent = (title: string, text: string) => {
      handleSharedText(title, text);
    };

    window.onNativeAction = (action: string) => {
      handleNativeAction(action);
    };

    return () => {
      delete window.onNativeSharedContent;
      delete window.onNativeAction;
    };
  }, [syncNoteChange]);

  // Periodic Reminder / Push Notification Dispatcher
  useEffect(() => {
    const checkReminders = () => {
      const now = Date.now();
      let updatedAny = false;

      setNotes((prevNotes) => {
        const nextNotes = prevNotes.map((n) => {
          if (!n.reminderEnabled || n.reminderTriggered) return n;

          let shouldTrigger = false;
          let reminderTime = 0;

          if (n.reminderDateTime) {
            const t = new Date(n.reminderDateTime).getTime();
            if (!isNaN(t) && now >= t) {
              shouldTrigger = true;
              reminderTime = t;
            }
          } else if (n.category === 'event' && n.eventDate && n.eventTime) {
            const t = new Date(`${n.eventDate}T${n.eventTime}`).getTime();
            if (!isNaN(t) && now >= t) {
              shouldTrigger = true;
              reminderTime = t;
            }
          }

          // Trigger if due and not more than 24 hours in the past
          if (shouldTrigger && now - reminderTime < 24 * 60 * 60 * 1000) {
            updatedAny = true;
            const title =
              n.category === 'shopping'
                ? `🛒 Напоминание о покупках: ${n.title || 'Список товаров'}`
                : `📅 Событие наступило: ${n.title || 'Событие в тетради'}`;
            const body =
              n.content.trim().slice(0, 100) ||
              (n.category === 'shopping'
                ? 'Пора проверить список покупок в NotebookSmart'
                : 'Время запланированного мероприятия');

            sendPushNotification(title, {
              body,
              noteId: n.id,
              category: (n.category === 'shopping' || n.category === 'event' ? n.category : 'note'),
            });

            return {
              ...n,
              reminderTriggered: true,
            };
          }

          return n;
        });

        return updatedAny ? nextNotes : prevNotes;
      });
    };

    checkReminders();
    const intervalId = setInterval(checkReminders, 12000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkReminders();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  // Firebase Auth state listener & initial full sync on sign-in
  useEffect(() => {
    const unsub = subscribeToAuthState((user) => {
      setFirebaseUser(user);
      setAuthReady(true);

      if (!user) {
        setSyncStatus((prev) => ({
          ...prev,
          authReady: true,
          isConnected: false,
          syncMethod: 'local',
          userUid: null,
          userEmail: null,
          userDisplayName: null,
          userPhotoUrl: null,
          isSyncing: false,
          pendingChangesCount: 0,
          lastSyncSummary: null,
          connectedDevices: [],
        }));
        return;
      }

      setSyncStatus((prev) => ({
        ...prev,
        authReady: true,
        isConfigured: true,
        syncMethod: 'firebase',
        userUid: user.uid,
        userEmail: user.email,
        userDisplayName: user.displayName,
        userPhotoUrl: user.photoURL,
        lastSyncError: null,
      }));

      // Reconcile local & cloud notes immediately upon login
      void runManualSyncForUser(user);
    });

    return () => unsub();
  }, [runManualSyncForUser]);

  // Real-time Automatic Sync listener (strictly gated on authReady, signed-in user, autoSyncEnabled, and online)
  const activeUid = firebaseUser?.uid ?? null;
  useEffect(() => {
    if (!authReady || !firebaseUser || !activeUid || !autoSyncEnabled || !isOnline) {
      return;
    }

    const unsub = subscribeToUserCloudNotes(
      firebaseUser,
      (remoteRecords) => {
        setNotes((prevNotes) => {
          const mergeRes = mergeLocalAndRemoteNotes(prevNotes, remoteRecords, {});
          if (mergeRes.pulledCount === 0 && mergeRes.deletedLocallyCount === 0) {
            return prevNotes;
          }
          const enriched = mergeRes.mergedNotes.map((n) =>
            enrichNoteMetadata(n, globalAutoCalculateRef.current)
          );
          setSelectedNote((prevSel) => {
            if (!prevSel) return null;
            const match = enriched.find((n) => n.id === prevSel.id);
            if (!match) return null;
            return match.updatedAt > prevSel.updatedAt ? match : prevSel;
          });
          return enriched;
        });

        setSyncStatus((prev) => ({
          ...prev,
          isConnected: true,
          isConfigured: true,
          syncMethod: 'firebase',
          lastSyncedAt: Date.now(),
          lastSyncError: null,
        }));
      },
      (err) => {
        setSyncStatus((prev) => ({
          ...prev,
          isConnected: false,
          lastSyncError: formatSyncErrorMessage(err),
        }));
      }
    );

    return () => unsub();
  }, [authReady, firebaseUser, activeUid, autoSyncEnabled, isOnline, formatSyncErrorMessage]);

  // Count pending shopping items (shopping notes only so to-do lists don't inflate the cart badge)
  const pendingShoppingCount = useMemo(() => {
    let pending = 0;
    notes.forEach((n) => {
      if (n.category !== 'shopping') return;
      const items = extractShoppingItems(n.content);
      pending += items.filter((i) => !i.isCompleted).length;
    });
    return pending;
  }, [notes]);

  // Count upcoming events
  const upcomingEventsCount = useMemo(() => {
    return notes.filter((n) => n.category === 'event' && !n.isEventDone).length;
  }, [notes]);

  // Filter notes
  const filteredNotes = useMemo(() => {
    return notes.filter((n) => {
      // Archive filter behavior
      if (activeCategoryFilter !== 'archive' && n.isArchived) {
        return false;
      }
      if (activeCategoryFilter === 'archive' && !n.isArchived) {
        return false;
      }

      // Category filter
      if (activeCategoryFilter !== 'all' && activeCategoryFilter !== 'archive') {
        if (activeCategoryFilter === 'calc') {
          const hasAnyCalc =
            globalAutoCalculate &&
            ((n.cachedTotal || 0) !== 0 ||
              (n.cachedIncome || 0) > 0 ||
              (n.cachedExpenses || 0) > 0 ||
              (n.cachedPieces || 0) > 0 ||
              n.category === 'payment' ||
              n.category === 'calculation' ||
              n.category === 'budget');
          if (!hasAnyCalc) return false;
        } else if (activeCategoryFilter === 'note') {
          if (n.category !== 'note' && n.category !== 'general') return false;
        } else if (activeCategoryFilter === 'shopping') {
          if (n.category !== 'shopping' && (n.shoppingItemsCount || 0) === 0) return false;
        } else if (activeCategoryFilter === 'event') {
          if (n.category !== 'event') return false;
        } else if (n.category !== activeCategoryFilter) {
          return false;
        }
      }
      // Search query filter
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesTitle = n.title.toLowerCase().includes(q);
        const matchesContent = n.content.toLowerCase().includes(q);
        const matchesTags = n.tags?.some((t) => t.toLowerCase().includes(q));
        if (!matchesTitle && !matchesContent && !matchesTags) {
          return false;
        }
      }
      return true;
    });
  }, [notes, activeCategoryFilter, searchQuery, globalAutoCalculate]);

  // Haptic feedback (Native Android Vibrator with browser fallback)
  const triggerHaptic = (style: 'light' | 'medium' | 'heavy' = 'light') => {
    nativeHaptic(style);
  };

  // Handlers
  const handleCreateNewNote = (
    category: NoteCategory = 'note',
    defaultTitle?: string,
    eventDate?: string,
    eventTime?: string,
    eventCategory?: EventCategory,
    initialContentOverride?: string
  ) => {
    triggerHaptic();
    const initialContent =
      initialContentOverride !== undefined
        ? initialContentOverride
        : category === 'shopping'
        ? STARTER_SHOPPING_CONTENT
        : category === 'event'
        ? `План события:\n14:00 — Встреча\nКофе-брейк: 350 * 3\nПодготовить материалы`
        : category === 'payment'
        ? `Учет финансов в тетрадке:\n\n=== Доходы ===\n+ Зарплата: 95 000 руб\n+ Премия: 15 000\n\n=== Расходы ===\n- Аренда квартиры: 35 000 руб\n- Продукты: 18 500\n- Коммуналка: 4 500\n\nОстаток в итоге:`
        : '';

    const initialTags = initialContent
      ? extractSmartTagsLocally(defaultTitle || '', initialContent, category)
      : [];

    const resolvedEventDate =
      eventDate || (category === 'event' ? getActiveTodayDateStr(timezoneMode) : undefined);
    const resolvedEventTime = eventTime || (category === 'event' ? '14:00' : undefined);

    const newNote: Note = {
      id: `note-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      title: defaultTitle || '',
      content: initialContent,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      category,
      eventDate: resolvedEventDate,
      eventTime: resolvedEventTime,
      eventCategory: eventCategory || (category === 'event' ? 'meeting' : undefined),
      isEventDone: false,
      reminderEnabled: category === 'event',
      reminderDateTime:
        category === 'event' && resolvedEventDate && resolvedEventTime
          ? `${resolvedEventDate}T${resolvedEventTime}`
          : undefined,
      paperStyle: 'grid',
      color:
        category === 'note'
          ? '#3b82f6'
          : category === 'shopping'
          ? '#10b981'
          : category === 'event'
          ? '#8b5cf6'
          : '#6366f1',
      isPinned: false,
      tags: initialTags,
    };

    const enriched = enrichNoteMetadata(newNote, globalAutoCalculate);
    setNotes((prev) => [enriched, ...prev]);
    setSelectedNote(enriched);
    syncNoteChange(enriched);
    if (enriched.reminderEnabled && enriched.reminderDateTime) {
      const triggerTime = new Date(enriched.reminderDateTime).getTime();
      if (triggerTime > Date.now()) {
        scheduleNativeAlarm(
          enriched.id,
          `📅 Событие: ${enriched.title || 'Событие в тетради'}`,
          enriched.content.trim().slice(0, 100) || 'Время запланированного мероприятия',
          triggerTime,
          enriched.category
        );
      }
    }
    setAutoStartDictation(false);
  };

  const [autoStartDictation, setAutoStartDictation] = useState<boolean>(false);

  const handleCreateVoiceNote = (
    dictatedTitle = '',
    dictatedContent = '',
    startImmediately = true
  ) => {
    triggerHaptic();
    const localTags = dictatedContent
      ? extractSmartTagsLocally(dictatedTitle, dictatedContent, 'note')
      : [];
    const mergedTags = Array.from(new Set(['#диктовка', ...localTags]));
    const newNote: Note = {
      id: `note-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      title: dictatedTitle,
      content: dictatedContent,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      category: 'note',
      paperStyle: 'grid',
      color: '#3b82f6',
      isPinned: false,
      tags: mergedTags,
    };
    const enriched = enrichNoteMetadata(newNote, globalAutoCalculate);
    setNotes((prev) => [enriched, ...prev]);
    setAutoStartDictation(startImmediately);
    setSelectedNote(enriched);
    syncNoteChange(enriched);
  };

  const handleApplyTemplate = (tpl: NoteTemplate) => {
    triggerHaptic();
    const templateTags = extractSmartTagsLocally(tpl.title, tpl.content, tpl.category);
    const newNote: Note = {
      id: `note-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      title: tpl.title,
      content: tpl.content,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      category: tpl.category,
      paperStyle: tpl.paperStyle,
      isPinned: false,
      tags: templateTags.length > 0 ? templateTags : [tpl.category === 'payment' ? '#finances' : tpl.category === 'shopping' ? '#shopping' : '#personal'],
    };
    const enriched = enrichNoteMetadata(newNote, globalAutoCalculate);
    setNotes((prev) => [enriched, ...prev]);
    setSelectedNote(enriched);
    syncNoteChange(enriched);
  };

  const handleToggleEventDone = (eventNote: Note) => {
    const updated: Note = {
      ...eventNote,
      isEventDone: !eventNote.isEventDone,
      updatedAt: Date.now(),
    };
    handleUpdateNote(updated);
  };

  const handleUpdateNote = (updated: Note) => {
    const enriched = enrichNoteMetadata(updated, globalAutoCalculate);
    setNotes((prev) => prev.map((n) => (n.id === enriched.id ? enriched : n)));
    syncNoteChange(enriched);

    // Sync native exact AlarmManager for reminders
    if (enriched.reminderEnabled && !enriched.reminderTriggered) {
      let triggerTime = 0;
      if (enriched.reminderDateTime) {
        triggerTime = new Date(enriched.reminderDateTime).getTime();
      } else if (enriched.category === 'event' && enriched.eventDate && enriched.eventTime) {
        triggerTime = new Date(`${enriched.eventDate}T${enriched.eventTime}`).getTime();
      }
      if (triggerTime > Date.now()) {
        const title =
          enriched.category === 'shopping'
            ? `🛒 Напоминание: ${enriched.title || 'Список покупок'}`
            : `📅 Событие: ${enriched.title || 'Событие в тетради'}`;
        const body =
          enriched.content.trim().slice(0, 100) ||
          (enriched.category === 'shopping'
            ? 'Пора проверить список покупок в NotebookSmart'
            : 'Время запланированного мероприятия');
        scheduleNativeAlarm(enriched.id, title, body, triggerTime, enriched.category);
      } else {
        cancelNativeAlarm(enriched.id);
      }
    } else {
      cancelNativeAlarm(enriched.id);
    }
  };

  const handleDeleteNote = (id: string) => {
    setNotes((prev) => prev.filter((n) => n.id !== id));
    syncNoteDelete(id);
    cancelNativeAlarm(id);
    if (selectedNote?.id === id) {
      setSelectedNote(null);
    }
  };

  const handleTogglePin = (noteId: string) => {
    triggerHaptic();
    let changedNote: Note | null = null;
    setNotes((prev) => {
      const updated = prev.map((n) => {
        if (n.id !== noteId) return n;
        changedNote = { ...n, isPinned: !n.isPinned, updatedAt: Date.now() };
        return changedNote;
      });
      return updated.sort((a, b) => {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        return b.updatedAt - a.updatedAt;
      });
    });
    if (changedNote) {
      syncNoteChange(changedNote);
    }
  };

  const handleOpenNote = (note: Note) => {
    triggerHaptic();
    if (isSectionLocked(note.category)) {
      setPendingNoteToOpen(note);
      setIsLockScreenOpenForNote(true);
      return;
    }
    setSelectedNote(note);
  };

  const handleOpenShoppingFromNote = (n: Note) => {
    triggerHaptic();
    if (isSectionLocked('shopping')) {
      setPendingNoteToOpen(n);
      setIsLockScreenOpenForNote(true);
      return;
    }
    setSelectedNote(null);
    setShoppingTargetNote(n);
    setActiveTab('shopping');
  };

  // Archive Handlers
  const handleCloseCurrentMonth = (
    monthName: string,
    selectedNoteIds: string[],
    comment?: string
  ) => {
    triggerHaptic();
    const selectedNotes = notes.filter((n) => selectedNoteIds.includes(n.id));
    let totalIncome = 0;
    let totalExpenses = 0;

    selectedNotes.forEach((n) => {
      totalIncome += n.cachedIncome || 0;
      totalExpenses += n.cachedExpenses || 0;
    });

    const netBalance = totalIncome - totalExpenses;

    const newArchivedMonth: ArchivedBudgetMonth = {
      id: `archive-budget-${Date.now()}`,
      year: new Date().getFullYear(),
      month: new Date().getMonth() + 1,
      monthName,
      closedAt: Date.now(),
      totalIncome,
      totalExpenses,
      netBalance,
      currency: selectedNotes[0]?.currency || 'руб',
      notesCount: selectedNotes.length,
      summaryComment: comment,
      notesSnapshot: selectedNotes.map((n) => ({
        id: n.id,
        title: n.title,
        content: n.content,
        income: n.cachedIncome || 0,
        expenses: n.cachedExpenses || 0,
        balance: n.cachedNetBalance || 0,
      })),
    };

    setArchivedBudgets((prev) => [newArchivedMonth, ...prev]);

    // Mark selected notes as archived so they don't clutter the active list
    const nowTs = Date.now();
    const archivedUpdates: Note[] = [];
    setNotes((prev) =>
      prev.map((n) => {
        if (!selectedNoteIds.includes(n.id)) return n;
        const updatedNote: Note = {
          ...n,
          isArchived: true,
          archivedMonth: monthName,
          archivedAt: nowTs,
          updatedAt: nowTs,
        };
        archivedUpdates.push(updatedNote);
        return updatedNote;
      })
    );
    archivedUpdates.forEach((n) => syncNoteChange(n));
  };

  const handleArchiveCompletedShoppingNotes = () => {
    triggerHaptic();
    const notesToArchive = notes.filter((n) => {
      if (n.isArchived) return false;
      const items = extractShoppingItems(n.content);
      return items.length > 0 && items.every((i) => i.isCompleted);
    });

    if (notesToArchive.length === 0) return;

    const newTrips: ArchivedShoppingTrip[] = notesToArchive.map((n) => {
      const items = extractShoppingItems(n.content);
      return {
        id: `archive-shopping-${n.id}-${Date.now()}`,
        sourceNoteId: n.id,
        title: n.title || 'Завершенный список покупок',
        completedAt: Date.now(),
        monthName: new Date().toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' }),
        itemsCount: items.length,
        totalSpent: n.cachedTotal,
        currency: n.currency || 'руб',
        items: items.map((i) => ({
          name: i.name,
          category: i.category,
          estimatedPrice: i.estimatedPriceRub,
          isCompleted: true,
        })),
      };
    });

    setArchivedShopping((prev) => [...newTrips, ...prev]);

    const idsToArchive = new Set(notesToArchive.map((n) => n.id));
    const nowTs = Date.now();
    const archivedUpdates: Note[] = [];
    setNotes((prev) =>
      prev.map((n) => {
        if (!idsToArchive.has(n.id)) return n;
        const updatedNote: Note = {
          ...n,
          isArchived: true,
          archivedAt: nowTs,
          updatedAt: nowTs,
        };
        archivedUpdates.push(updatedNote);
        return updatedNote;
      })
    );
    archivedUpdates.forEach((n) => syncNoteChange(n));
  };

  const handleRestoreNote = (restoredNote: Note) => {
    const enriched = enrichNoteMetadata(
      { ...restoredNote, updatedAt: Date.now() },
      globalAutoCalculate
    );
    setNotes((prev) => [enriched, ...prev]);
    setSelectedNote(enriched);
    syncNoteChange(enriched);
  };

  // Mobile swipe navigation: swiping horizontally returns to the main notes tab without minimizing app
  useSwipeBack({
    onBack: () => {
      triggerHaptic();
      if (selectedNote) {
        setSelectedNote(null);
      } else if (activeTab !== 'notes') {
        setActiveTab('notes');
      }
    },
    enabled: activeTab !== 'notes' || selectedNote !== null,
  });

  return (
    <div className="h-[100dvh] overflow-hidden bg-[#faf7f2] dark:bg-[#141210] text-stone-900 dark:text-stone-100 flex flex-col font-sans select-none transition-colors duration-200">
      {/* In-App Push Reminder Toast Banner */}
      {inAppAlert && (
        <div className="fixed top-16 left-4 right-4 z-50 max-w-md mx-auto bg-stone-900/95 dark:bg-stone-100/95 text-white dark:text-stone-900 p-4 rounded-3xl shadow-2xl backdrop-blur-md border border-amber-500/30 animate-in fade-in slide-in-from-top-4 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-2xl bg-amber-500/20 text-amber-400 dark:text-amber-600 shrink-0">
              <Bell className="w-5 h-5 animate-bounce" />
            </div>
            <div>
              <h4 className="font-bold text-xs uppercase tracking-wider text-amber-400 dark:text-amber-600 mb-0.5">
                {inAppAlert.category === 'shopping' ? '🛒 Покупки' : '📅 Событие'}
              </h4>
              <p className="font-extrabold text-sm text-white dark:text-stone-900">
                {inAppAlert.title}
              </p>
              {inAppAlert.body && (
                <p className="text-xs text-stone-300 dark:text-stone-600 mt-0.5 line-clamp-2">
                  {inAppAlert.body}
                </p>
              )}
              {inAppAlert.noteId && (
                <button
                  onClick={() => {
                    const target = notes.find((n) => n.id === inAppAlert.noteId);
                    if (target) {
                      setSelectedNote(target);
                    }
                    setInAppAlert(null);
                  }}
                  className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-amber-400 dark:text-amber-600 underline hover:no-underline cursor-pointer"
                >
                  <span>Открыть страницу в тетрадке</span>
                  <span>→</span>
                </button>
              )}
            </div>
          </div>
          <button
            onClick={() => setInAppAlert(null)}
            className="p-1 text-stone-400 hover:text-white dark:hover:text-stone-900 rounded-lg transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Top Mobile App Header */}
      <Header
        syncStatus={syncStatus}
        isOnline={isOnline}
        onOpenSync={() => setActiveTab('sync')}
        onManualSync={handleManualSync}
        onOpenChangelog={() => setIsChangelogOpen(true)}
        onOpenTemplates={() => setIsTemplatesOpen(true)}
        onOpenSecurity={() => setIsSecurityModalOpen(true)}
        onOpenSettings={() => setIsSettingsOpen(true)}
        isSecurityConfigured={securityConfig.isPasscodeSet}
        isUnlocked={isUnlocked}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
      />

      {/* Main View Area */}
      <main className="flex-1 min-h-0 flex flex-col overflow-hidden w-full">
        {/* TAB 3: EVENTS & CALENDAR (Owns full-page flex-1 overflow-y-auto scroll container) */}
        {activeTab === 'events' ? (
          <Suspense fallback={<div className="flex-1 flex items-center justify-center text-xs text-stone-500">Загрузка календаря...</div>}>
            <EventsView
              notes={notes}
              timezoneMode={timezoneMode}
              onTimezoneModeChange={(newMode) => {
                setTimezoneMode(newMode);
                saveTimezoneMode(newMode);
              }}
              onOpenSettings={() => setIsSettingsOpen(true)}
              onOpenNote={handleOpenNote}
              onCreateEvent={(title, date, time, eventCategory) => handleCreateNewNote('event', title, date, time, eventCategory)}
              onToggleEventDone={handleToggleEventDone}
              onImportEvents={handleImportIcsEvents}
            />
          </Suspense>
        ) : (
        <div ref={mainScrollRef} className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain w-full">
        <div className="max-w-4xl mx-auto px-4 py-3">
        {/* TAB 1: NOTES LIST */}
        {activeTab === 'notes' && (
          <div className="pb-24">
            {/* Control Panel Bar: Global Automatic Calculation Switch + Calendar Widget */}
            <div className="mb-3 p-2.5 sm:px-3.5 rounded-2xl bg-white/90 dark:bg-stone-900/80 border border-amber-900/10 dark:border-stone-800 shadow-2xs flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                role="switch"
                aria-checked={globalAutoCalculate}
                onClick={() => handleGlobalAutoCalculateChange(!globalAutoCalculate)}
                className="flex items-center gap-2 cursor-pointer"
                title="Включить или отключить автоматический расчёт финансовых выражений во всех заметках одновременно"
              >
                <Calculator
                  className={`w-4 h-4 shrink-0 ${
                    globalAutoCalculate ? 'text-emerald-600 dark:text-emerald-400' : 'text-stone-400'
                  }`}
                />
                <span className="text-xs font-bold text-stone-900 dark:text-white">
                  Автоматический расчёт
                </span>
                <span
                  className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                    globalAutoCalculate
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'bg-stone-200 dark:bg-stone-800 text-stone-500'
                  }`}
                >
                  {globalAutoCalculate ? 'ВКЛ' : 'ВЫКЛ'}
                </span>
                <div
                  className={`w-9 h-5 flex items-center rounded-full p-0.5 transition ${
                    globalAutoCalculate ? 'bg-emerald-600' : 'bg-stone-300 dark:bg-stone-700'
                  }`}
                >
                  <div
                    className={`bg-white w-4 h-4 rounded-full shadow transform transition duration-200 ${
                      globalAutoCalculate ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </div>
              </button>

              <button
                type="button"
                onClick={() => setIsSettingsOpen(true)}
                className="text-[11px] font-semibold text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200 underline cursor-pointer"
              >
                Все настройки
              </button>
            </div>

            {/* Prominent In-App Calendar & Nearest Event/Reminder/Task Widget */}
            <div className="mb-4">
              <div className="flex items-center justify-between gap-2 mb-2">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic();
                    toggleHomeCalendarWidget();
                  }}
                  className="flex items-center gap-1.5 text-xs font-extrabold text-purple-800 dark:text-purple-300 hover:opacity-80 cursor-pointer"
                >
                  <Calendar className="w-4 h-4" />
                  <span>📅 Виджет: Календарь и ближайшие дела</span>
                  <span className="text-[10px] px-1.5 py-0.2 rounded-md bg-purple-500/15 border border-purple-400/30">
                    {showHomeCalendarWidget ? 'Свернуть' : 'Показать'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic();
                    setActiveTab('events');
                  }}
                  className="text-[11px] font-bold text-purple-700 dark:text-purple-400 hover:underline cursor-pointer"
                >
                  Открыть события →
                </button>
              </div>
              {showHomeCalendarWidget && (
                <CalendarMonthWidget
                  notes={notes}
                  timezoneMode={timezoneMode}
                  countryCode={activeHolidayCountry}
                  compact
                  onOpenNote={handleOpenNote}
                  onSelectDate={(dateStr) => {
                    triggerHaptic();
                    setActiveTab('events');
                  }}
                />
              )}
            </div>

            {/* Responsive Category Filter Tabs */}
            <div className="relative mb-3">
              <div className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto pb-1 scrollbar-none scroll-smooth">
                {[
                  { id: 'all', label: 'Все записи', shortLabel: 'Все', icon: '📋' },
                  { id: 'calc', label: 'С расчётами', shortLabel: 'С расчётами', icon: '💰' },
                  { id: 'shopping', label: 'Покупки', shortLabel: 'Покупки', icon: '🛒' },
                  { id: 'event', label: 'События', shortLabel: 'События', icon: '📅' },
                  { id: 'note', label: 'Заметки', shortLabel: 'Заметки', icon: '📝' },
                  { id: 'archive', label: 'Архив', shortLabel: 'Архив', icon: '📦' },
                ].map((c) => (
                  <button
                    key={c.id}
                    onClick={() => {
                      triggerHaptic();
                      setActiveCategoryFilter(c.id);
                    }}
                    className={`flex-1 sm:flex-initial flex items-center justify-center gap-1 px-2 sm:px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition active:scale-95 cursor-pointer shrink-0 ${
                      activeCategoryFilter === c.id
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'bg-stone-200/90 hover:bg-stone-300 text-stone-800 dark:bg-stone-900/80 dark:hover:bg-stone-800 dark:text-stone-300 border border-stone-300/80 dark:border-stone-800'
                    }`}
                  >
                    <span className="text-xs">{c.icon}</span>
                    <span className="text-[11px] sm:text-xs">{c.shortLabel}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Quick Tag Filter Chips */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-2 scrollbar-none mb-3 text-xs">
              <span className="text-[10px] text-stone-500 dark:text-stone-400 uppercase font-bold shrink-0 flex items-center gap-1">
                <Tag className="w-2.5 h-2.5 text-amber-500" />
                <span>Теги:</span>
              </span>
              {['#work', '#personal', '#urgent', '#shopping', '#finances', '#health'].map((tg) => {
                const isSelected = searchQuery.toLowerCase().includes(tg.toLowerCase());
                return (
                  <button
                    key={tg}
                    onClick={() => {
                      triggerHaptic();
                      setSearchQuery(isSelected ? '' : tg);
                    }}
                    className={`px-2.5 py-1 rounded-lg font-mono text-[11px] font-bold transition active:scale-95 cursor-pointer whitespace-nowrap ${
                      isSelected
                        ? 'bg-amber-600 text-white shadow-2xs'
                        : 'bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 border border-stone-200/80 dark:border-stone-700'
                    }`}
                  >
                    {tg}
                  </button>
                );
              })}
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="text-[11px] text-amber-700 dark:text-amber-400 font-bold hover:underline cursor-pointer ml-1 whitespace-nowrap"
                >
                  Сбросить ({searchQuery})
                </button>
              )}
            </div>

            {/* Notes Grid */}
            {filteredNotes.length === 0 ? (
              <div className="text-center py-16 px-4 bg-white dark:bg-stone-900/60 rounded-3xl border border-amber-900/10 dark:border-stone-800 shadow-sm mt-4">
                <div className="w-14 h-14 rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto mb-3">
                  <FileText className="w-7 h-7" />
                </div>
                <h3 className="text-base font-bold text-stone-900 dark:text-white mb-1">
                  {searchQuery ? 'Ничего не найдено' : 'Пока нет записей'}
                </h3>
                <p className="text-xs text-stone-500 dark:text-stone-400 max-w-xs mx-auto mb-5">
                  {searchQuery
                    ? 'Попробуйте изменить поисковый запрос'
                    : 'Создайте страницу в тетради: заметку, список покупок или событие'}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    onClick={() => handleCreateNewNote('note')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-md transition active:scale-95"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Новая запись</span>
                  </button>
                  <button
                    onClick={() => handleCreateNewNote('shopping')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-md transition active:scale-95 cursor-pointer"
                  >
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-200 ring-1 ring-white/80 shrink-0" />
                    <span>Список покупок</span>
                  </button>
                  <button
                    onClick={() => handleCreateNewNote('event')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold shadow-md transition active:scale-95"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Событие</span>
                  </button>
                </div>
              </div>
            ) : (
              <VirtualizedNotesGrid
                notes={filteredNotes}
                scrollContainerRef={mainScrollRef}
                isSectionLocked={isSectionLocked}
                globalAutoCalculate={globalAutoCalculate}
                onOpen={handleOpenNote}
                onTogglePin={handleTogglePin}
                onOpenShopping={handleOpenShoppingFromNote}
                onTagClick={(tag) => setSearchQuery(tag)}
                onShare={(n) => setSharingNote(n)}
              />
            )}
          </div>
        )}

        {/* TAB 2: SHOPPING & WHERE TO BUY */}
        {activeTab === 'shopping' && (
          isSectionLocked('shopping') ? (
            <div className="py-6">
              <LockScreen
                category="shopping"
                title="Списки покупок под защитой"
                subtitle="Введите PIN-код или используйте биометрию для доступа к спискам товаров"
                biometricEnabled={securityConfig.biometricEnabled}
                credentialId={securityConfig.credentialId}
                onUnlock={handleUnlockSuccess}
                onCancel={() => setActiveTab('notes')}
              />
            </div>
          ) : (
            <Suspense fallback={<div className="py-12 text-center text-xs text-stone-500">Загрузка покупок...</div>}>
              <ShoppingView
                note={shoppingTargetNote}
                allNotes={notes.filter((n) => n.category === 'shopping' || (n.shoppingItemsCount || 0) > 0)}
                onUpdateNote={handleUpdateNote}
              />
            </Suspense>
          )
        )}

        {/* TAB 4: PAYMENTS & CALCULATOR */}
        {activeTab === 'calc' && (
          isSectionLocked('calc') ? (
            <div className="py-6">
              <LockScreen
                category="payment"
                title="Финансы & Бюджет под защитой"
                subtitle="Введите PIN-код или используйте биометрию для просмотра баланса, доходов и расходов"
                biometricEnabled={securityConfig.biometricEnabled}
                credentialId={securityConfig.credentialId}
                onUnlock={handleUnlockSuccess}
                onCancel={() => setActiveTab('notes')}
              />
            </div>
          ) : (
            <Suspense fallback={<div className="py-12 text-center text-xs text-stone-500">Загрузка финансов...</div>}>
              <CalculatorView
                notes={notes}
                archivedBudgets={archivedBudgets}
                globalAutoCalculate={globalAutoCalculate}
                onToggleGlobalAutoCalculate={handleGlobalAutoCalculateChange}
                onOpenNote={handleOpenNote}
                onCreatePaymentNote={() => handleCreateNewNote('payment')}
                onOpenArchive={() => setActiveTab('archive')}
              />
            </Suspense>
          )
        )}

        {/* TAB 5: SYNC & GITHUB */}
        {activeTab === 'sync' && (
          <Suspense fallback={<div className="py-12 text-center text-xs text-stone-500">Загрузка синхронизации...</div>}>
            <SyncAndGitHubModal
              syncStatus={syncStatus}
              isOnline={isOnline}
              notes={notes}
              onImportNotes={(imported) => {
                const sanitized = imported.map((n) =>
                  enrichNoteMetadata(
                    { ...n, id: sanitizeCloudId(n.id), updatedAt: Date.now() },
                    globalAutoCalculate
                  )
                );
                setNotes(sanitized);
                saveNotes(sanitized);
                sanitized.forEach((n) => syncNoteChange(n));
              }}
              onSignInGoogle={handleSignInGoogle}
              onSignOut={handleSignOut}
              onManualSync={handleManualSync}
              onToggleAutoSync={handleToggleAutoSync}
              onRenameDevice={handleRenameDevice}
              onRemoveDevice={handleRemoveDevice}
            />
          </Suspense>
        )}

        {/* TAB 6: ARCHIVE OF PAST MONTHS & COMPLETED SHOPPING */}
        {activeTab === 'archive' && (
          isSectionLocked('archive') ? (
            <div className="py-6">
              <LockScreen
                category="archive"
                title="Архив данных под защитой"
                subtitle="Введите PIN-код или используйте биометрию для доступа к закрытым периодам"
                biometricEnabled={securityConfig.biometricEnabled}
                credentialId={securityConfig.credentialId}
                onUnlock={handleUnlockSuccess}
                onCancel={() => setActiveTab('notes')}
              />
            </div>
          ) : (
            <Suspense fallback={<div className="py-12 text-center text-xs text-stone-500">Загрузка архива...</div>}>
              <ArchiveView
                notes={notes}
                archivedBudgets={archivedBudgets}
                archivedShopping={archivedShopping}
                onSaveArchivedBudgets={setArchivedBudgets}
                onSaveArchivedShopping={setArchivedShopping}
                onRestoreNote={handleRestoreNote}
                onCloseCurrentMonth={handleCloseCurrentMonth}
                onArchiveCompletedShoppingNotes={handleArchiveCompletedShoppingNotes}
              />
            </Suspense>
          )
        )}

        {/* TAB 7: ABOUT APP (Информация о приложении, версия сборки, лицензия) */}
        {activeTab === 'about' && (
          <Suspense fallback={<div className="py-12 text-center text-xs text-stone-500">Загрузка...</div>}>
            <AboutView
              notes={notes}
              timezoneMode={timezoneMode}
              onTimezoneModeChange={(newMode) => {
                setTimezoneMode(newMode);
                saveTimezoneMode(newMode);
              }}
              onOpenSettings={() => setIsSettingsOpen(true)}
              onOpenChangelog={() => setIsChangelogOpen(true)}
              onOpenSecurity={() => setIsSecurityModalOpen(true)}
              onRestoreNotes={(importedNotes) => {
                const enriched = importedNotes.map((n) => enrichNoteMetadata(n, globalAutoCalculate));
                setNotes((prev) => [...enriched, ...prev]);
                saveNotes([...enriched, ...notes]);
              }}
            />
          </Suspense>
        )}
        </div>
        </div>
        )}
      </main>

      {/* Fullscreen Note Editor Modal / View */}
      {selectedNote && (
        <Suspense fallback={<div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/40 backdrop-blur-xs text-sm text-white">Загрузка редактора...</div>}>
          <NoteEditor
            key={selectedNote.id}
            note={selectedNote}
            globalAutoCalculate={globalAutoCalculate}
            autoStartDictation={autoStartDictation}
            onUpdate={handleUpdateNote}
            onDelete={handleDeleteNote}
            onClose={() => {
              setAutoStartDictation(false);
              setSelectedNote(null);
            }}
            onOpenShopping={handleOpenShoppingFromNote}
            onCreateVoiceNote={handleCreateVoiceNote}
          />
        </Suspense>
      )}

      {/* Mobile Bottom Navigation Bar */}
      <BottomNav
        activeTab={activeTab}
        onTabChange={(tab) => {
          triggerHaptic();
          if (tab === 'shopping') {
            setShoppingTargetNote(null);
          }
          setActiveTab(tab);
        }}
        onNewNote={(cat) => handleCreateNewNote(cat)}
        onNewTodoList={() =>
          handleCreateNewNote('note', 'Список дел', undefined, undefined, undefined, STARTER_TODO_CONTENT)
        }
        onOpenTemplates={() => setIsTemplatesOpen(true)}
        pendingShoppingCount={pendingShoppingCount}
        upcomingEventsCount={upcomingEventsCount}
      />

      {/* Release Notes / Changelog Modal */}
      {isChangelogOpen && (
        <Suspense fallback={null}>
          <ChangelogModal
            isOpen={isChangelogOpen}
            onClose={() => setIsChangelogOpen(false)}
          />
        </Suspense>
      )}

      {/* Everyday Quick Life Templates Modal */}
      {isTemplatesOpen && (
        <Suspense fallback={null}>
          <QuickTemplatesModal
            isOpen={isTemplatesOpen}
            onClose={() => setIsTemplatesOpen(false)}
            onApplyTemplate={handleApplyTemplate}
          />
        </Suspense>
      )}

      {/* In-place Note Lock Screen Dialog */}
      {isLockScreenOpenForNote && pendingNoteToOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#fffdfa] dark:bg-[#1a1715] rounded-3xl border border-amber-900/20 dark:border-stone-800 shadow-2xl max-w-sm w-full p-2 relative">
            <LockScreen
              category={
                pendingNoteToOpen.category === 'payment'
                  ? 'payment'
                  : pendingNoteToOpen.category === 'shopping'
                  ? 'shopping'
                  : 'general'
              }
              title={pendingNoteToOpen.title ? `Защищено: ${pendingNoteToOpen.title}` : undefined}
              biometricEnabled={securityConfig.biometricEnabled}
              credentialId={securityConfig.credentialId}
              onUnlock={handleUnlockSuccess}
              onCancel={() => {
                setIsLockScreenOpenForNote(false);
                setPendingNoteToOpen(null);
              }}
            />
          </div>
        </div>
      )}

      {/* Security and Passcode Settings Modal */}
      {isSecurityModalOpen && (
        <Suspense fallback={null}>
          <SecuritySettingsModal
            isOpen={isSecurityModalOpen}
            onClose={() => setIsSecurityModalOpen(false)}
            config={securityConfig}
            onUpdateConfig={(newCfg: SecurityConfig) => {
              setSecurityConfig(newCfg);
              saveSecurityConfig(newCfg);
            }}
            onLockNow={handleLockNow}
            isCurrentlyUnlocked={isUnlocked}
          />
        </Suspense>
      )}

      {/* Application Settings Modal (Global Calc, Timezone, Backup, Security, Theme, etc.) */}
      {isSettingsOpen && (
        <Suspense fallback={null}>
          <AppSettingsModal
            isOpen={isSettingsOpen}
            onClose={() => setIsSettingsOpen(false)}
            notes={notes}
            archivedBudgets={archivedBudgets}
            archivedShopping={archivedShopping}
            timezoneMode={timezoneMode}
            onTimezoneModeChange={(newMode) => {
              setTimezoneMode(newMode);
              saveTimezoneMode(newMode);
            }}
            globalAutoCalculate={globalAutoCalculate}
            onGlobalAutoCalculateChange={handleGlobalAutoCalculateChange}
            onForceRecalculateAll={handleForceRecalculateAll}
            onOpenSecurity={() => setIsSecurityModalOpen(true)}
            onOpenChangelog={() => setIsChangelogOpen(true)}
          />
        </Suspense>
      )}

      {/* Social Media Share Modal from Cards */}
      {sharingNote && (
        <Suspense fallback={null}>
          <ShareNoteModal
            note={sharingNote}
            isOpen={Boolean(sharingNote)}
            onClose={() => setSharingNote(null)}
          />
        </Suspense>
      )}
    </div>
  );
}
