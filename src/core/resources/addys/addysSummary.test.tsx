import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import React, { PropsWithChildren } from 'react';
import { afterEach, expect, test, vi } from 'vitest';

import { addysHttp } from '~/core/network/addys';

import { useAddysSummary } from './addysSummary';

vi.mock('~/core/network/addys', () => ({
  addysHttp: { post: vi.fn() },
}));
vi.mock(
  '~/core/react-query',
  async () => import('~/core/react-query/createQueryKey'),
);

const address = '0x0000000000000000000000000000000000000001';
const client = new QueryClient({
  defaultOptions: { queries: { retry: 3, gcTime: Infinity } },
});
const wrapper = ({ children }: PropsWithChildren) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

afterEach(() => {
  cleanup();
  client.clear();
  vi.resetAllMocks();
});

test('summary failure settles so discovered wallets can be imported', async () => {
  vi.mocked(addysHttp.post).mockRejectedValue(new Error('Summary unavailable'));
  const { result } = renderHook(
    () => useAddysSummary({ addresses: [address], currency: 'USD' }),
    { wrapper },
  );

  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(result.current.isLoading).toBe(false);
  expect(addysHttp.post).toHaveBeenCalledTimes(1);
});

test('keeps the previous summary when a refresh fails', async () => {
  const data = {
    data: { addresses: { [address]: { summary: { asset_value: 42 } } } },
  };
  vi.mocked(addysHttp.post).mockResolvedValue({
    data,
    status: 200,
    headers: new Headers(),
  });
  const { result } = renderHook(
    () => useAddysSummary({ addresses: [address], currency: 'USD' }),
    { wrapper },
  );

  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(result.current.data).toEqual(data);
  expect(result.current.isLoading).toBe(false);

  vi.mocked(addysHttp.post).mockRejectedValue(new Error('Summary unavailable'));
  await act(async () => {
    await result.current.refetch();
  });

  await waitFor(() => expect(result.current.isRefetchError).toBe(true));
  expect(result.current.data).toEqual(data);
  expect(result.current.isLoading).toBe(false);
  expect(addysHttp.post).toHaveBeenCalledTimes(2);
});

test('does not fetch summaries before accounts are discovered', () => {
  const { result } = renderHook(
    () => useAddysSummary({ addresses: [], currency: 'USD' }),
    { wrapper },
  );

  expect(result.current.isLoading).toBe(false);
  expect(addysHttp.post).not.toHaveBeenCalled();
});
