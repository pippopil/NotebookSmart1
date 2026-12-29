import React, { useState, useEffect } from 'react';
import { SyncStatus, Note } from '../types';
import { getCurrentDeviceLabel } from '../services/firebase';
import {
  Cloud,
  CloudOff,
  Check,
  Github,
  Smartphone,
  Laptop,
  Globe,
  Download,
  Upload,
  RefreshCw,
  ExternalLink,
  Code,
  Layers,
  Sparkles,
  Calendar,
  Zap,
  LogIn,
  LogOut,
  Trash2,
  AlertCircle,
  Clock,
  WifiOff,
  ShieldCheck,
} from 'lucide-react';
import { APP_VERSION, loadReleasesHistory, type ReleaseNote } from '../version';
import {
  buildMarkdownExportBundle,
  parseOpenExportManifest,
  triggerTextFileDownload,
} from '../utils/exportFormats';

interface SyncAndGitHubModalProps {
  syncStatus: SyncStatus;
  isOnline: boolean;
  notes: Note[];
  onImportNotes: (notes: Note[]) => void;
  onSignInGoogle: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onManualSync: () => Promise<void>;
  onToggleAutoSync: (enabled: boolean) => Promise<void>;
  onRenameDevice: (newLabel: string) => Promise<void>;
  onRemoveDevice: (deviceId: string) => Promise<void>;
  onClose?: () => void;
}

