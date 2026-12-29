import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  DEFAULT_SECURITY_CONFIG,
  SECURITY_CONFIG_KEY,
  hashPasscode,
  isAutoLockExpired,
  loadSecurityConfig,
  removePasscode,
  saveSecurityConfig,
  setPasscode,
  verifyPasscode,
} from './security';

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

describe('security service — passcode hashing, config persistence, and auto-lock', () => {
  const originalLocalStorage = globalThis.localStorage;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(globalThis, 'localStorage', {
      value: originalLocalStorage,
      configurable: true,
      writable: true,
    });
  });

  it('returns default config when empty or corrupted JSON is stored', () => {
    expect(loadSecurityConfig()).toEqual(DEFAULT_SECURITY_CONFIG);

    localStorage.setItem(SECURITY_CONFIG_KEY, '{corrupt json');
    const warnSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(loadSecurityConfig()).toEqual(DEFAULT_SECURITY_CONFIG);
    expect(warnSpy).toHaveBeenCalled();
  });

  it('saves and merges partial security configuration cleanly', () => {
    saveSecurityConfig({ ...DEFAULT_SECURITY_CONFIG, protectArchive: true, autoLockMinutes: 15 });
    const loaded = loadSecurityConfig();
    expect(loaded.protectArchive).toBe(true);
    expect(loaded.autoLockMinutes).toBe(15);
    expect(loaded.protectFinance).toBe(true);
  });

  it('hashes passcodes deterministically with salt and differentiates different salts', async () => {
    const h1 = await hashPasscode('1234', 'salt-a');
    const h2 = await hashPasscode('1234', 'salt-a');
    const h3 = await hashPasscode('1234', 'salt-b');
    const h4 = await hashPasscode('5678', 'salt-a');

    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(h1).not.toBe(h4);
  });

  it('sets, verifies, and removes passcode cleanly', async () => {
    const configured = await setPasscode('2468');
    expect(configured.isPasscodeSet).toBe(true);
    expect(configured.passcodeHash).toBeTruthy();
    expect(configured.passcodeSalt).toBeTruthy();

    expect(await verifyPasscode('2468')).toBe(true);
    expect(await verifyPasscode('0000')).toBe(false);

    const cleared = removePasscode({ ...configured, biometricEnabled: true, credentialId: 'cred-1' });
    expect(cleared.isPasscodeSet).toBe(false);
    expect(cleared.passcodeHash).toBeUndefined();
    expect(cleared.passcodeSalt).toBeUndefined();
    expect(cleared.biometricEnabled).toBe(false);
    expect(cleared.credentialId).toBeUndefined();
    expect(await verifyPasscode('2468')).toBe(false);
  });

  it('evaluates auto-lock timeouts correctly for -1, 0, missing, and positive durations', () => {
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now);

    expect(isAutoLockExpired(0, 5)).toBe(true);
    expect(isAutoLockExpired(now - 60_000, -1)).toBe(false);
    expect(isAutoLockExpired(now, 0)).toBe(true);
    expect(isAutoLockExpired(now - 4 * 60_000, 5)).toBe(false);
    expect(isAutoLockExpired(now - 5 * 60_000, 5)).toBe(true);
  });
});
