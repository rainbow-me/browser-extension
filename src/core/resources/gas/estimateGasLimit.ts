import { TransactionRequest } from '@ethersproject/abstract-provider';
import { useQuery } from '@tanstack/react-query';

import {
  QueryConfig,
  QueryFunctionArgs,
  QueryFunctionResult,
  createQueryKey,
  queryClient,
} from '~/core/react-query';
import { ChainId } from '~/core/types/chains';
import {
  estimateGasWithPadding,
  isEmptyCallData,
  isZeroValue,
} from '~/core/utils/gas';
import { getProvider } from '~/core/viem/clientToProvider';

// ///////////////////////////////////////////////
// Query Types

// eslint-disable-next-line @typescript-eslint/no-unused-vars
type EstimateGasLimitResponse = {
  gasLimit: string;
};

type EstimateGasLimitArgs = {
  chainId: ChainId;
  transactionRequest: TransactionRequest;
};

// ///////////////////////////////////////////////
// Query Key

const estimateGasLimitQueryKey = ({
  chainId,
  transactionRequest,
}: EstimateGasLimitArgs) =>
  createQueryKey(
    'estimateGasLimit',
    { chainId, transactionRequest },
    { persisterVersion: 1 },
  );

type EstimateGasLimitQueryKey = ReturnType<typeof estimateGasLimitQueryKey>;

const normalizeCallData = (data?: TransactionRequest['data']) =>
  isEmptyCallData(data) ? '0x' : String(data).toLowerCase();

/**
 * Whether two requests get the same gas estimate: same chain, sender,
 * recipient and calldata. The native value only counts as zero or not, since a
 * native send max re-requests the estimate each time the fee (and so the max
 * value) moves.
 */
export const isSameGasEstimateRequest = (
  a: EstimateGasLimitArgs,
  b: EstimateGasLimitArgs,
) =>
  a.chainId === b.chainId &&
  a.transactionRequest?.chainId === b.transactionRequest?.chainId &&
  a.transactionRequest?.from?.toLowerCase() ===
    b.transactionRequest?.from?.toLowerCase() &&
  a.transactionRequest?.to?.toLowerCase() ===
    b.transactionRequest?.to?.toLowerCase() &&
  normalizeCallData(a.transactionRequest?.data) ===
    normalizeCallData(b.transactionRequest?.data) &&
  isZeroValue(a.transactionRequest?.value) ===
    isZeroValue(b.transactionRequest?.value);

// ///////////////////////////////////////////////
// Query Function

async function estimateGasLimitQueryFunction({
  queryKey: [{ chainId, transactionRequest }],
}: QueryFunctionArgs<typeof estimateGasLimitQueryKey>) {
  const provider = getProvider({ chainId });
  // Same padded estimate the submit path signs (handlers/wallet.ts), so the
  // displayed fee and the Max reservation match the signed gas limit.
  // No hard-coded fallback: a failed estimate shows the unknown fee state.
  return estimateGasWithPadding({
    transactionRequest,
    provider,
  });
}

type EstimateGasLimitResult = QueryFunctionResult<
  typeof estimateGasLimitQueryFunction
>;

// ///////////////////////////////////////////////
// Query Fetcher

// eslint-disable-next-line @typescript-eslint/no-unused-vars
async function fetchEstimateGasLimit(
  { chainId, transactionRequest }: EstimateGasLimitArgs,
  config: QueryConfig<
    EstimateGasLimitResult,
    Error,
    EstimateGasLimitResult,
    EstimateGasLimitQueryKey
  > = {},
) {
  return await queryClient.fetchQuery({
    queryKey: estimateGasLimitQueryKey({ chainId, transactionRequest }),
    queryFn: estimateGasLimitQueryFunction,
    ...config,
  });
}

// ///////////////////////////////////////////////
// Query Hook

export function useEstimateGasLimit(
  { chainId, transactionRequest }: EstimateGasLimitArgs,
  config: QueryConfig<
    EstimateGasLimitResult,
    Error,
    EstimateGasLimitResult,
    EstimateGasLimitQueryKey
  > = {},
) {
  return useQuery({
    queryKey: estimateGasLimitQueryKey({ chainId, transactionRequest }),
    queryFn: estimateGasLimitQueryFunction,
    ...config,
    // Keep the previous estimate while refetching only when it is for the same
    // kind of request. A new recipient, chain or calldata has no estimate until
    // its own comes back, so the fee shows loading instead of the old one.
    placeholderData: (previousData, previousQuery) =>
      previousQuery &&
      isSameGasEstimateRequest(previousQuery.queryKey[0], {
        chainId,
        transactionRequest,
      })
        ? previousData
        : undefined,
  });
}
