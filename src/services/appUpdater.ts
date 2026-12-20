import { APP_VERSION } from '../version';

/**
 * In-App Application Updater Service
 * Checks both Service Worker updates (for PWA) and the latest GitHub Release
 * so users know when a newer APK or web version is published.
 */

const GITHUB_RELEASES_API =
  'https://api.github.com/repos/pippopil/NotebookSmart1/releases/latest';

export interface UpdateStatus {
  isChecking: boolean;
  isUpdateAvailable: boolean;
  message: string | null;
  lastChecked: number;
  latestVersion?: string;
  releaseDate?: string;
  releaseUrl?: string;
  apkUrl?: string;
}

export interface UpdateCheckResult {
  success: boolean;
  message: string;
  hasNewVersion: boolean;
  latestVersion?: string;
  releaseDate?: string;
  releaseUrl?: string;
  apkUrl?: string;
}

type UpdateListener = (status: UpdateStatus) => void;
const listeners: Set<UpdateListener> = new Set();

let currentStatus: UpdateStatus = {
  isChecking: false,
  isUpdateAvailable: false,
  message: null,
  lastChecked: Date.now(),
};

function notify() {
  listeners.forEach((l) => l({ ...currentStatus }));
}

export function subscribeToAppUpdates(listener: UpdateListener): () => void {
  listeners.add(listener);
  listener({ ...currentStatus });
  return () => {
    listeners.delete(listener);
  };
}

function normalizeVersion(raw: string): number[] {
  return raw
    .trim()
    .replace(/^v/i, '')
    .split(/[^0-9]+/)
    .filter(Boolean)
    .slice(0, 3)
    .map((n) => Number.parseInt(n, 10) || 0);
}

/**
 * Returns >0 if a > b, <0 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const pa = normalizeVersion(a);
  const pb = normalizeVersion(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da !== db) return da - db;
  }
  return 0;
}

function formatReleaseDateRu(iso?: string): string | undefined {
  if (!iso) return undefined;
  try {
    return new Date(iso).toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return undefined;
  }
}

/**
 * Initiates an in-app check for Service Worker updates and latest GitHub Release.
 */
export async function checkAndApplyAppUpdate(): Promise<UpdateCheckResult> {
  if (typeof window === 'undefined') {
    return {
      success: false,
      message: 'Окружение не поддерживает обновление',
      hasNewVersion: false,
    };
  }

  currentStatus = {
    ...currentStatus,
    isChecking: true,
    message: 'Проверка обновлений...',
  };
  notify();

  try {
    // 1. Check Service Worker registrations for PWA updates
    let swUpdated = false;
    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      for (const reg of registrations) {
        try {
          await reg.update();
          if (reg.waiting) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
            swUpdated = true;
          }
        } catch {
          // Continue checking
        }
      }
    }

    // 2. Check latest GitHub Release (gracefully ignore 404/rate-limit/offline)
    let latestVersion: string | undefined;
    let releaseDate: string | undefined;
    let releaseUrl: string | undefined;
    let apkUrl: string | undefined;
    let hasNewerGitHubRelease = false;

    try {
      const ghRes = await fetch(GITHUB_RELEASES_API, {
        cache: 'no-store',
        headers: { Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(5000),
      });
      if (ghRes.ok) {
        const data = await ghRes.json();
        const tag = typeof data?.tag_name === 'string' ? data.tag_name : '';
        if (tag) {
          const cleanTag = tag.replace(/^v/i, '');
          latestVersion = cleanTag;
          releaseDate = formatReleaseDateRu(data?.published_at);
          releaseUrl =
            typeof data?.html_url === 'string'
              ? data.html_url
              : 'https://github.com/pippopil/NotebookSmart1/releases/latest';
          if (Array.isArray(data?.assets)) {
            const apkAsset = data.assets.find(
              (a: any) =>
                typeof a?.name === 'string' &&
                a.name.toLowerCase().endsWith('.apk') &&
                typeof a?.browser_download_url === 'string'
            );
            if (apkAsset) {
              apkUrl = apkAsset.browser_download_url;
            }
          }
          if (compareSemver(cleanTag, APP_VERSION) > 0) {
            hasNewerGitHubRelease = true;
          }
        }
      }
    } catch {
      // GitHub API may be unreachable offline or for private repositories
    }

    // 3. Ping backend health endpoint if running on web server
    try {
      await fetch(`/api/health?t=${Date.now()}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
      });
    } catch {
      // Ignore in standalone Android APK / offline mode
    }

    // 4. Clean legacy cache revisions
    if ('caches' in window) {
      const keys = await caches.keys();
      for (const key of keys) {
        if (key.includes('old') || key.includes('v1')) {
          await caches.delete(key);
        }
      }
    }

    const now = Date.now();

    if (swUpdated) {
      const msg = 'Доступна новая веб-версия! Перезагрузка...';
      currentStatus = {
        isChecking: false,
        isUpdateAvailable: true,
        message: msg,
        lastChecked: now,
        latestVersion,
        releaseDate,
        releaseUrl,
        apkUrl,
      };
      notify();
      setTimeout(() => {
        window.location.reload();
      }, 1000);
      return {
        success: true,
        message: msg,
        hasNewVersion: true,
        latestVersion,
        releaseDate,
        releaseUrl,
        apkUrl,
      };
    }

    if (hasNewerGitHubRelease && latestVersion) {
      const dateSuffix = releaseDate ? ` от ${releaseDate}` : '';
      const msg = `Доступна новая версия v${latestVersion}${dateSuffix} (сейчас v${APP_VERSION}).`;
      currentStatus = {
        isChecking: false,
        isUpdateAvailable: true,
        message: msg,
        lastChecked: now,
        latestVersion,
        releaseDate,
        releaseUrl,
        apkUrl,
      };
      notify();
      return {
        success: true,
        message: msg,
        hasNewVersion: true,
        latestVersion,
        releaseDate,
        releaseUrl,
        apkUrl,
      };
    }

    const dateSuffix = releaseDate ? ` (релиз от ${releaseDate})` : '';
    const msg = latestVersion
      ? `У вас актуальная версия v${APP_VERSION}${dateSuffix}`
      : `У вас установлена актуальная версия v${APP_VERSION}`;
    currentStatus = {
      isChecking: false,
      isUpdateAvailable: false,
      message: msg,
      lastChecked: now,
      latestVersion,
      releaseDate,
      releaseUrl,
      apkUrl,
    };
    notify();

    return {
      success: true,
      message: msg,
      hasNewVersion: false,
      latestVersion,
      releaseDate,
      releaseUrl,
      apkUrl,
    };
  } catch (err: any) {
    const msg = 'Ошибка проверки обновления. Проверьте интернет-соединение.';
    currentStatus = {
      ...currentStatus,
      isChecking: false,
      message: msg,
    };
    notify();
    return {
      success: false,
      message: err?.message || msg,
      hasNewVersion: false,
    };
  }
}
