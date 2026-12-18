import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { TelemetryIdentifier } from '.';

const mocks = vi.hoisted(() => ({
  getDeviceId: vi.fn<() => Promise<string>>(),
  setDeviceId: vi.fn(),
  setSentryUser: vi.fn(),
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
vi.mock('../sentry', () => ({ setSentryUser: mocks.setSentryUser }));
vi.mock('~/entries/popup/handlers/background', () => ({
  popupClient: { telemetry: { getDeviceId: mocks.getDeviceId } },
}));
vi.mock('../state', () => ({
  useCurrentAddressStore: () => ({ currentAddress: '' }),
}));
vi.mock('~/logger', () => ({
  logger: { error: mocks.error },
  RainbowError: Error,
}));

beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);

test('identifies analytics and Sentry only after the background returns the saved ID', async () => {
  let resolveId!: (id: string) => void;
  mocks.getDeviceId.mockReturnValue(
    new Promise<string>((resolve) => {
      resolveId = resolve;
    }),
  );
  renderHook(TelemetryIdentifier);

  await waitFor(() => expect(mocks.getDeviceId).toHaveBeenCalledOnce());
  expect(mocks.setSentryUser).not.toHaveBeenCalled();
  expect(mocks.setDeviceId).not.toHaveBeenCalled();
  expect(mocks.identify).not.toHaveBeenCalled();

  await act(async () => resolveId('persisted-device'));

  expect(mocks.setSentryUser).toHaveBeenCalledWith(
    expect.objectContaining({ deviceId: 'persisted-device' }),
  );
  expect(mocks.setDeviceId).toHaveBeenCalledWith('persisted-device');
  expect(mocks.identify).toHaveBeenCalledOnce();
});

test('handles failed device ID lookup without identifying a temporary ID', async () => {
  const error = new Error('Storage unavailable');
  mocks.getDeviceId.mockRejectedValue(error);
  renderHook(TelemetryIdentifier);

  await waitFor(() =>
    expect(mocks.error).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Telemetry identification failed',
        cause: error,
      }),
    ),
  );
  expect(mocks.setSentryUser).not.toHaveBeenCalled();
  expect(mocks.setDeviceId).not.toHaveBeenCalled();
  expect(mocks.identify).not.toHaveBeenCalled();
});

test('does not identify after the popup unmounts while waiting for the saved ID', async () => {
  let resolveId!: (id: string) => void;
  mocks.getDeviceId.mockReturnValue(
    new Promise<string>((resolve) => {
      resolveId = resolve;
    }),
  );
  const { unmount } = renderHook(TelemetryIdentifier);
  unmount();
  await act(async () => resolveId('persisted-device'));

  expect(mocks.setSentryUser).not.toHaveBeenCalled();
  expect(mocks.setDeviceId).not.toHaveBeenCalled();
  expect(mocks.identify).not.toHaveBeenCalled();
});
