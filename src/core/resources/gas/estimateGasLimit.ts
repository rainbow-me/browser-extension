import { useQuery } from '@tanstack/react-query';

import {
  QueryConfig,
  QueryFunctionArgs,
  QueryFunctionResult,
  createQueryKey,
  queryClient,
} from '~/core/react-query';
import { useNetworkStore } from '~/core/state/networks/networks';
import { ChainId } from '~/core/types/chains';
import type { TransactionEnvelope } from '~/core/types/transactions';
import { estimateGas } from '~/core/utils/gas';
import { getProvider } from '~/core/viem/clientToProvider';
import { getViemClient } from '~/core/viem/clients';

// ///////////////////////////////////////////////
// Query Types

// eslint-disable-next-line @typescript-eslint/no-unused-vars
type EstimateGasLimitResponse = {
  gasLimit: string;
};

type EstimateGasLimitArgs = {
  chainId: ChainId;
  envelope: TransactionEnvelope;
};

// ///////////////////////////////////////////////
// Query Key

const estimateGasLimitQueryKey = (args: EstimateGasLimitArgs) =>
  createQueryKey('estimateGasLimit', args, { persisterVersion: 1 });

type EstimateGasLimitQueryKey = ReturnType<typeof estimateGasLimitQueryKey>;

// ///////////////////////////////////////////////
// Query Function

/** EIP-7702 intrinsic cost per authorization, before refunds. */
const AUTHORIZATION_GAS = 25_000n;

async function estimateGasLimitQueryFunction({
  queryKey: [{ chainId, envelope }],
}: QueryFunctionArgs<typeof estimateGasLimitQueryKey>) {
  const { transaction: transactionRequest, delegationCode } = envelope;

  if (delegationCode) {
    const { from, to, data, value } = transactionRequest;
    const gas = await getViemClient({ chainId }).estimateGas({
      account: from,
      to,
      data,
      value: BigInt(value),
      stateOverride: [{ address: from, code: delegationCode }],
    });

    return (gas + AUTHORIZATION_GAS).toString();
  }

  const provider = getProvider({ chainId });
  const gasLimit = await estimateGas({
    transactionRequest,
    provider,
  });

  if (!gasLimit) {
    const chainGasUnits = useNetworkStore.getState().getChainGasUnits(chainId);
    if (chainId === ChainId.arbitrum) {
      return `${chainGasUnits.basic.eoaTransfer}`;
    }
    return transactionRequest?.data === '0x'
      ? `${chainGasUnits.basic.eoaTransfer}`
      : `${chainGasUnits.basic.tokenTransfer}`;
  }
  return gasLimit;
}

type EstimateGasLimitResult = QueryFunctionResult<
  typeof estimateGasLimitQueryFunction
>;

// ///////////////////////////////////////////////
// Query Fetcher

// eslint-disable-next-line @typescript-eslint/no-unused-vars
async function fetchEstimateGasLimit(
  args: EstimateGasLimitArgs,
  config: QueryConfig<
    EstimateGasLimitResult,
    Error,
    EstimateGasLimitResult,
    EstimateGasLimitQueryKey
  > = {},
) {
  return await queryClient.fetchQuery({
    queryKey: estimateGasLimitQueryKey(args),
    queryFn: estimateGasLimitQueryFunction,
    ...config,
  });
}

// ///////////////////////////////////////////////
// Query Hook

export function useEstimateGasLimit(
  args: EstimateGasLimitArgs,
  config: QueryConfig<
    EstimateGasLimitResult,
    Error,
    EstimateGasLimitResult,
    EstimateGasLimitQueryKey
  > = {},
) {
  return useQuery({
    queryKey: estimateGasLimitQueryKey(args),
    queryFn: estimateGasLimitQueryFunction,
    ...config,
    placeholderData: (previousData) => previousData,
  });
}
