import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  limit,
  serverTimestamp,
  Timestamp,
  Firestore,
  Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { Note, SyncedDeviceInfo } from '../types';
import {
  CLOUD_SCHEMA_LIMITS,
  computeNoteSyncFingerprint,
  mergeLocalAndRemoteNotes,
  RemoteNoteRecord,
  sanitizeCloudId,
  sanitizeNoteDataForCloud,
} from '../utils/syncMerge';

// --- Structured Firestore Error Handling (Mandatory) ---
export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

// --- Firebase SDK Initialization using provisioned firebase-applet-config.json ---
const existingApps = getApps();
export const app: FirebaseApp =
  existingApps.length > 0 ? existingApps[0] : initializeApp(firebaseConfig);
export const db: Firestore = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// --- Mandatory Startup Connection Validation ---
async function testConnection(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

// --- Local Sync Preferences & Device Metadata ---
const AUTO_SYNC_KEY = 'notebook_smart_auto_sync_enabled_v2';
const DEVICE_ID_KEY = 'notebook_smart_device_id_v1';
const DEVICE_LABEL_KEY = 'notebook_smart_device_label_v1';
const LOCAL_DELETIONS_KEY = 'notebook_smart_pending_deletions_v1';
const MAX_SYNCED_NOTES_LIMIT = 300;
const AUTO_SYNC_DEBOUNCE_MS = 1400;

export function isFirebaseProvisioned(): boolean {
  return Boolean(firebaseConfig?.projectId && firebaseConfig?.apiKey);
}

export function getAutoSyncEnabled(): boolean {
  try {
    const raw = localStorage.getItem(AUTO_SYNC_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

export function setAutoSyncEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(AUTO_SYNC_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore quota errors
  }
}

export function detectDevicePlatform(): 'android' | 'ios' | 'desktop' | 'web' {
  if (typeof navigator === 'undefined') return 'web';
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) return 'android';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if (/Windows|Macintosh|Linux|CrOS/i.test(ua)) return 'desktop';
  return 'web';
}

function buildDefaultDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Веб-браузер';
  const ua = navigator.userAgent || '';
  let os = 'Устройство';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Macintosh|Mac OS/i.test(ua)) os = 'Mac';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Браузер';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/YaBrowser/i.test(ua)) browser = 'Яндекс';
  else if (/OPR|Opera/i.test(ua)) browser = 'Opera';
  else if (/Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  return `${os} • ${browser}`.slice(0, CLOUD_SCHEMA_LIMITS.DEVICE_LABEL_MAX);
}

export function getCurrentDeviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id || !CLOUD_SCHEMA_LIMITS.ID_REGEX.test(id)) {
      id = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return sanitizeCloudId(id);
  } catch {
    return `dev_${Date.now().toString(36)}`;
  }
}

export function getCurrentDeviceLabel(): string {
  try {
    const custom = localStorage.getItem(DEVICE_LABEL_KEY);
    if (custom && custom.trim()) {
      return custom.trim().slice(0, CLOUD_SCHEMA_LIMITS.DEVICE_LABEL_MAX);
    }
  } catch {
    // ignore
  }
  return buildDefaultDeviceLabel();
}

export function setCurrentDeviceLabel(label: string): string {
  const safe = (label.trim() || buildDefaultDeviceLabel()).slice(
    0,
    CLOUD_SCHEMA_LIMITS.DEVICE_LABEL_MAX
  );
  try {
    localStorage.setItem(DEVICE_LABEL_KEY, safe);
  } catch {
    // ignore
  }
  return safe;
}

