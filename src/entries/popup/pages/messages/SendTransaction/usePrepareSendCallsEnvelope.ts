import {
  type UseQueryResult,
  skipToken,
  useQuery,
} from '@tanstack/react-query';
import type { Address } from 'viem';

import { prepareSendCallsEnvelope } from '~/core/sendCalls/prepareEnvelope';
import type { SendCallsParams } from '~/core/sendCalls/types';
import type { TransactionEnvelope } from '~/core/types/transactions';

import { signingClient } from '../ui/signingPreviewQueries';

/**
 * Prepares the single transaction used to preview and price all calls in this request.
 */
export function usePrepareSendCallsEnvelope(
  requestId: number,
  sendParams: SendCallsParams | null,
  from?: Address,
): UseQueryResult<TransactionEnvelope> {
  return useQuery(
    {
      queryKey: ['prepareSendCallsEnvelope', requestId, from],
      queryFn:
        sendParams?.calls.length && from
          ? () => prepareSendCallsEnvelope(sendParams, from)
          : skipToken,
    },
    signingClient,
  );
}
