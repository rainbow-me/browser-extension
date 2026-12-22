import { QueryClient, skipToken, useQuery } from '@tanstack/react-query';

import type { WalletCall } from '~/core/simulation/types';
import { useCurrentCurrencyStore } from '~/core/state';
import { useNetworkStore } from '~/core/state/networks/networks';
import type { ChainId } from '~/core/types/chains';
import type { TransactionEnvelope } from '~/core/types/transactions';
import { handleRpcUrl } from '~/core/viem/clientRpc';

import {
  type TransactionPreview,
  previewTransaction,
} from '../data/previewTransaction';

import { prepareIcon } from './simulationIcon';

/** A request's preview and pending enrichment live only while the signing window observes them. */
export const signingClient = new QueryClient({
  defaultOptions: {
    queries: {
      gcTime: 0,
      staleTime: Infinity,
      retry: false,
      networkMode: 'always',
    },
  },
});

/** Undefined while preparing the request; RPC errors are distinct from a revert or no changes. */
export type PreviewResult = TransactionPreview | 'unavailable' | undefined;

/**
 * Publishes rows at the reveal deadline without ending the fetch. Unmounting
 * the preview can still cancel pending metadata and image loads.
 */
export function useTransactionPreview({
  id,
  address,
  calls,
  chainId,
  envelope,
}: {
  id: number;
  address: string;
  calls?: readonly WalletCall[];
  chainId: ChainId;
  envelope: TransactionEnvelope | null;
}): PreviewResult {
  const currency = useCurrentCurrencyStore((s) => s.currentCurrency);
  const chain = useNetworkStore((s) => s.getActiveRpcForChain(chainId));
  const nativeAsset = useNetworkStore((s) => s.getNativeAsset(chainId));

  const request =
    envelope && chain && address
      ? {
          address,
          calls,
          chainId,
          envelope,
          nativeAsset: nativeAsset ?? chain.nativeCurrency,
          rpcUrl: handleRpcUrl(chain),
        }
      : undefined;

  const { data, isError } = useQuery(
    {
      queryKey: [
        'signingPreview',
        id,
        chainId,
        address,
        currency,
        request?.rpcUrl,
      ],
      queryFn: request
        ? ({ queryKey, signal }) =>
            previewTransaction(
              request,
              currency,
              prepareIcon,
              (preview) => signingClient.setQueryData(queryKey, preview),
              signal,
            )
        : skipToken,
    },
    signingClient,
  );

  return isError || !chain ? 'unavailable' : data;
}
