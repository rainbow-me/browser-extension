import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { TelemetryIdentifier } from '.';

const mocks = vi.hoisted(() => ({
  hydrate: vi.fn<() => Promise<void>>(),
  setDeviceId: vi.fn(),
  identify: vi.fn(),
  error: vi.fn(),
}));

vi.mock('~/analytics', () => ({
  analytics: {
    setDeviceId: mocks.setDeviceId,
    identify: mocks.identify,
    setWalletContext: vi.fn(),
  },
}));
vi.mock('~/analytics/util', () => ({
  getWalletContext: async () => ({}),
}));
vi.mock('~/entries/popup/hooks/useAuth', () => ({
  useAuth: () => ({ status: 'READY' }),
}));
vi.mock('../sentry', () => ({ setSentryUser: vi.fn() }));
vi.mock('../state', () => ({
  useCurrentAddressStore: () => ({ currentAddress: '' }),
  useDeviceIdStore: Object.assign(() => ({ deviceId: 'temporary-device' }), {
    persist: { hydrationPromise: mocks.hydrate },
    getState: () => ({ deviceId: 'persisted-device' }),
  }),
}));
vi.mock('~/logger', () => ({
  logger: { error: mocks.error },
  RainbowError: Error,
}));

beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);

test('identifies with the persisted device ID only after hydration', async () => {
  let hydrate!: () => void;
  mocks.hydrate.mockReturnValue(
    new Promise<void>((resolve) => {
      hydrate = resolve;
    }),
  );
  renderHook(TelemetryIdentifier);

  await waitFor(() => expect(mocks.hydrate).toHaveBeenCalledOnce());
  expect(mocks.setDeviceId).not.toHaveBeenCalled();
  expect(mocks.identify).not.toHaveBeenCalled();

  await act(async () => hydrate());

  expect(mocks.setDeviceId).toHaveBeenCalledWith('persisted-device');
  expect(mocks.identify).toHaveBeenCalledOnce();
});

test('handles failed device ID hydration without identifying a temporary ID', async () => {
  const error = new Error('Storage unavailable');
  mocks.hydrate.mockRejectedValue(error);
  renderHook(TelemetryIdentifier);

  await waitFor(() =>
    expect(mocks.error).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Analytics device ID failed to load',
        cause: error,
      }),
    ),
  );
  expect(mocks.setDeviceId).not.toHaveBeenCalled();
  expect(mocks.identify).not.toHaveBeenCalled();
});
