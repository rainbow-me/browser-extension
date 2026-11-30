import { Window } from 'happy-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { rainbowFetch } from './rainbowFetch';

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('AbortController', new Window().AbortController);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test.each(['application/json', 'text/plain'])(
  'times out a stalled %s response body after headers arrive',
  async (contentType) => {
    let signal: AbortSignal;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url, options: RequestInit) => {
        signal = options.signal!;
        const readBody = () =>
          new Promise((_, reject) => {
            signal.addEventListener('abort', () =>
              reject(new DOMException('Aborted', 'AbortError')),
            );
          });
        return {
          ok: true,
          headers: new Headers({ 'Content-Type': contentType }),
          json: readBody,
          text: readBody,
        };
      }),
    );
    const rejected = vi.fn();
    const request = rainbowFetch('https://aha.rainbow.me', {
      timeout: 100,
    }).catch(rejected);

    await vi.advanceTimersByTimeAsync(100);
    expect(rejected).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'AbortError' }),
    );
    await request;
    expect(vi.getTimerCount()).toBe(0);
  },
);

test('clears the timeout when the network fails before headers', async () => {
  const error = new TypeError('Network failed');
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(error));

  await expect(rainbowFetch('https://aha.rainbow.me', {})).rejects.toBe(error);
  expect(vi.getTimerCount()).toBe(0);
});

test('preserves successful JSON responses', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      new Response('{"ok":true}', {
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  );

  await expect(
    rainbowFetch('https://aha.rainbow.me', {}),
  ).resolves.toMatchObject({ data: { ok: true }, status: 200 });
  expect(vi.getTimerCount()).toBe(0);
});

test('preserves HTTP errors and clears the timeout', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      new Response('{"error":"Unavailable"}', {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  );

  await expect(
    rainbowFetch('https://aha.rainbow.me', {}),
  ).rejects.toMatchObject({
    message: 'Unavailable',
    responseBody: { error: 'Unavailable' },
    response: { status: 503 },
  });
  expect(vi.getTimerCount()).toBe(0);
});

test('preserves body parsing errors and clears the timeout', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValue(
        new Response('{', { headers: { 'Content-Type': 'application/json' } }),
      ),
  );

  await expect(
    rainbowFetch('https://aha.rainbow.me', {}),
  ).rejects.toBeInstanceOf(SyntaxError);
  expect(vi.getTimerCount()).toBe(0);
});
