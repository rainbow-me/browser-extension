import type { PostHogConfig } from 'posthog-js/dist/module.no-external';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  init: vi.fn(),
  capture: vi.fn(),
  identify: vi.fn(),
  optIn: vi.fn(),
  optOut: vi.fn(),
  hydrate: vi.fn<() => Promise<void>>(),
  disabled: false,
  preferenceChanged: (_: boolean): void => undefined,
  warn: vi.fn(),
  error: vi.fn(),
}));

vi.mock('posthog-js/dist/module.no-external', () => ({
  PostHog: class {
    init = mocks.init;
    capture = mocks.capture;
    identify = mocks.identify;
    opt_in_capturing = mocks.optIn;
    opt_out_capturing = mocks.optOut;
  },
}));

vi.mock('~/core/state/currentSettings/analyticsDisabled', () => ({
  useAnalyticsDisabledStore: {
    persist: { hydrationPromise: mocks.hydrate },
    subscribe: (
      _selector: unknown,
      callback: (disabled: boolean) => void,
      options: { fireImmediately: boolean },
    ) => {
      mocks.preferenceChanged = callback;
      if (options.fireImmediately) callback(mocks.disabled);
      return vi.fn();
    },
  },
}));

vi.mock('~/logger', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: mocks.warn,
    error: mocks.error,
  },
  RainbowError: Error,
}));

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  mocks.disabled = false;
  mocks.hydrate.mockResolvedValue(undefined);
  vi.stubEnv('IS_DEV', 'false');
  vi.stubEnv('IS_TESTING', 'false');
  vi.stubEnv('POSTHOG_API_KEY', 'phc_test');
  vi.stubEnv('POSTHOG_HOST', 'https://us.i.posthog.com');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('direct PostHog analytics', () => {
  test('waits for saved consent and preserves early events and identify traits', async () => {
    let hydrate!: () => void;
    mocks.hydrate.mockReturnValue(
      new Promise<void>((resolve) => {
        hydrate = resolve;
      }),
    );
    const { analytics } = await import('.');
    analytics.setDeviceId('existing-device');
    analytics.setWalletContext({
      walletAddressHash: 'hash',
      walletType: 'owned',
    });
    analytics.identify({ ownedAccounts: 2 });
    analytics.track(analytics.event.appCrashed, { error: 'example' });
    expect(mocks.init).not.toHaveBeenCalled();
    expect(mocks.capture).not.toHaveBeenCalled();
    hydrate();
    await Promise.resolve();
    expect(mocks.init).toHaveBeenCalledWith(
      'phc_test',
      expect.objectContaining({
        api_host: 'https://us.i.posthog.com',
        bootstrap: { distinctID: 'existing-device', isIdentifiedID: true },
        autocapture: false,
        capture_pageview: false,
        capture_pageleave: false,
        capture_exceptions: false,
        capture_performance: false,
        disable_session_recording: true,
        disable_surveys: true,
        advanced_disable_flags: true,
        request_batching: false,
      }),
    );
    expect(mocks.identify).toHaveBeenCalledWith(
      'existing-device',
      expect.objectContaining({
        ownedAccounts: 2,
        walletAddressHash: 'hash',
        walletType: 'owned',
      }),
    );
    expect(mocks.capture).toHaveBeenCalledWith(
      'app.crashed',
      expect.objectContaining({
        error: 'example',
        walletAddressHash: 'hash',
        walletType: 'owned',
        $app_name: 'Rainbow Browser Extension',
        $app_version: expect.any(String),
        app: { version: expect.any(String) },
        timezone: expect.any(String),
      }),
    );
  });

  test('waits for a stable device ID, then flushes once', async () => {
    const { analytics } = await import('.');
    analytics.track(analytics.event.commandKOpened);
    expect(mocks.init).not.toHaveBeenCalled();
    analytics.setDeviceId('persisted-device');
    analytics.setDeviceId('persisted-device');
    expect(mocks.init).toHaveBeenCalledTimes(1);
    expect(mocks.capture).toHaveBeenCalledTimes(1);
  });

  test.each([false, true])(
    'resolves startup wallet metadata without replacing known context: %s',
    async (hasWalletContext) => {
      const { analytics } = await import('.');
      const originalWallet = {
        walletAddressHash: 'original-wallet',
        walletType: 'watched' as const,
      };
      const resolvedWallet = {
        walletAddressHash: 'resolved-wallet',
        walletType: 'owned' as const,
      };
      if (hasWalletContext) analytics.setWalletContext(originalWallet);
      analytics.track(analytics.event.popupOpened);
      analytics.screen('home', { source: 'startup' });
      analytics.identify({ ownedAccounts: 2 });
      expect(mocks.capture).not.toHaveBeenCalled();

      analytics.setWalletContext(resolvedWallet);
      analytics.setDeviceId('persisted-device');
      const expectedWallet = hasWalletContext ? originalWallet : resolvedWallet;
      expect(mocks.capture).toHaveBeenCalledWith(
        'popup.opened',
        expect.objectContaining(expectedWallet),
      );
      expect(mocks.capture).toHaveBeenCalledWith(
        '$screen',
        expect.objectContaining({
          ...expectedWallet,
          $screen_name: 'home',
          source: 'startup',
        }),
      );
      expect(mocks.identify).toHaveBeenCalledWith(
        'persisted-device',
        expect.objectContaining({ ...expectedWallet, ownedAccounts: 2 }),
      );
    },
  );

  test('preserves explicit wallet overrides when startup events flush', async () => {
    const { analytics } = await import('.');
    const walletContext = {
      walletAddressHash: 'explicit-wallet',
      walletType: 'hardware' as const,
    };
    analytics.track(analytics.event.popupOpened, undefined, walletContext);
    analytics.screen('send', { source: 'startup' }, walletContext);
    analytics.setWalletContext({
      walletAddressHash: 'resolved-wallet',
      walletType: 'owned',
    });
    analytics.setDeviceId('persisted-device');
    expect(mocks.capture).toHaveBeenCalledTimes(2);
    for (const [, properties] of mocks.capture.mock.calls) {
      expect(properties).toEqual(expect.objectContaining(walletContext));
    }
  });

  test('preserves screen names, event properties, and explicit wallet context', async () => {
    const { analytics } = await import('.');
    analytics.setDeviceId('device');
    analytics.setWalletContext({
      walletAddressHash: 'default',
      walletType: 'owned',
    });
    analytics.screen(
      'send',
      { source: 'home' },
      { walletAddressHash: 'override', walletType: 'hardware' },
    );
    expect(mocks.capture).toHaveBeenCalledWith(
      '$screen',
      expect.objectContaining({
        $screen_name: 'send',
        source: 'home',
        walletAddressHash: 'override',
        walletType: 'hardware',
      }),
    );
    analytics.track(
      analytics.event.appCrashed,
      { error: 'example' },
      { walletAddressHash: 'event-wallet' },
    );
    expect(mocks.capture).toHaveBeenLastCalledWith(
      'app.crashed',
      expect.objectContaining({
        error: 'example',
        walletAddressHash: 'event-wallet',
        walletType: 'owned',
      }),
    );
  });

  test('saved opt-out prevents initialization and discards startup events', async () => {
    let hydrate!: () => void;
    mocks.hydrate.mockReturnValue(
      new Promise<void>((resolve) => {
        hydrate = resolve;
      }),
    );
    mocks.disabled = true;
    const { analytics } = await import('.');
    analytics.setDeviceId('device');
    analytics.track(analytics.event.commandKOpened);
    hydrate();
    await Promise.resolve();
    expect(mocks.init).not.toHaveBeenCalled();
    mocks.preferenceChanged(false);
    expect(mocks.init).toHaveBeenCalledTimes(1);
    expect(mocks.capture).not.toHaveBeenCalled();
    analytics.track(analytics.event.commandKOpened);
    expect(mocks.capture).toHaveBeenCalledTimes(1);
  });

  test('synced opt-out blocks all methods and opt-in resumes without replay', async () => {
    const { analytics } = await import('.');
    analytics.setDeviceId('device');
    const config = mocks.init.mock.calls[0][1] as PostHogConfig;
    const beforeSend = config.before_send as (event: unknown) => unknown;
    const event = { event: 'commandK.opened' };
    expect(beforeSend(event)).toEqual(event);
    mocks.preferenceChanged(true);
    expect(mocks.optOut).toHaveBeenCalledTimes(1);
    expect(beforeSend(event)).toBeNull();
    analytics.track(analytics.event.commandKOpened);
    analytics.identify({ ownedAccounts: 1 });
    analytics.screen('send');
    expect(mocks.capture).not.toHaveBeenCalled();
    expect(mocks.identify).not.toHaveBeenCalled();
    mocks.preferenceChanged(false);
    expect(mocks.optIn).toHaveBeenLastCalledWith({ captureEventName: false });
    expect(mocks.capture).not.toHaveBeenCalled();
    analytics.track(analytics.event.commandKOpened);
    expect(mocks.capture).toHaveBeenCalledTimes(1);
    expect(mocks.init).toHaveBeenCalledTimes(1);
  });

  test.each(['IS_DEV', 'IS_TESTING'])(
    '%s disables initialization and all events',
    async (flag) => {
      vi.stubEnv(flag, 'true');
      const { analytics } = await import('.');
      analytics.enable();
      analytics.setDeviceId('device');
      analytics.identify();
      analytics.screen('send');
      analytics.track(analytics.event.commandKOpened);
      expect(mocks.init).not.toHaveBeenCalled();
      expect(mocks.capture).not.toHaveBeenCalled();
      expect(mocks.identify).not.toHaveBeenCalled();
    },
  );

  test.each(['POSTHOG_API_KEY', 'POSTHOG_HOST'])(
    'missing %s disables analytics safely',
    async (key) => {
      vi.stubEnv(key, '');
      const { analytics } = await import('.');
      analytics.setDeviceId('device');
      analytics.track(analytics.event.commandKOpened);
      expect(mocks.init).not.toHaveBeenCalled();
      expect(mocks.warn).toHaveBeenCalledOnce();
    },
  );

  test('initialization failure does not break wallet callers', async () => {
    mocks.init.mockImplementation(() => {
      throw new Error('SDK failure');
    });
    const { analytics } = await import('.');
    expect(() => analytics.setDeviceId('device')).not.toThrow();
    analytics.track(analytics.event.commandKOpened);
    expect(analytics.disabled).toBe(true);
    expect(mocks.capture).not.toHaveBeenCalled();
    expect(mocks.error).toHaveBeenCalledOnce();
  });

  test('preference read failure fails closed', async () => {
    mocks.hydrate.mockRejectedValue(new Error('storage failure'));
    const { analytics } = await import('.');
    analytics.setDeviceId('device');
    analytics.track(analytics.event.commandKOpened);
    expect(analytics.disabled).toBe(true);
    expect(mocks.init).not.toHaveBeenCalled();
    expect(mocks.error).toHaveBeenCalledOnce();
  });
});

