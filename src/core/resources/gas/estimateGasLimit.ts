import { TransactionRequest } from '@ethersproject/abstract-provider';
import { useQuery } from '@tanstack/react-query';
import { type Hex, isAddress, isHex } from 'viem';

import {
  QueryConfig,
  QueryFunctionArgs,
  QueryFunctionResult,
  createQueryKey,
  queryClient,
} from '~/core/react-query';
import { useNetworkStore } from '~/core/state/networks/networks';
import { ChainId } from '~/core/types/chains';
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
  transactionRequest: TransactionRequest;
  delegationCode?: Hex;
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
  queryKey: [{ chainId, transactionRequest, delegationCode }],
}: QueryFunctionArgs<typeof estimateGasLimitQueryKey>) {
  if (delegationCode) {
    const { from, data, value } = transactionRequest;
    if (!from || !isAddress(from, { strict: false }) || !isHex(data))
      throw new Error('Invalid delegated batch');

    const gas = await getViemClient({ chainId }).estimateGas({
      account: from,
      to: from,
      data,
      value: BigInt(value?.toString() ?? 0),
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
