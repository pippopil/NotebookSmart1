import { APP_VERSION } from '../version';

/**
 * In-App Application Updater Service
 * Checks both Service Worker updates (for PWA) and the latest GitHub Release
 * so users know when a newer APK or web version is published.
 */

export const GITHUB_REPO_SLUG = 'pippopil/NotebookSmart1';
export const GITHUB_RELEASES_PAGE = `https://github.com/${GITHUB_REPO_SLUG}/releases/latest`;
const GITHUB_RELEASES_LATEST_API = `https://api.github.com/repos/${GITHUB_REPO_SLUG}/releases/latest`;
const GITHUB_RELEASES_LIST_API = `https://api.github.com/repos/${GITHUB_REPO_SLUG}/releases?per_page=10`;
const REQUEST_TIMEOUT_MS = 7000;

export interface UpdateStatus {
  isChecking: boolean;
  isUpdateAvailable: boolean;
  hasError: boolean;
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
  errorReason?: string;
}

export interface CheckUpdateOptions {
  /** When true, avoids showing transient "checking..." / "up to date" notifications */
  silent?: boolean;
}

interface GitHubAsset {
  name?: string;
  browser_download_url?: string;
}

interface GitHubRelease {
  tag_name?: string;
  html_url?: string;
  published_at?: string;
  updated_at?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: GitHubAsset[];
}

type UpdateListener = (status: UpdateStatus) => void;
const listeners: Set<UpdateListener> = new Set();

let currentStatus: UpdateStatus = {
  isChecking: false,
  isUpdateAvailable: false,
  hasError: false,
  message: null,
  lastChecked: 0,
};

let inFlightCheck: Promise<UpdateCheckResult> | null = null;

function notify() {
  const snapshot = { ...currentStatus };
  listeners.forEach((l) => l(snapshot));
}