// --- Local Tombstone Queue (tracks deletions performed while offline or in manual mode) ---
export function getPendingLocalDeletions(): Record<string, number> {
  try {
    const raw = localStorage.getItem(LOCAL_DELETIONS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') return parsed as Record<string, number>;
    return {};
  } catch {
    return {};
  }
}

export function recordPendingLocalDeletion(noteId: string, deletedAt: number = Date.now()): void {
  try {
    const current = getPendingLocalDeletions();
    current[sanitizeCloudId(noteId)] = deletedAt;
    localStorage.setItem(LOCAL_DELETIONS_KEY, JSON.stringify(current));
  } catch {
    // ignore
  }
}

export function clearPendingLocalDeletion(noteId: string): void {
  try {
    const current = getPendingLocalDeletions();
    const key = sanitizeCloudId(noteId);
    if (key in current) {
      delete current[key];
      localStorage.setItem(LOCAL_DELETIONS_KEY, JSON.stringify(current));
    }
  } catch {
    // ignore
  }
}

export function clearAllPendingLocalDeletions(): void {
  try {
    localStorage.removeItem(LOCAL_DELETIONS_KEY);
  } catch {
    // ignore
  }
}

// --- Google Authentication (Cross-Device Single User Identity) ---
export async function signInWithGoogle(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(auth, provider);
  return result.user;
}

export async function signOutUser(): Promise<void> {
  clearAutoSyncTimers();
  knownCloudNoteIds.clear();
  lastSyncedFingerprints.clear();
  knownParentProfiles.clear();
  knownDeviceDocs.clear();
  await signOut(auth);
}

export function subscribeToAuthState(
  callback: (user: User | null) => void
): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      clearAutoSyncTimers();
      knownCloudNoteIds.clear();
      lastSyncedFingerprints.clear();
      knownParentProfiles.clear();
      knownDeviceDocs.clear();
    }
    callback(user);
  });
}

// --- Internal Sync State (avoids duplicate writes and respects createdAt immutability) ---
const knownCloudNoteIds = new Set<string>();
const lastSyncedFingerprints = new Map<string, string>();
const knownParentProfiles = new Set<string>();
const knownDeviceDocs = new Set<string>();
const pendingDebounceTimers = new Map<string, ReturnType<typeof setTimeout>>();

export function clearAutoSyncTimers(): void {
  pendingDebounceTimers.forEach((t) => clearTimeout(t));
  pendingDebounceTimers.clear();
}

export function getQueuedAutoSyncCount(): number {
  return pendingDebounceTimers.size;
}

function parseRemoteDoc(id: string, data: Record<string, unknown>): RemoteNoteRecord {
  const updatedAtField = data.updatedAt as Timestamp | undefined;
  const serverUpdatedAtMs =
    updatedAtField && typeof updatedAtField.toMillis === 'function'
      ? updatedAtField.toMillis()
      : undefined;

  return {
    id: sanitizeCloudId((data.id as string) || id),
    ownerId: String(data.ownerId || ''),
    title: String(data.title || ''),
    content: String(data.content || ''),
    category: (data.category as RemoteNoteRecord['category']) || 'note',
    tags: Array.isArray(data.tags) ? data.tags.filter((t): t is string => typeof t === 'string') : [],
    isPinned: Boolean(data.isPinned),
    isArchived: Boolean(data.isArchived),
    isDeleted: Boolean(data.isDeleted),
    clientCreatedAt:
      typeof data.clientCreatedAt === 'number' ? data.clientCreatedAt : serverUpdatedAtMs || Date.now(),
    clientUpdatedAt:
      typeof data.clientUpdatedAt === 'number' ? data.clientUpdatedAt : serverUpdatedAtMs || Date.now(),
    serverUpdatedAtMs,
    ...(typeof data.color === 'string' ? { color: data.color } : {}),
    ...(typeof data.paperStyle === 'string'
      ? { paperStyle: data.paperStyle as RemoteNoteRecord['paperStyle'] }
      : {}),
    ...(typeof data.eventDate === 'string' ? { eventDate: data.eventDate } : {}),
    ...(typeof data.eventTime === 'string' ? { eventTime: data.eventTime } : {}),
    ...(typeof data.eventCategory === 'string'
      ? { eventCategory: data.eventCategory as RemoteNoteRecord['eventCategory'] }
      : {}),
    ...(typeof data.isEventDone === 'boolean' ? { isEventDone: data.isEventDone } : {}),
    ...(typeof data.reminderEnabled === 'boolean'
      ? { reminderEnabled: data.reminderEnabled }
      : {}),
    ...(typeof data.reminderDateTime === 'string'
      ? { reminderDateTime: data.reminderDateTime }
      : {}),
    ...(typeof data.reminderTriggered === 'boolean'
      ? { reminderTriggered: data.reminderTriggered }
      : {}),
    ...(typeof data.autoCalculate === 'boolean' ? { autoCalculate: data.autoCalculate } : {}),
    ...(typeof data.archivedMonth === 'string' ? { archivedMonth: data.archivedMonth } : {}),
    ...(typeof data.archivedAt === 'number' ? { archivedAt: data.archivedAt } : {}),
    ...(typeof data.currency === 'string' ? { currency: data.currency } : {}),
  };
}