test('real extension-safe SDK sends only explicit events with stable identity and no popup URL', async () => {
  vi.useFakeTimers();
  const fetch = vi
    .fn()
    .mockResolvedValue({ status: 200, text: async () => '{}' });
  vi.stubGlobal('fetch', fetch);
  window.history.replaceState(
    null,
    '',
    '/popup.html?address=private-address#private-route',
  );
  const { analytics } = await import('.');
  analytics.setDeviceId('persisted-device');
  const config = mocks.init.mock.calls[0][1] as PostHogConfig;
  const { PostHog } = await vi.importActual<
    typeof import('posthog-js/dist/module.no-external')
  >('posthog-js/dist/module.no-external');
  const client = new PostHog();
  try {
    client.init('phc_test', { ...config, opt_out_useragent_filter: true });
    client.opt_in_capturing({ captureEventName: false });
    expect(fetch).not.toHaveBeenCalled();
    const result = client.capture('commandK.opened', {
      walletAddressHash: 'hash',
    });
    expect(result?.properties).toMatchObject({
      distinct_id: 'persisted-device',
      walletAddressHash: 'hash',
    });
    expect(JSON.stringify(result)).not.toContain('private-address');
    expect(JSON.stringify(result)).not.toContain('private-route');
    expect(result?.properties).not.toHaveProperty('$initial_current_url');
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    expect(String(fetch.mock.calls[0][0])).toMatch(
      /^https:\/\/us\.i\.posthog\.com\/e\//,
    );
    client.opt_out_capturing();
    expect(client.capture('commandK.opened')).toBeUndefined();
    expect(fetch).toHaveBeenCalledOnce();
    client.opt_in_capturing({ captureEventName: false });
    expect(client.capture('commandK.opened')?.properties.distinct_id).toBe(
      'persisted-device',
    );
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  } finally {
    client.opt_out_capturing();
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
