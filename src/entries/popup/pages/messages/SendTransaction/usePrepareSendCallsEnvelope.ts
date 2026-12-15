import type { Transaction } from '@rainbow-me/delegation';
import {
  type UseQueryResult,
  skipToken,
  useQuery,
} from '@tanstack/react-query';
import type { Address } from 'viem';

import { prepareSendCallsEnvelope } from '~/core/sendCalls/prepareEnvelope';
import type { SendCallsParams } from '~/core/sendCalls/types';
import { getNextNonce } from '~/core/utils/transactions';

import { signingClient } from '../ui/signingPreviewQueries';

/**
 * Prepares the single transaction used to preview and price all calls in this request.
 */
export function usePrepareSendCallsEnvelope(
  requestId: number,
  sendParams: SendCallsParams | null,
  from?: Address,
): UseQueryResult<Transaction> {
  return useQuery(
    {
      queryKey: ['prepareSendCallsEnvelope', requestId, from],
      queryFn:
        sendParams?.calls.length && from
          ? async () => {
              const provisionalNonce = await getNextNonce({
                address: from,
                chainId: Number(sendParams.chainId),
              });

              return prepareSendCallsEnvelope({
                sendParams,
                from,
                provisionalNonce,
              });
            }
          : skipToken,
    },
    signingClient,
  );
}