export function getAppUpdateStatus(): UpdateStatus {
  return { ...currentStatus };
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

/**
 * Picks the best downloadable APK asset from a GitHub Release,
 * preferring the versioned APK over the generic debug filename.
 */
export function pickBestApkAsset(assets?: GitHubAsset[]): string | undefined {
  if (!Array.isArray(assets)) return undefined;
  const apkAssets = assets.filter(
    (a) =>
      typeof a?.name === 'string' &&
      a.name.toLowerCase().endsWith('.apk') &&
      typeof a?.browser_download_url === 'string'
  );
  if (apkAssets.length === 0) return undefined;
  const versioned = apkAssets.find((a) => /v?\d+\.\d+\.\d+/i.test(a.name || ''));
  return (versioned || apkAssets[0]).browser_download_url;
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
 * Compatible fetch with timeout using AbortController so older Android WebViews
 * that lack AbortSignal.timeout() never throw TypeError.
 */
async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  if (typeof AbortController === 'undefined') {
    return fetch(url, init);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

interface FetchReleaseOutcome {
  release: GitHubRelease | null;
  errorReason?: string;
}

async function fetchLatestGitHubRelease(): Promise<FetchReleaseOutcome> {
  const headers: HeadersInit = { Accept: 'application/vnd.github+json' };

  try {
    const latestRes = await fetchWithTimeout(
      GITHUB_RELEASES_LATEST_API,
      { cache: 'no-store', headers },
      REQUEST_TIMEOUT_MS
    );

    if (latestRes.ok) {
      const data = (await latestRes.json()) as GitHubRelease;
      if (data && typeof data.tag_name === 'string' && data.tag_name.trim()) {
        return { release: data };
      }
    }

    // Fallback to /releases list if /releases/latest returns 404 (e.g. only prereleases exist)
    if (latestRes.status === 404) {
      const listRes = await fetchWithTimeout(
        GITHUB_RELEASES_LIST_API,
        { cache: 'no-store', headers },
        REQUEST_TIMEOUT_MS
      );
      if (listRes.ok) {
        const list = (await listRes.json()) as GitHubRelease[];
        if (Array.isArray(list)) {
          const candidates = list.filter(
            (r) => !r.draft && typeof r.tag_name === 'string' && r.tag_name.trim()
          );
          const stable = candidates.filter((r) => !r.prerelease);
          const pool = stable.length > 0 ? stable : candidates;
          if (pool.length > 0) {
            pool.sort((a, b) => compareSemver(b.tag_name || '', a.tag_name || ''));
            return { release: pool[0] };
          }
          return { release: null, errorReason: 'В репозитории пока нет опубликованных релизов' };
        }
      }
      return { release: null, errorReason: `HTTP ${listRes.status}` };
    }

    if (latestRes.status === 403) {
      return { release: null, errorReason: 'Лимит запросов GitHub API (HTTP 403)' };
    }

    return { release: null, errorReason: `Ошибка GitHub API (HTTP ${latestRes.status})` };
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'name' in err && err.name === 'AbortError') {
      return { release: null, errorReason: 'Превышено время ожидания GitHub' };
    }
    return { release: null, errorReason: 'Нет соединения с GitHub' };
  }
}

/**
 * Initiates an in-app check for Service Worker updates and latest GitHub Release.
 */
export async function checkAndApplyAppUpdate(
  options: CheckUpdateOptions = {}
): Promise<UpdateCheckResult> {
  if (typeof window === 'undefined') {
    return {
      success: false,
      message: 'Окружение не поддерживает обновление',
      hasNewVersion: false,
    };
  }

  if (inFlightCheck) {
    return inFlightCheck;
  }

  const run = (async (): Promise<UpdateCheckResult> => {
    const silent = Boolean(options.silent);

    if (!silent) {
      currentStatus = {
        ...currentStatus,
        isChecking: true,
        hasError: false,
        message: 'Проверка обновлений...',
      };
      notify();
    }

    try {
      // 1. Check Service Worker registrations for PWA updates
      let swUpdated = false;
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        try {
          const registrations = await navigator.serviceWorker.getRegistrations();
          for (const reg of registrations) {
            try {
              await reg.update();
              if (reg.waiting) {
                reg.waiting.postMessage({ type: 'SKIP_WAITING' });
                swUpdated = true;
              }
            } catch {
              // Continue checking other registrations
            }
          }
        } catch {
          // Ignore Service Worker lookup errors in restricted WebViews
        }
      }

      // 2. Check latest GitHub Release (with fallback to /releases list)
      let latestVersion: string | undefined;
      let releaseDate: string | undefined;
      let releaseUrl: string | undefined;
      let apkUrl: string | undefined;
      let hasNewerGitHubRelease = false;

      const { release, errorReason } = await fetchLatestGitHubRelease();
      if (release?.tag_name) {
        const cleanTag = release.tag_name.trim().replace(/^v/i, '');
        latestVersion = cleanTag;
        releaseDate = formatReleaseDateRu(release.published_at || release.updated_at);
        releaseUrl =
          typeof release.html_url === 'string' && release.html_url.trim()
            ? release.html_url
            : GITHUB_RELEASES_PAGE;
        apkUrl = pickBestApkAsset(release.assets);
        if (compareSemver(cleanTag, APP_VERSION) > 0) {
          hasNewerGitHubRelease = true;
        }
      }

      // 3. Ping backend health endpoint if running on web server
      try {
        await fetchWithTimeout(
          `/api/health?t=${Date.now()}`,
          {
            cache: 'no-store',
            headers: { 'Cache-Control': 'no-cache' },
          },
          3000
        );
      } catch {
        // Ignore in standalone Android APK / offline mode
      }

      // 4. Clean legacy cache revisions
      if ('caches' in window) {
        try {
          const keys = await caches.keys();
          for (const key of keys) {
            if (key.includes('old') || key.includes('v1')) {
              await caches.delete(key);
            }
          }
        } catch {
          // Ignore cache cleanup errors
        }
      }

      const now = Date.now();

      if (swUpdated) {
        const msg = 'Доступна новая веб-версия! Перезагрузка...';
        currentStatus = {
          isChecking: false,
          isUpdateAvailable: true,
          hasError: false,
          message: msg,
          lastChecked: now,
          latestVersion,
          releaseDate,
          releaseUrl: releaseUrl || GITHUB_RELEASES_PAGE,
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
          releaseUrl: releaseUrl || GITHUB_RELEASES_PAGE,
          apkUrl,
        };
      }

      if (hasNewerGitHubRelease && latestVersion) {
        const dateSuffix = releaseDate ? ` от ${releaseDate}` : '';
        const msg = `Доступна новая версия v${latestVersion}${dateSuffix} (сейчас v${APP_VERSION}).`;
        currentStatus = {
          isChecking: false,
          isUpdateAvailable: true,
          hasError: false,
          message: msg,
          lastChecked: now,
          latestVersion,
          releaseDate,
          releaseUrl: releaseUrl || GITHUB_RELEASES_PAGE,
          apkUrl,
        };
        notify();
        return {
          success: true,
          message: msg,
          hasNewVersion: true,
          latestVersion,
          releaseDate,
          releaseUrl: releaseUrl || GITHUB_RELEASES_PAGE,
          apkUrl,
        };
      }

      if (!latestVersion && errorReason) {
        const msg = `Не удалось проверить обновления на GitHub: ${errorReason}. Текущая версия: v${APP_VERSION}.`;
        currentStatus = {
          isChecking: false,
          isUpdateAvailable: false,
          hasError: true,
          message: silent ? null : msg,
          lastChecked: now,
          releaseUrl: GITHUB_RELEASES_PAGE,
        };
        notify();
        return {
          success: false,
          message: msg,
          hasNewVersion: false,
          releaseUrl: GITHUB_RELEASES_PAGE,
          errorReason,
        };
      }

      const dateSuffix = releaseDate ? ` (релиз от ${releaseDate})` : '';
      const msg = latestVersion
        ? `У вас актуальная версия v${APP_VERSION}${dateSuffix}`
        : `У вас установлена актуальная версия v${APP_VERSION}`;
      currentStatus = {
        isChecking: false,
        isUpdateAvailable: false,
        hasError: false,
        message: silent ? null : msg,
        lastChecked: now,
        latestVersion,
        releaseDate,
        releaseUrl: releaseUrl || GITHUB_RELEASES_PAGE,
        apkUrl,
      };
      notify();

      return {
        success: true,
        message: msg,
        hasNewVersion: false,
        latestVersion,
        releaseDate,
        releaseUrl: releaseUrl || GITHUB_RELEASES_PAGE,
        apkUrl,
      };
    } catch (err: unknown) {
      const msg = 'Ошибка проверки обновления. Проверьте интернет-соединение.';
      currentStatus = {
        ...currentStatus,
        isChecking: false,
        hasError: true,
        message: silent ? null : msg,
        releaseUrl: GITHUB_RELEASES_PAGE,
      };
      notify();
      return {
        success: false,
        message: err instanceof Error ? err.message : msg,
        hasNewVersion: false,
        releaseUrl: GITHUB_RELEASES_PAGE,
      };
    } finally {
      inFlightCheck = null;
    }
  })();

  inFlightCheck = run;
  return run;
}
