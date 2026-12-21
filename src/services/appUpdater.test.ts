import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  compareSemver,
  pickBestApkAsset,
  checkAndApplyAppUpdate,
  GITHUB_RELEASES_PAGE,
} from './appUpdater';

describe('appUpdater', () => {
  const originalFetch = globalThis.fetch;
  const originalWindow = globalThis.window;

  beforeEach(() => {
    vi.restoreAllMocks();
    if (typeof globalThis.window === 'undefined') {
      (globalThis as unknown as { window: Record<string, unknown> }).window = {
        location: { reload: vi.fn() },
      };
    }
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) {
      delete (globalThis as unknown as { window?: unknown }).window;
    } else {
      globalThis.window = originalWindow;
    }
  });

  it('compares semver strings accurately', () => {
    expect(compareSemver('2.0.6', '2.0.5')).toBeGreaterThan(0);
    expect(compareSemver('v2.1.0', '2.0.9')).toBeGreaterThan(0);
    expect(compareSemver('v2.0.6', '2.0.6')).toBe(0);
    expect(compareSemver('2.0.4', '2.0.5')).toBeLessThan(0);
  });

  it('prefers versioned APK over generic debug APK', () => {
    const url = pickBestApkAsset([
      {
        name: 'NotebookSmart-debug.apk',
        browser_download_url: 'https://example.com/NotebookSmart-debug.apk',
      },
      {
        name: 'NotebookSmart-v2.0.7.apk',
        browser_download_url: 'https://example.com/NotebookSmart-v2.0.7.apk',
      },
    ]);
    expect(url).toBe('https://example.com/NotebookSmart-v2.0.7.apk');
  });

  it('detects a newer release from /releases/latest', async () => {
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/releases/latest')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            tag_name: 'v9.9.9',
            published_at: '2026-12-20T14:00:00Z',
            html_url: 'https://github.com/pippopil/NotebookSmart1/releases/tag/v9.9.9',
            assets: [
              {
                name: 'NotebookSmart-debug.apk',
                browser_download_url: 'https://example.com/debug.apk',
              },
              {
                name: 'NotebookSmart-v9.9.9.apk',
                browser_download_url: 'https://example.com/v9.9.9.apk',
              },
            ],
          }),
        });
      }
      return Promise.resolve({ ok: true, status: 200 });
    }) as typeof fetch;

    const result = await checkAndApplyAppUpdate();
    expect(result.success).toBe(true);
    expect(result.hasNewVersion).toBe(true);
    expect(result.latestVersion).toBe('9.9.9');
    expect(result.apkUrl).toBe('https://example.com/v9.9.9.apk');
  });

  it('falls back to /releases list when /releases/latest returns 404', async () => {
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/releases/latest')) {
        return Promise.resolve({ ok: false, status: 404 });
      }
      if (url.includes('/releases?per_page=10')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => [
            { tag_name: 'v2.0.5', draft: false, prerelease: false },
            {
              tag_name: 'v9.1.0',
              draft: false,
              prerelease: true,
              html_url: 'https://github.com/pippopil/NotebookSmart1/releases/tag/v9.1.0',
            },
          ],
        });
      }
      return Promise.resolve({ ok: true, status: 200 });
    }) as typeof fetch;

    const result = await checkAndApplyAppUpdate();
    expect(result.success).toBe(true);
    expect(result.hasNewVersion).toBe(false);
    expect(result.latestVersion).toBe('2.0.5');
  });

  it('reports an honest failure instead of up-to-date on GitHub API 403', async () => {
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/releases/latest')) {
        return Promise.resolve({ ok: false, status: 403 });
      }
      return Promise.resolve({ ok: true, status: 200 });
    }) as typeof fetch;

    const result = await checkAndApplyAppUpdate();
    expect(result.success).toBe(false);
    expect(result.hasNewVersion).toBe(false);
    expect(result.releaseUrl).toBe(GITHUB_RELEASES_PAGE);
    expect(result.message).toContain('403');
  });
});