/**
 * Ensures the parent /users/{uid} document exists before any /notes or /devices subcollection write
 * (satisfies the Master Gate parent-existence security rule).
 */
export async function ensureUserSyncProfile(
  user: User,
  autoSyncEnabled: boolean
): Promise<{ autoSyncEnabled: boolean }> {
  const uid = sanitizeCloudId(user.uid);
  const profilePath = `users/${uid}`;
  const profileRef = doc(db, 'users', uid);
  const displayName = (user.displayName || 'Пользователь').slice(
    0,
    CLOUD_SCHEMA_LIMITS.DISPLAY_NAME_MAX
  );
  const deviceLabel = getCurrentDeviceLabel();

  try {
    const snap = await getDoc(profileRef);
    if (!snap.exists()) {
      try {
        await setDoc(profileRef, {
          ownerId: uid,
          displayName,
          autoSyncEnabled,
          lastDeviceLabel: deviceLabel,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        knownParentProfiles.add(uid);
        return { autoSyncEnabled };
      } catch (createErr) {
        // Handle race if another tab created the profile milliseconds ago
        const retrySnap = await getDoc(profileRef);
        if (retrySnap.exists()) {
          knownParentProfiles.add(uid);
          const retryData = retrySnap.data();
          const remoteAutoSync =
            typeof retryData.autoSyncEnabled === 'boolean'
              ? retryData.autoSyncEnabled
              : autoSyncEnabled;
          return { autoSyncEnabled: remoteAutoSync };
        }
        throw createErr;
      }
    }

    knownParentProfiles.add(uid);
    const data = snap.data();
    const remoteAutoSync =
      typeof data.autoSyncEnabled === 'boolean' ? data.autoSyncEnabled : autoSyncEnabled;
    return { autoSyncEnabled: remoteAutoSync };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, profilePath);
  }
}

export async function updateUserAutoSyncPreference(
  user: User,
  autoSyncEnabled: boolean
): Promise<void> {
  const uid = sanitizeCloudId(user.uid);
  const profilePath = `users/${uid}`;
  const profileRef = doc(db, 'users', uid);

  if (!knownParentProfiles.has(uid)) {
    await ensureUserSyncProfile(user, autoSyncEnabled);
  }

  try {
    await updateDoc(profileRef, {
      displayName: (user.displayName || 'Пользователь').slice(
        0,
        CLOUD_SCHEMA_LIMITS.DISPLAY_NAME_MAX
      ),
      autoSyncEnabled,
      lastDeviceLabel: getCurrentDeviceLabel(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, profilePath);
  }
}

export async function upsertCurrentDevice(
  user: User,
  syncMode: 'auto' | 'manual'
): Promise<void> {
  const uid = sanitizeCloudId(user.uid);
  const deviceId = getCurrentDeviceId();
  const devicePath = `users/${uid}/devices/${deviceId}`;
  const deviceRef = doc(db, 'users', uid, 'devices', deviceId);

  if (!knownParentProfiles.has(uid)) {
    await ensureUserSyncProfile(user, syncMode === 'auto');
  }

  const label = getCurrentDeviceLabel();
  const platform = detectDevicePlatform();
  const nowMs = Date.now();
  const cacheKey = `${uid}:${deviceId}`;

  try {
    if (!knownDeviceDocs.has(cacheKey)) {
      const existingSnap = await getDoc(deviceRef);
      if (existingSnap.exists()) {
        knownDeviceDocs.add(cacheKey);
      }
    }

    if (knownDeviceDocs.has(cacheKey)) {
      await updateDoc(deviceRef, {
        label,
        platform,
        syncMode,
        lastSyncAt: nowMs,
        updatedAt: serverTimestamp(),
      });
    } else {
      try {
        await setDoc(deviceRef, {
          id: deviceId,
          ownerId: uid,
          label,
          platform,
          syncMode,
          lastSyncAt: nowMs,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        knownDeviceDocs.add(cacheKey);
      } catch (createErr) {
        // Handle concurrent tab race where device doc was just created
        const retrySnap = await getDoc(deviceRef);
        if (retrySnap.exists()) {
          knownDeviceDocs.add(cacheKey);
          await updateDoc(deviceRef, {
            label,
            platform,
            syncMode,
            lastSyncAt: nowMs,
            updatedAt: serverTimestamp(),
          });
        } else {
          throw createErr;
        }
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, devicePath);
  }
}

export async function fetchConnectedDevices(uid: string): Promise<SyncedDeviceInfo[]> {
  const safeUid = sanitizeCloudId(uid);
  const devicesPath = `users/${safeUid}/devices`;
  const currentId = getCurrentDeviceId();

  try {
    const q = query(
      collection(db, 'users', safeUid, 'devices'),
      where('ownerId', '==', safeUid),
      limit(20)
    );
    const snap = await getDocs(q);
    const devices: SyncedDeviceInfo[] = [];
    snap.forEach((d) => {
      const data = d.data();
      devices.push({
        id: d.id,
        label: String(data.label || 'Устройство'),
        platform: (data.platform as SyncedDeviceInfo['platform']) || 'web',
        syncMode: data.syncMode === 'manual' ? 'manual' : 'auto',
        lastSyncAt: typeof data.lastSyncAt === 'number' ? data.lastSyncAt : Date.now(),
        isCurrentDevice: d.id === currentId,
      });
    });
    devices.sort((a, b) => {
      if (a.isCurrentDevice !== b.isCurrentDevice) return a.isCurrentDevice ? -1 : 1;
      return b.lastSyncAt - a.lastSyncAt;
    });
    return devices;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, devicesPath);
  }
}

export async function removeConnectedDevice(uid: string, deviceId: string): Promise<void> {
  const safeUid = sanitizeCloudId(uid);
  const safeDeviceId = sanitizeCloudId(deviceId);
  const path = `users/${safeUid}/devices/${safeDeviceId}`;
  try {
    await deleteDoc(doc(db, 'users', safeUid, 'devices', safeDeviceId));
    knownDeviceDocs.delete(`${safeUid}:${safeDeviceId}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Writes a single note to Firestore, using setDoc for creates and updateDoc for existing docs
 * so createdAt and clientCreatedAt remain strictly immutable per Firestore rules.
 */
export async function pushNoteToCloud(
  user: User,
  note: Note,
  forceKnownState?: 'create' | 'update'
): Promise<boolean> {
  const uid = sanitizeCloudId(user.uid);
  const sanitized = sanitizeNoteDataForCloud(note);
  const noteId = sanitized.id;
  const fingerprint = computeNoteSyncFingerprint(note);

  if (!forceKnownState && lastSyncedFingerprints.get(noteId) === fingerprint) {
    return false; // No-op write skipped for quota efficiency
  }

  if (!knownParentProfiles.has(uid)) {
    await ensureUserSyncProfile(user, getAutoSyncEnabled());
  }

  const notePath = `users/${uid}/notes/${noteId}`;
  const noteRef = doc(db, 'users', uid, 'notes', noteId);

  const shouldUpdate =
    forceKnownState === 'update' ||
    (forceKnownState !== 'create' && knownCloudNoteIds.has(noteId));

  try {
    if (shouldUpdate) {
      const { id: _id, clientCreatedAt: _cc, ...updatable } = sanitized;
      try {
        await updateDoc(noteRef, {
          ...updatable,
          isDeleted: false,
          updatedAt: serverTimestamp(),
        });
      } catch (err: unknown) {
        const code = (err as { code?: string })?.code;
        if (code === 'not-found') {
          await setDoc(noteRef, {
            ...sanitized,
            ownerId: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          throw err;
        }
      }
    } else {
      const existingSnap = forceKnownState === 'create' ? null : await getDoc(noteRef);
      if (existingSnap && existingSnap.exists()) {
        const existingData = existingSnap.data();
        if (existingData.isDeleted === true) {
          knownCloudNoteIds.add(noteId);
          return false; // Tombstone is terminal; do not overwrite
        }
        const { id: _id, clientCreatedAt: _cc, ...updatable } = sanitized;
        await updateDoc(noteRef, {
          ...updatable,
          isDeleted: false,
          updatedAt: serverTimestamp(),
        });
      } else {
        try {
          await setDoc(noteRef, {
            ...sanitized,
            ownerId: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (createErr) {
          const retrySnap = await getDoc(noteRef);
          if (retrySnap.exists()) {
            if (retrySnap.data()?.isDeleted === true) {
              knownCloudNoteIds.add(noteId);
              return false;
            }
            const { id: _id, clientCreatedAt: _cc, ...updatable } = sanitized;
            await updateDoc(noteRef, {
              ...updatable,
              isDeleted: false,
              updatedAt: serverTimestamp(),
            });
          } else {
            throw createErr;
          }
        }
      }
    }

    knownCloudNoteIds.add(noteId);
    lastSyncedFingerprints.set(noteId, fingerprint);
    clearPendingLocalDeletion(noteId);
    return true;
  } catch (error) {
    handleFirestoreError(error, shouldUpdate ? OperationType.UPDATE : OperationType.CREATE, notePath);
  }
}

/**
 * Debounced auto-push for automatic sync mode (prevents keystroke write spam).
 */
export function queueAutoSyncNote(
  user: User,
  note: Note,
  onSynced?: () => void,
  onError?: (err: Error) => void
): void {
  const noteId = sanitizeCloudId(note.id);
  const existingTimer = pendingDebounceTimers.get(noteId);
  if (existingTimer) {
    clearTimeout(existingTimer);
  }

  const timer = setTimeout(async () => {
    pendingDebounceTimers.delete(noteId);
    try {
      const didWrite = await pushNoteToCloud(user, note);
      if (didWrite && onSynced) {
        onSynced();
      }
    } catch (err) {
      if (onError) {
        onError(err instanceof Error ? err : new Error(String(err)));
      }
    }
  }, AUTO_SYNC_DEBOUNCE_MS);

  pendingDebounceTimers.set(noteId, timer);
}

/**
 * Marks a note as deleted in Firestore using a soft-delete tombstone so other devices
 * (online or reconnecting via manual sync) cleanly remove it too.
 */
export async function syncNoteDeletionToCloud(
  user: User,
  noteId: string,
  deletedAt: number = Date.now()
): Promise<boolean> {
  const uid = sanitizeCloudId(user.uid);
  const safeId = sanitizeCloudId(noteId);

  const pendingTimer = pendingDebounceTimers.get(safeId);
  if (pendingTimer) {
    clearTimeout(pendingTimer);
    pendingDebounceTimers.delete(safeId);
  }

  if (!knownParentProfiles.has(uid)) {
    await ensureUserSyncProfile(user, getAutoSyncEnabled());
  }

  const notePath = `users/${uid}/notes/${safeId}`;
  const noteRef = doc(db, 'users', uid, 'notes', safeId);

  try {
    const snap = await getDoc(noteRef);
    if (!snap.exists()) {
      knownCloudNoteIds.delete(safeId);
      lastSyncedFingerprints.delete(safeId);
      clearPendingLocalDeletion(safeId);
      return false;
    }

    if (snap.data()?.isDeleted === true) {
      clearPendingLocalDeletion(safeId);
      return false;
    }

    await updateDoc(noteRef, {
      title: '',
      content: '',
      tags: [],
      isPinned: false,
      isArchived: false,
      isDeleted: true,
      clientUpdatedAt: deletedAt,
      updatedAt: serverTimestamp(),
    });
    knownCloudNoteIds.add(safeId);
    lastSyncedFingerprints.delete(safeId);
    clearPendingLocalDeletion(safeId);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, notePath);
  }
}

/**
 * Real-time automatic sync listener (attached ONLY when authReady && user && autoSyncEnabled).
 */
export function subscribeToUserCloudNotes(
  user: User,
  onRemoteRecords: (records: RemoteNoteRecord[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const uid = sanitizeCloudId(user.uid);
  const collectionPath = `users/${uid}/notes`;

  const liveQuery = query(
    collection(db, 'users', uid, 'notes'),
    where('ownerId', '==', uid),
    limit(MAX_SYNCED_NOTES_LIMIT)
  );

  return onSnapshot(
    liveQuery,
    (snapshot) => {
      const records: RemoteNoteRecord[] = [];
      snapshot.forEach((d) => {
        const rec = parseRemoteDoc(d.id, d.data());
        knownCloudNoteIds.add(rec.id);
        if (!rec.isDeleted) {
          lastSyncedFingerprints.set(
            rec.id,
            computeNoteSyncFingerprint({
              id: rec.id,
              title: rec.title,
              content: rec.content,
              createdAt: rec.clientCreatedAt,
              updatedAt: rec.clientUpdatedAt,
              category: rec.category,
              tags: rec.tags,
              isPinned: rec.isPinned,
              isArchived: rec.isArchived,
              color: rec.color,
              paperStyle: rec.paperStyle,
              eventDate: rec.eventDate,
              eventTime: rec.eventTime,
              eventCategory: rec.eventCategory,
              isEventDone: rec.isEventDone,
              reminderEnabled: rec.reminderEnabled,
              reminderDateTime: rec.reminderDateTime,
              reminderTriggered: rec.reminderTriggered,
              autoCalculate: rec.autoCalculate,
              archivedMonth: rec.archivedMonth,
              archivedAt: rec.archivedAt,
              currency: rec.currency,
            })
          );
        }
        records.push(rec);
      });
      onRemoteRecords(records);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, collectionPath);
      } catch (structuredErr) {
        onError(structuredErr instanceof Error ? structuredErr : new Error(String(structuredErr)));
      }
    }
  );
}

export interface ManualSyncReport {
  mergedNotes: Note[];
  pushedCount: number;
  pulledCount: number;
  deletedCount: number;
  devices: SyncedDeviceInfo[];
  syncedAt: number;
}

/**
 * Full bidirectional manual sync:
 * 1. Fetches all remote user notes via bounded getDocs.
 * 2. Merges with local notes & offline deletions via Last-Write-Wins.
 * 3. Pushes only changed/new local notes and local tombstones to Firestore.
 * 4. Updates current device heartbeat and returns connected devices list.
 */
export async function performManualFullSync(
  user: User,
  localNotes: Note[],
  syncMode: 'auto' | 'manual'
): Promise<ManualSyncReport> {
  const uid = sanitizeCloudId(user.uid);
  const collectionPath = `users/${uid}/notes`;

  clearAutoSyncTimers();
  await ensureUserSyncProfile(user, syncMode === 'auto');

  let remoteRecords: RemoteNoteRecord[] = [];
  try {
    const q = query(
      collection(db, 'users', uid, 'notes'),
      where('ownerId', '==', uid),
      limit(MAX_SYNCED_NOTES_LIMIT)
    );
    const snap = await getDocs(q);
    snap.forEach((d) => {
      const rec = parseRemoteDoc(d.id, d.data());
      knownCloudNoteIds.add(rec.id);
      remoteRecords.push(rec);
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, collectionPath);
  }

  const localDeletedMap = getPendingLocalDeletions();
  const mergeResult = mergeLocalAndRemoteNotes(localNotes, remoteRecords, localDeletedMap);

  let pushedCount = 0;
  for (const noteToCreate of mergeResult.notesToPushCreate) {
    const didWrite = await pushNoteToCloud(user, noteToCreate, 'create');
    if (didWrite) pushedCount++;
  }
  for (const noteToUpdate of mergeResult.notesToPushUpdate) {
    const didWrite = await pushNoteToCloud(user, noteToUpdate, 'update');
    if (didWrite) pushedCount++;
  }

  let deletedRemoteCount = 0;
  for (const tomb of mergeResult.noteIdsToTombstone) {
    const didDelete = await syncNoteDeletionToCloud(user, tomb.id, tomb.deletedAt);
    if (didDelete) deletedRemoteCount++;
  }

  clearAllPendingLocalDeletions();

  // Refresh fingerprints for all merged notes so immediate subsequent auto-sync skips no-ops
  mergeResult.mergedNotes.forEach((n) => {
    lastSyncedFingerprints.set(sanitizeCloudId(n.id), computeNoteSyncFingerprint(n));
  });

  await upsertCurrentDevice(user, syncMode);
  const devices = await fetchConnectedDevices(uid);

  return {
    mergedNotes: mergeResult.mergedNotes,
    pushedCount,
    pulledCount: mergeResult.pulledCount,
    deletedCount: mergeResult.deletedLocallyCount + deletedRemoteCount,
    devices,
    syncedAt: Date.now(),
  };
}
