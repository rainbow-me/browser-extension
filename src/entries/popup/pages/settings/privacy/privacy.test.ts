import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ init: vi.fn(), error: vi.fn() }));

vi.mock('posthog-js/dist/module.no-external', () => ({
  PostHog: class {
    init = mocks.init;
    opt_in_capturing = vi.fn();
    opt_out_capturing = vi.fn();
    capture = vi.fn();
  },
}));
vi.mock('~/logger', () => ({
  logger: { debug: vi.fn(), warn: vi.fn(), error: mocks.error },
  RainbowError: Error,
}));
vi.mock('~/core/languages', () => ({ i18n: { t: (key: string) => key } }));
vi.mock('~/design-system', () => ({ Box: 'div', Symbol: 'span' }));
vi.mock('~/design-system/components/Toggle/Toggle', () => ({
  Toggle: 'input',
}));
vi.mock('~/entries/popup/components/Menu/Menu', () => ({ Menu: 'div' }));
vi.mock('~/entries/popup/components/Menu/MenuContainer', () => ({
  MenuContainer: 'div',
}));
vi.mock('~/entries/popup/components/Menu/MenuItem', () => ({
  MenuItem: Object.assign(() => null, {
    Title: 'span',
    Description: 'span',
    Selection: 'span',
  }),
}));
vi.mock('~/entries/popup/hooks/useRainbowNavigate', () => ({
  useRainbowNavigate: () => vi.fn(),
}));
vi.mock('./confirmPasswordPrompt', () => ({
  ConfirmPasswordPrompt: () => null,
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

test('opening Privacy preserves opt-out after the consent storage read fails', async () => {
  vi.stubEnv('IS_DEV', 'false');
  vi.stubEnv('IS_TESTING', 'false');
  vi.stubEnv('POSTHOG_API_KEY', 'phc_test');
  vi.stubEnv('POSTHOG_HOST', 'https://us.i.posthog.com');
  let rejectRead!: (error: Error) => void;
  const failedRead = new Promise<Record<string, unknown>>((_, reject) => {
    rejectRead = reject;
  });
  const { getSyncedStorage } = await import('~/core/state/_internal');
  const { storage } = getSyncedStorage({
    area: 'local',
    storageKeyPrefix: 'rainbow.zustand.',
  });
  const get = storage.get.bind(storage);
  vi.spyOn(storage, 'get').mockImplementation((key) =>
    key === 'analyticsDisabled' ? failedRead : get(key),
  );

  const { analytics } = await import('~/analytics');
  analytics.setDeviceId('persisted-device');
  rejectRead(new Error('Consent storage unavailable'));
  await waitFor(() => expect(mocks.error).toHaveBeenCalledOnce());
  expect(analytics.disabled).toBe(true);

  const { Privacy } = await import('./privacy');
  renderHook(Privacy);

  expect(analytics.disabled).toBe(true);
  expect(mocks.init).not.toHaveBeenCalled();
});
