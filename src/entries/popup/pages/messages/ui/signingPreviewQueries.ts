import type { TransactionRequest } from '@ethersproject/abstract-provider';
import { QueryClient, skipToken, useQuery } from '@tanstack/react-query';
import type { Hex } from 'viem';

import { useCurrentCurrencyStore } from '~/core/state';
import { useNetworkStore } from '~/core/state/networks/networks';
import type { ChainId } from '~/core/types/chains';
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
  chainId,
  transaction,
  delegationCode,
}: {
  id: number;
  address: string;
  chainId: ChainId;
  transaction: TransactionRequest | null;
  delegationCode?: Hex;
}): PreviewResult {
  const currency = useCurrentCurrencyStore((s) => s.currentCurrency);
  const chain = useNetworkStore((s) => s.getActiveRpcForChain(chainId));
  const nativeAsset = useNetworkStore((s) => s.getNativeAsset(chainId));

  const request =
    transaction && chain && address
      ? {
          address,
          chainId,
          transaction,
          delegationCode,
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
        delegationCode,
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