export const SyncAndGitHubModal: React.FC<SyncAndGitHubModalProps> = ({
  syncStatus,
  isOnline,
  notes,
  onImportNotes,
  onSignInGoogle,
  onSignOut,
  onManualSync,
  onToggleAutoSync,
  onRenameDevice,
  onRemoveDevice,
  onClose: _onClose,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'sync' | 'github' | 'releases' | 'backup'>('sync');
  const [deviceLabelInput, setDeviceLabelInput] = useState<string>(() => getCurrentDeviceLabel());
  const [deviceSavedNotice, setDeviceSavedNotice] = useState<boolean>(false);
  const [authBusy, setAuthBusy] = useState<boolean>(false);
  const [modeBusy, setModeBusy] = useState<boolean>(false);
  const [backupNotice, setBackupNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [releases, setReleases] = useState<ReleaseNote[]>([]);
  const [releasesLoading, setReleasesLoading] = useState<boolean>(false);

  useEffect(() => {
    if (activeSubTab !== 'releases' || releases.length > 0) return;
    let cancelled = false;
    setReleasesLoading(true);
    loadReleasesHistory()
      .then((data) => {
        if (!cancelled) setReleases(data);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setReleasesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSubTab, releases.length]);

  const isSignedIn = Boolean(syncStatus.userUid);
  const isAutoSync = syncStatus.autoSyncEnabled !== false;
  const devices = syncStatus.connectedDevices || [];

  const handleGoogleSignIn = async () => {
    setAuthBusy(true);
    try {
      await onSignInGoogle();
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOutClick = async () => {
    setAuthBusy(true);
    try {
      await onSignOut();
    } finally {
      setAuthBusy(false);
    }
  };

  const handleToggleAutoSyncClick = async () => {
    setModeBusy(true);
    try {
      await onToggleAutoSync(!isAutoSync);
    } finally {
      setModeBusy(false);
    }
  };

  const handleSaveDeviceLabel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deviceLabelInput.trim()) return;
    await onRenameDevice(deviceLabelInput.trim());
    setDeviceSavedNotice(true);
    setTimeout(() => setDeviceSavedNotice(false), 2200);
  };

  const formatSyncTime = (ts?: number) => {
    if (!ts) return 'ещё не выполнялась';
    try {
      return new Date(ts).toLocaleString('ru-RU', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      return 'недавно';
    }
  };

  // Export JSON backup
  const handleExportJson = () => {
    const dataStr =
      'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(notes, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute(
      'download',
      `notebook_smart_backup_${new Date().toISOString().slice(0, 10)}.json`
    );
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
    setBackupNotice({ type: 'ok', text: `Экспортировано заметок: ${notes.length}` });
    setTimeout(() => setBackupNotice(null), 3500);
  };

  // Import JSON backup
  const handleImportFile = (raw: string) => {
    try {
      const parsedManifest = parseOpenExportManifest(raw);
      if (parsedManifest && parsedManifest.length > 0) {
        onImportNotes(parsedManifest);
        setBackupNotice({
          type: 'ok',
          text: `Успешно импортировано ${parsedManifest.length} заметок из manifest.json`,
        });
        setTimeout(() => setBackupNotice(null), 4000);
        return;
      }
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        onImportNotes(parsed);
        setBackupNotice({
          type: 'ok',
          text: `Успешно импортировано ${parsed.length} заметок из JSON`,
        });
        setTimeout(() => setBackupNotice(null), 4000);
      } else {
        setBackupNotice({ type: 'err', text: 'Неподдерживаемый формат файла JSON' });
      }
    } catch {
      setBackupNotice({ type: 'err', text: 'Ошибка при чтении файла JSON' });
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 py-4 pb-28 text-stone-900 dark:text-stone-100">
      {/* Top Banner */}
      <div className="bg-white dark:bg-stone-900 border border-amber-900/10 dark:border-stone-800 rounded-3xl p-5 mb-5 shadow-sm transition-colors">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="p-1.5 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-400">
                <Cloud className="w-5 h-5" />
              </span>
              <h2 className="text-xl font-bold text-stone-900 dark:text-white tracking-tight">
                Синхронизация устройств
              </h2>
            </div>
            <p className="text-xs text-stone-600 dark:text-stone-400">
              Автоматическая и ручная облачная синхронизация заметок между телефоном, планшетом и компьютером одного пользователя
            </p>
          </div>

          <a
            href="https://github.com/pippopil/NotebookSmart1"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-50 dark:bg-stone-800 hover:bg-amber-100/80 dark:hover:bg-stone-700 text-stone-800 dark:text-stone-200 border border-amber-200/80 dark:border-stone-700 text-xs font-semibold transition active:scale-95 shrink-0 self-start sm:self-auto"
          >
            <Github className="w-4 h-4 text-stone-900 dark:text-white" />
            <span>pippopil/NotebookSmart1</span>
            <ExternalLink className="w-3.5 h-3.5 text-stone-400" />
          </a>
        </div>

        {/* Subtabs */}
        <div className="flex flex-wrap items-center gap-2 mt-4 pt-3 border-t border-amber-900/10 dark:border-stone-800">
          <button
            type="button"
            onClick={() => setActiveSubTab('sync')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
              activeSubTab === 'sync'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'bg-stone-100 dark:bg-stone-800/80 text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
            }`}
          >
            ☁️ Облако и устройства
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('backup')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
              activeSubTab === 'backup'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'bg-stone-100 dark:bg-stone-800/80 text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
            }`}
          >
            💾 Резервная копия (JSON)
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('github')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
              activeSubTab === 'github'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'bg-stone-100 dark:bg-stone-800/80 text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
            }`}
          >
            🚀 GitHub Actions & Android
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('releases')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
              activeSubTab === 'releases'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'bg-stone-100 dark:bg-stone-800/80 text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
            }`}
          >
            📋 Релизы & Чейнджлог
          </button>
        </div>
      </div>

      {/* SUBTAB 1: CLOUD ACCOUNT, AUTO & MANUAL SYNC, CONNECTED DEVICES */}
      {activeSubTab === 'sync' && (
        <div className="space-y-5">
          {/* Offline Warning */}
          {!isOnline && (
            <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300/70 dark:border-amber-700/60 flex items-center gap-2.5 text-xs text-amber-950 dark:text-amber-200">
              <WifiOff className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>
                Нет подключения к интернету. Все изменения сохраняются локально и синхронизируются, как только сеть восстановится.
              </span>
            </div>
          )}

          {/* Account Card */}
          <div className="bg-white dark:bg-stone-900 border border-amber-900/10 dark:border-stone-800 rounded-3xl p-5 shadow-sm">
            {!isSignedIn ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <CloudOff className="w-5 h-5 text-stone-400" />
                    <h3 className="font-bold text-base text-stone-900 dark:text-white">
                      Вход в облачный аккаунт
                    </h3>
                  </div>
                  <p className="text-xs text-stone-600 dark:text-stone-400 max-w-xl leading-relaxed">
                    Войдите через Google на телефоне, планшете и компьютере с одним и тем же аккаунтом — ваши заметки, расчёты, покупки и события будут приватно синхронизироваться между всеми вашими устройствами.
                  </p>
                  <div className="flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-400 font-medium pt-0.5">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Личное защищённое хранилище — доступ только у вашего аккаунта</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={authBusy || !isOnline}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-bold text-xs shadow-sm transition active:scale-95 cursor-pointer shrink-0"
                >
                  {authBusy ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <LogIn className="w-4 h-4" />
                  )}
                  <span>{authBusy ? 'Вход...' : 'Войти через Google'}</span>
                </button>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  {syncStatus.userPhotoUrl ? (
                    <img
                      src={syncStatus.userPhotoUrl}
                      alt={syncStatus.userDisplayName || 'Аккаунт'}
                      referrerPolicy="no-referrer"
                      className="w-11 h-11 rounded-2xl border border-amber-300/60 dark:border-stone-700 object-cover shrink-0"
                    />
                  ) : (
                    <div className="w-11 h-11 rounded-2xl bg-amber-500/15 text-amber-800 dark:text-amber-300 font-extrabold flex items-center justify-center shrink-0">
                      {(syncStatus.userDisplayName || syncStatus.userEmail || 'U')
                        .charAt(0)
                        .toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-bold text-sm sm:text-base text-stone-900 dark:text-white truncate">
                        {syncStatus.userDisplayName || 'Мой аккаунт'}
                      </h3>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                        <span>Подключено</span>
                      </span>
                    </div>
                    {syncStatus.userEmail && (
                      <p className="text-xs text-stone-500 dark:text-stone-400 truncate font-mono">
                        {syncStatus.userEmail}
                      </p>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleSignOutClick}
                  disabled={authBusy}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-stone-100 hover:bg-rose-100 dark:bg-stone-800 dark:hover:bg-rose-950/60 text-stone-700 hover:text-rose-700 dark:text-stone-300 dark:hover:text-rose-300 border border-stone-200 dark:border-stone-700 text-xs font-bold transition cursor-pointer shrink-0 self-start sm:self-auto"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Выйти</span>
                </button>
              </div>
            )}

            {syncStatus.lastSyncError && (
              <div className="mt-4 p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300/70 dark:border-rose-800/70 flex items-start gap-2 text-xs text-rose-800 dark:text-rose-200">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                <span>{syncStatus.lastSyncError}</span>
              </div>
            )}
          </div>

          {/* Automatic & Manual Synchronization Controls */}
          {isSignedIn && (
            <div className="bg-white dark:bg-stone-900 border border-amber-900/10 dark:border-stone-800 rounded-3xl p-5 shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="font-bold text-base text-stone-900 dark:text-white flex items-center gap-2">
                    <RefreshCw className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    <span>Режим и запуск синхронизации</span>
                  </h3>
                  <p className="text-xs text-stone-600 dark:text-stone-400 mt-0.5">
                    Вы можете использовать мгновенную автоматическую синхронизацию или обновлять устройства вручную по нажатию кнопки
                  </p>
                </div>

                {/* Manual Sync Trigger Button */}
                <button
                  type="button"
                  onClick={onManualSync}
                  disabled={!isOnline || syncStatus.isSyncing}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-xs shadow-sm transition active:scale-95 cursor-pointer shrink-0"
                >
                  <RefreshCw className={`w-4 h-4 ${syncStatus.isSyncing ? 'animate-spin' : ''}`} />
                  <span>
                    {syncStatus.isSyncing ? 'Синхронизация...' : 'Синхронизировать сейчас'}
                  </span>
                </button>
              </div>

              {/* Automatic vs Manual Mode Switch */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={modeBusy}
                  onClick={() => {
                    if (!isAutoSync) void handleToggleAutoSyncClick();
                  }}
                  className={`text-left p-4 rounded-2xl border transition cursor-pointer ${
                    isAutoSync
                      ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-400 dark:border-emerald-700 shadow-2xs'
                      : 'bg-stone-50 dark:bg-stone-950/60 border-stone-200 dark:border-stone-800 hover:border-stone-300 dark:hover:border-stone-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="font-bold text-sm text-stone-900 dark:text-white flex items-center gap-1.5">
                      <Zap className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <span>Автоматическая</span>
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                        isAutoSync
                          ? 'bg-emerald-600 text-white'
                          : 'bg-stone-200 dark:bg-stone-800 text-stone-500'
                      }`}
                    >
                      {isAutoSync ? 'Активна' : 'Выбрать'}
                    </span>
                  </div>
                  <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
                    Изменения автоматически отправляются в облако и мгновенно появляются на всех остальных ваших устройствах.
                  </p>
                </button>

                <button
                  type="button"
                  disabled={modeBusy}
                  onClick={() => {
                    if (isAutoSync) void handleToggleAutoSyncClick();
                  }}
                  className={`text-left p-4 rounded-2xl border transition cursor-pointer ${
                    !isAutoSync
                      ? 'bg-amber-50/90 dark:bg-amber-950/30 border-amber-400 dark:border-amber-700 shadow-2xs'
                      : 'bg-stone-50 dark:bg-stone-950/60 border-stone-200 dark:border-stone-800 hover:border-stone-300 dark:hover:border-stone-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="font-bold text-sm text-stone-900 dark:text-white flex items-center gap-1.5">
                      <RefreshCw className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                      <span>Ручная</span>
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                        !isAutoSync
                          ? 'bg-amber-600 text-white'
                          : 'bg-stone-200 dark:bg-stone-800 text-stone-500'
                      }`}
                    >
                      {!isAutoSync ? 'Активна' : 'Выбрать'}
                    </span>
                  </div>
                  <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
                    Изменения копятся локально и обмениваются с другими устройствами только при нажатии «Синхронизировать сейчас».
                  </p>
                </button>
              </div>

              {/* Sync Telemetry Summary Strip */}
              <div className="p-3.5 rounded-2xl bg-stone-50 dark:bg-stone-950/70 border border-stone-200/80 dark:border-stone-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 text-stone-700 dark:text-stone-300">
                  <Clock className="w-4 h-4 text-stone-400 shrink-0" />
                  <span>
                    Последняя синхронизация:{' '}
                    <strong className="font-mono text-stone-900 dark:text-white">
                      {formatSyncTime(syncStatus.lastSyncedAt)}
                    </strong>
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {(syncStatus.pendingChangesCount || 0) > 0 && (
                    <span className="px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-900 dark:text-amber-300 font-bold text-[11px]">
                      Ожидают отправки: {syncStatus.pendingChangesCount}
                    </span>
                  )}
                  {syncStatus.lastSyncSummary && (
                    <span className="px-2 py-0.5 rounded-lg bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 font-semibold text-[11px]">
                      {syncStatus.lastSyncSummary}
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Connected Devices Card */}
          {isSignedIn && (
            <div className="bg-white dark:bg-stone-900 border border-amber-900/10 dark:border-stone-800 rounded-3xl p-5 shadow-sm space-y-4">
              <div>
                <h3 className="font-bold text-base text-stone-900 dark:text-white flex items-center gap-2">
                  <Smartphone className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  <span>Ваши синхронизированные устройства ({devices.length})</span>
                </h3>
                <p className="text-xs text-stone-600 dark:text-stone-400 mt-0.5">
                  Откройте приложение на другом устройстве и войдите в тот же аккаунт Google — оно автоматически появится в этом списке.
                </p>
              </div>

              {/* Rename current device */}
              <form
                onSubmit={handleSaveDeviceLabel}
                className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
              >
                <input
                  type="text"
                  value={deviceLabelInput}
                  onChange={(e) => setDeviceLabelInput(e.target.value)}
                  maxLength={80}
                  placeholder="Название этого устройства (например: Рабочий ноутбук)"
                  className="flex-1 px-3.5 py-2 rounded-xl bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-800 text-xs text-stone-900 dark:text-stone-100 focus:outline-none focus:border-amber-500"
                />
                <button
                  type="submit"
                  disabled={!deviceLabelInput.trim() || !isOnline}
                  className="px-3.5 py-2 rounded-xl bg-stone-200 hover:bg-stone-300 dark:bg-stone-800 dark:hover:bg-stone-700 disabled:opacity-50 text-stone-900 dark:text-stone-100 text-xs font-bold transition cursor-pointer shrink-0 inline-flex items-center justify-center gap-1.5"
                >
                  {deviceSavedNotice ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Сохранено</span>
                    </>
                  ) : (
                    <span>Сохранить имя</span>
                  )}
                </button>
              </form>

              {devices.length === 0 ? (
                <p className="text-xs text-stone-500 dark:text-stone-400 text-center py-4 bg-stone-50/70 dark:bg-stone-950/50 rounded-2xl border border-dashed border-stone-200 dark:border-stone-800">
                  Нажмите «Синхронизировать сейчас», чтобы зарегистрировать текущее устройство в облаке.
                </p>
              ) : (
                <div className="space-y-2">
                  {devices.map((dev) => {
                    const DevIcon =
                      dev.platform === 'android' || dev.platform === 'ios'
                        ? Smartphone
                        : dev.platform === 'desktop'
                        ? Laptop
                        : Globe;
                    return (
                      <div
                        key={dev.id}
                        className={`p-3 rounded-2xl border flex items-center justify-between gap-3 ${
                          dev.isCurrentDevice
                            ? 'bg-amber-50/70 dark:bg-stone-950 border-amber-300/70 dark:border-amber-700/50'
                            : 'bg-stone-50/80 dark:bg-stone-950/60 border-stone-200 dark:border-stone-800'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="p-2 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 text-amber-700 dark:text-amber-400 shrink-0">
                            <DevIcon className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-bold text-stone-900 dark:text-white truncate">
                                {dev.label}
                              </span>
                              {dev.isCurrentDevice && (
                                <span className="px-1.5 py-0.2 rounded-md bg-amber-500/20 text-amber-900 dark:text-amber-300 text-[10px] font-bold">
                                  Это устройство
                                </span>
                              )}
                              <span className="px-1.5 py-0.2 rounded-md bg-stone-200/80 dark:bg-stone-800 text-stone-700 dark:text-stone-300 text-[10px] font-semibold">
                                {dev.syncMode === 'auto' ? 'Авто' : 'Ручная'}
                              </span>
                            </div>
                            <p className="text-[11px] text-stone-500 dark:text-stone-400 font-mono mt-0.5">
                              Синхронизация: {formatSyncTime(dev.lastSyncAt)}
                            </p>
                          </div>
                        </div>

                        {!dev.isCurrentDevice && (
                          <button
                            type="button"
                            onClick={() => onRemoveDevice(dev.id)}
                            title="Удалить устройство из списка"
                            className="p-1.5 rounded-xl text-stone-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 2: GITHUB ACTIONS & ANDROID BUILD */}
      {activeSubTab === 'github' && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-stone-900 border border-amber-900/10 dark:border-stone-800 rounded-3xl p-5 shadow-sm">
            <div className="flex items-center gap-2 mb-2">
              <Github className="w-5 h-5 text-stone-900 dark:text-white" />
              <h3 className="font-bold text-base text-stone-900 dark:text-white">
                GitHub Action: Автоматическая сборка для Android & PWA
              </h3>
            </div>
            <p className="text-xs text-stone-600 dark:text-stone-400 mb-4 leading-relaxed">
              В проекте уже настроен файл рабочего процесса <code>.github/workflows/android-build.yml</code>. При каждом пуше в ветку <code>main</code> репозитория <a href="https://github.com/pippopil/NotebookSmart1" target="_blank" rel="noopener noreferrer" className="text-amber-600 dark:text-amber-400 underline font-medium">https://github.com/pippopil/NotebookSmart1</a> GitHub Actions автоматически собирает Android APK и PWA артефакты!
            </p>

            {/* Workflow preview */}
            <div className="bg-stone-900 dark:bg-stone-950 rounded-2xl p-4 border border-stone-800 font-mono text-xs text-stone-300 overflow-x-auto shadow-inner">
              <div className="flex items-center justify-between text-stone-400 mb-2 pb-2 border-b border-stone-800 text-[11px]">
                <span className="flex items-center gap-1">
                  <Code className="w-3.5 h-3.5 text-amber-400" />
                  .github/workflows/android-build.yml
                </span>
                <span className="text-emerald-400">CI/CD Ready</span>
              </div>
              <pre className="text-stone-300 leading-5">
{`name: Build NotebookSmart Android & PWA
on:
  push:
    branches: [ main, master ]
  pull_request:
    branches: [ main ]

jobs:
  build-and-package:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: 'npm'
      - name: Install Dependencies
        run: npm ci || npm install
      - name: Build PWA Web Assets
        run: npm run build
      - name: Upload PWA Production Build
        uses: actions/upload-artifact@v4
        with:
          name: notebook-smart-pwa-dist
          path: dist/`}
              </pre>
            </div>

            {/* Quick steps & APK Download */}
            <div className="mt-4 pt-4 border-t border-amber-900/10 dark:border-stone-800 space-y-3 text-xs text-stone-700 dark:text-stone-300">
              <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-500/30 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div>
                  <h5 className="font-bold text-stone-900 dark:text-white text-xs flex items-center gap-1.5">
                    <span>📦 Скачать готовый APK файл для Android</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 uppercase font-semibold">
                      Release APK
                    </span>
                  </h5>
                  <p className="text-[11px] text-stone-600 dark:text-stone-400 mt-0.5">
                    Файл APK автоматически собирается Gradle в GitHub Actions и прикрепляется к каждому релизу
                  </p>
                </div>

                <a
                  href="https://github.com/pippopil/NotebookSmart1/releases/latest"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs transition active:scale-95 shadow-xs flex items-center gap-1 shrink-0 self-start sm:self-auto"
                >
                  <span>Скачать APK</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              <h4 className="font-semibold text-stone-900 dark:text-white flex items-center gap-1.5 pt-1">
                <Layers className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <span>Как устроена сборка в репозитории:</span>
              </h4>
              <ol className="list-decimal list-inside space-y-1 text-stone-600 dark:text-stone-400 pl-1">
                <li>Откройте вкладку <strong>Actions</strong> в <a href="https://github.com/pippopil/NotebookSmart1/actions" target="_blank" rel="noopener noreferrer" className="text-amber-600 dark:text-amber-400 underline font-medium">pippopil/NotebookSmart1</a>.</li>
                <li>При каждом коммите запускается <strong>Build NotebookSmart Android APK & PWA</strong>.</li>
                <li>Gradle компилирует <strong>NotebookSmart-debug.apk</strong> и загружает его в раздел <strong>Artifacts</strong>.</li>
                <li>При публикации тегов и релизов workflow автоматически прикрепляет файл <code>.apk</code> к релизу!</li>
              </ol>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 3: RELEASES & CHANGELOG */}
      {activeSubTab === 'releases' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-stone-900 border border-amber-900/10 dark:border-stone-800 rounded-3xl p-5 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
              <div>
                <div className="flex items-center gap-2">
                  <Sparkles className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                  <h3 className="font-bold text-base text-stone-900 dark:text-white">
                    Постоянно обновляемые релизы
                  </h3>
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-800 dark:text-amber-300 font-mono text-xs font-bold border border-amber-400/30">
                    v{APP_VERSION}
                  </span>
                </div>
                <p className="text-xs text-stone-600 dark:text-stone-400 mt-0.5">
                  Каждый релиз содержит номер версии, дату и подробное описание изменений
                </p>
              </div>

              <a
                href="https://github.com/pippopil/NotebookSmart1/releases"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-stone-800 hover:bg-amber-100 dark:hover:bg-stone-700 text-stone-800 dark:text-stone-200 text-xs font-semibold border border-amber-200 dark:border-stone-700 transition"
              >
                <Github className="w-3.5 h-3.5" />
                <span>Релизы на GitHub</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            <div className="space-y-4">
              {releasesLoading && (
                <div className="text-center py-6 text-xs text-stone-500 dark:text-stone-400">
                  Загрузка истории релизов...
                </div>
              )}
              {releases.map((rel) => (
                <div
                  key={rel.version}
                  className={`p-4 rounded-2xl border transition ${
                    rel.isLatest
                      ? 'bg-amber-50/60 dark:bg-stone-950 border-amber-400/60 dark:border-amber-500/40'
                      : 'bg-stone-50 dark:bg-stone-950/60 border-stone-200 dark:border-stone-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-base text-stone-900 dark:text-white">
                        v{rel.version}
                      </span>
                      {rel.isLatest && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-800 dark:text-emerald-400 border border-emerald-500/30 uppercase">
                          Текущий релиз
                        </span>
                      )}
                    </div>
                    <span className="text-xs text-stone-500 dark:text-stone-400 flex items-center gap-1 font-mono">
                      <Calendar className="w-3 h-3" />
                      {rel.releaseDate}
                    </span>
                  </div>

                  <h4 className="text-sm font-semibold text-amber-900 dark:text-amber-300 mb-2">
                    {rel.title}
                  </h4>

                  <div className="space-y-1 mb-3">
                    {rel.highlights.map((h, i) => (
                      <div key={i} className="flex items-start gap-1.5 text-xs text-stone-700 dark:text-stone-200">
                        <Zap className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                        <span>{h}</span>
                      </div>
                    ))}
                  </div>

                  <div className="pt-2 border-t border-stone-200 dark:border-stone-800/80 space-y-2">
                    {rel.categories.map((cat, idx) => (
                      <div key={idx} className="text-xs">
                        <span className="font-medium text-stone-800 dark:text-stone-300 block mb-1">{cat.name}:</span>
                        <ul className="space-y-0.5 pl-2 text-stone-600 dark:text-stone-400">
                          {cat.items.map((it, itemIdx) => (
                            <li key={itemIdx} className="flex items-start gap-1.5">
                              <span className="text-amber-600 dark:text-amber-400 font-bold">•</span>
                              <span>{it}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 4: BACKUP & RESTORE */}
      {activeSubTab === 'backup' && (
        <div className="bg-white dark:bg-stone-900 border border-amber-900/10 dark:border-stone-800 rounded-3xl p-5 shadow-sm">
          <h3 className="font-bold text-base text-stone-900 dark:text-white mb-2 flex items-center gap-2">
            <Download className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <span>Резервная копия данных</span>
          </h3>
          <p className="text-xs text-stone-600 dark:text-stone-400 mb-4">
            Выгрузите все свои умные заметки, расчеты оплат и списки покупок в файл JSON или восстановите их на новом устройстве.
          </p>

          {backupNotice && (
            <div
              className={`mb-4 p-3 rounded-2xl text-xs font-semibold flex items-center gap-2 ${
                backupNotice.type === 'ok'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                  : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
              }`}
            >
              {backupNotice.type === 'ok' ? (
                <Check className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{backupNotice.text}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="bg-stone-50 dark:bg-stone-950 p-4 rounded-2xl border border-stone-200 dark:border-stone-800 flex flex-col justify-between gap-2.5">
              <div>
                <h4 className="font-semibold text-sm text-stone-900 dark:text-white mb-1">Экспорт заметок</h4>
                <p className="text-xs text-stone-600 dark:text-stone-400">
                  Сохранить все {notes.length} заметок в открытый формат Markdown или JSON-манифест (1:1 восстановление)
                </p>
              </div>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-semibold text-xs shadow-xs transition active:scale-95 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Скачать резервную копию JSON</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const bundle = buildMarkdownExportBundle(notes);
                    triggerTextFileDownload(
                      bundle.markdownDocument,
                      `notebooksmart_notes_${bundle.dateFolder}.md`,
                      'text/markdown;charset=utf-8'
                    );
                    triggerTextFileDownload(
                      JSON.stringify(bundle.manifest, null, 2),
                      `notebooksmart_manifest_${bundle.dateFolder}.json`,
                      'application/json;charset=utf-8'
                    );
                  }}
                  className="flex items-center justify-center gap-2 py-2 px-4 rounded-xl bg-stone-200 hover:bg-stone-300 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-900 dark:text-stone-100 font-semibold text-xs transition active:scale-95 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Markdown (.md) + Манифест (JSON)</span>
                </button>
              </div>
            </div>

            <div className="bg-stone-50 dark:bg-stone-950 p-4 rounded-2xl border border-stone-200 dark:border-stone-800 flex flex-col justify-between">
              <div>
                <h4 className="font-semibold text-sm text-stone-900 dark:text-white mb-1">Импорт заметок</h4>
                <p className="text-xs text-stone-600 dark:text-stone-400 mb-4">
                  Загрузить заметки из файла JSON или открытого manifest.json (1:1)
                </p>
              </div>
              <label className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-amber-100 dark:bg-stone-800 hover:bg-amber-200 dark:hover:bg-stone-700 text-stone-800 dark:text-stone-200 font-semibold text-xs border border-amber-300 dark:border-stone-700 transition cursor-pointer active:scale-95">
                <Upload className="w-4 h-4" />
                <span>Выбрать JSON / manifest.json</span>
                <input
                  type="file"
                  accept=".json"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = (ev) => {
                      handleImportFile(String(ev.target?.result || ''));
                    };
                    reader.readAsText(file, 'UTF-8');
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </label>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
