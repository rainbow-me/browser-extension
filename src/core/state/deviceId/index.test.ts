import { beforeEach, expect, test, vi } from 'vitest';

const STORAGE_KEY = 'rainbow.zustand.deviceId';
const saved = { state: { deviceId: 'existing-installation' }, version: 0 };

beforeEach(async () => {
  vi.restoreAllMocks();
  await chrome.storage.local.clear();
  vi.resetModules();
});

test.each([saved, JSON.stringify(saved)])(
  'preserves an existing installation ID and its stored representation: %j',
  async (record) => {
    await chrome.storage.local.set({ [STORAGE_KEY]: record });
    const write = vi.spyOn(chrome.storage.local, 'set');
    const { getOrCreateDeviceId } = await import('.');

    expect(await getOrCreateDeviceId()).toBe('existing-installation');
    expect(write).not.toHaveBeenCalled();
    expect((await chrome.storage.local.get(STORAGE_KEY))[STORAGE_KEY]).toEqual(
      record,
    );
  },
);

test('saves one ID for concurrent callers, waits for the write, and reuses it after restart', async () => {
  const set = chrome.storage.local.set.bind(chrome.storage.local);
  let releaseWrite!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseWrite = resolve;
  });
  const write = vi
    .spyOn(chrome.storage.local, 'set')
    .mockImplementation(async (items) => {
      await gate;
      await set(items);
    });
  const { getOrCreateDeviceId } = await import('.');
  const first = getOrCreateDeviceId();
  const second = getOrCreateDeviceId();
  const returned = vi.fn();
  void first.then(returned);

  expect(second).toBe(first);
  await vi.waitFor(() => expect(write).toHaveBeenCalledOnce());
  expect(returned).not.toHaveBeenCalled();
  releaseWrite();
  const deviceId = await first;
  expect(deviceId).toMatch(/^[a-f0-9]{32}$/);
  expect(await second).toBe(deviceId);
  expect((await chrome.storage.local.get(STORAGE_KEY))[STORAGE_KEY]).toBe(
    JSON.stringify({ state: { deviceId }, version: 0 }),
  );

  vi.resetModules();
  const restarted = await import('.');
  expect(await restarted.getOrCreateDeviceId()).toBe(deviceId);
  expect(write).toHaveBeenCalledOnce();
});

test('does not replace a saved ID when reading fails, and allows a later retry', async () => {
  await chrome.storage.local.set({ [STORAGE_KEY]: saved });
  vi.spyOn(chrome.storage.local, 'get').mockRejectedValueOnce(
    new Error('Storage unavailable'),
  );
  const write = vi.spyOn(chrome.storage.local, 'set');
  const { getOrCreateDeviceId } = await import('.');

  await expect(getOrCreateDeviceId()).rejects.toThrow('Storage unavailable');
  expect(write).not.toHaveBeenCalled();
  expect(await getOrCreateDeviceId()).toBe('existing-installation');
});

test('does not return an unsaved ID when writing fails, and allows a later retry', async () => {
  vi.spyOn(chrome.storage.local, 'set').mockRejectedValueOnce(
    new Error('Storage full'),
  );
  const { getOrCreateDeviceId } = await import('.');

  await expect(getOrCreateDeviceId()).rejects.toThrow('Storage full');
  expect(
    (await chrome.storage.local.get(STORAGE_KEY))[STORAGE_KEY],
  ).toBeUndefined();
  const deviceId = await getOrCreateDeviceId();
  expect((await chrome.storage.local.get(STORAGE_KEY))[STORAGE_KEY]).toBe(
    JSON.stringify({ state: { deviceId }, version: 0 }),
  );
});

test.each(['invalid JSON', { state: { deviceId: '' }, version: 0 }])(
  'does not overwrite an unreadable stored identity: %j',
  async (record) => {
    await chrome.storage.local.set({ [STORAGE_KEY]: record });
    const write = vi.spyOn(chrome.storage.local, 'set');
    const { getOrCreateDeviceId } = await import('.');

    await expect(getOrCreateDeviceId()).rejects.toThrow();
    expect(write).not.toHaveBeenCalled();
  },
);
