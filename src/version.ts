export interface ReleaseNote {
  version: string;
  releaseDate: string;
  isLatest?: boolean;
  title: string;
  highlights: string[];
  categories: {
    name: string;
    icon: string;
    items: string[];
  }[];
}

export const APP_VERSION = '2.0.7';
export const APP_BUILD = 207;
export const APP_RELEASE_DATE = '29 декабря 2026';

let cachedReleasesPromise: Promise<ReleaseNote[]> | null = null;

/**
 * Lazily loads the full release history from public/releases-history.json
 * so the 80 KB changelog never bloats the initial startup bundle.
 */
export function loadReleasesHistory(): Promise<ReleaseNote[]> {
  if (cachedReleasesPromise) return cachedReleasesPromise;
  cachedReleasesPromise = fetch('/releases-history.json')
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json() as Promise<ReleaseNote[]>;
    })
    .catch((err) => {
      cachedReleasesPromise = null;
      throw err;
    });
  return cachedReleasesPromise;
}
