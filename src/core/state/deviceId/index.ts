import { uuid4 } from '@sentry/core';
import z from 'zod';

const STORAGE_KEY = 'rainbow.zustand.deviceId';
const StoredDeviceIdSchema = z.object({
  state: z.object({ deviceId: z.string().min(1) }),
});

let pendingDeviceId: Promise<string> | undefined;

async function loadOrCreateDeviceId(): Promise<string> {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  const stored: unknown = result[STORAGE_KEY];
  if (stored !== undefined) {
    // Older stores serialized the same envelope as JSON instead of an object.
    return StoredDeviceIdSchema.parse(
      typeof stored === 'string' ? JSON.parse(stored) : stored,
    ).state.deviceId;
  }

  const deviceId = uuid4();
  await chrome.storage.local.set({
    // Keep the serialized format also read by Copy App UUID.
    [STORAGE_KEY]: JSON.stringify({ state: { deviceId }, version: 0 }),
  });
  return deviceId;
}

// Background-only: concurrent popup and Sentry requests share the first write.
export function getOrCreateDeviceId(): Promise<string> {
  pendingDeviceId ??= loadOrCreateDeviceId().finally(() => {
    pendingDeviceId = undefined;
  });
  return pendingDeviceId;
}
