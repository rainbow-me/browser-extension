import {
  CrosschainQuote,
  Quote,
  QuoteError,
  SwapType,
} from '@rainbow-me/swaps';
import { useQuery } from '@tanstack/react-query';

import {
  type SwapGasLimitEstimate,
  createSwapGasLimitEstimate,
} from '~/core/raps/actions';
import { estimateUnlockAndCrosschainSwap } from '~/core/raps/unlockAndCrosschainSwap';
import { estimateUnlockAndSwapGasLimits } from '~/core/raps/unlockAndSwap';
import {
  QueryConfig,
  QueryFunctionArgs,
  QueryFunctionResult,
  createQueryKey,
  queryClient,
} from '~/core/react-query';
import { useNetworkStore } from '~/core/state/networks/networks';
import { ParsedAsset, ParsedSearchAsset } from '~/core/types/assets';
import { ChainId } from '~/core/types/chains';

// ///////////////////////////////////////////////
// Query Types

// eslint-disable-next-line @typescript-eslint/no-unused-vars
type EstimateSwapGasLimitResponse = SwapGasLimitEstimate;

type EstimateSwapGasLimitArgs = {
  chainId: ChainId;
  quote?: Quote | CrosschainQuote | QuoteError;
  assetToSell?: ParsedSearchAsset | ParsedAsset;
  assetToBuy?: ParsedSearchAsset | ParsedAsset;
};

// ///////////////////////////////////////////////
// Query Key

const estimateSwapGasLimitQueryKey = ({
  chainId,
  quote,
  assetToSell,
  assetToBuy,
}: EstimateSwapGasLimitArgs) =>
  createQueryKey(
    'estimateSwapGasLimit',
    { chainId, quote, assetToSell, assetToBuy },
    // 2: the result went from one gas limit to SwapGasLimitEstimate
    { persisterVersion: 2 },
  );

type EstimateSwapGasLimitQueryKey = ReturnType<
  typeof estimateSwapGasLimitQueryKey
>;

// ///////////////////////////////////////////////
// Query Function

async function estimateSwapGasLimitQueryFunction({
  queryKey: [{ chainId, quote, assetToSell, assetToBuy }],
}: QueryFunctionArgs<
  typeof estimateSwapGasLimitQueryKey
>): Promise<SwapGasLimitEstimate> {
  const basicSwapEstimate = () =>
    createSwapGasLimitEstimate(
      useNetworkStore.getState().getChainGasUnits(chainId).basic.swap,
    );
  if (!quote || (quote as QuoteError).error || !assetToSell || !assetToBuy) {
    return basicSwapEstimate();
  }
  const q = quote as Quote | CrosschainQuote;
  if (q.swapType === SwapType.crossChain) {
    const gasLimit = await estimateUnlockAndCrosschainSwap({
      chainId,
      quote: q as CrosschainQuote,
      sellAmount: q.sellAmount.toString(),
      assetToBuy,
      assetToSell,
    });
    return gasLimit
      ? createSwapGasLimitEstimate(gasLimit)
      : basicSwapEstimate();
  }

  const gasLimits = await estimateUnlockAndSwapGasLimits({
    chainId,
    quote: q as Quote,
    sellAmount: q.sellAmount.toString(),
    assetToBuy,
    assetToSell,
  });
  if (!gasLimits.transactionGasLimit || !gasLimits.feeEstimateGasLimit) {
    return basicSwapEstimate();
  }
  return gasLimits;
}

type EstimateSwapGasLimitResult = QueryFunctionResult<
  typeof estimateSwapGasLimitQueryFunction
>;

// ///////////////////////////////////////////////
// Query Fetcher

// eslint-disable-next-line @typescript-eslint/no-unused-vars
async function fetchEstimateSwapGasLimit(
  { chainId, quote, assetToSell, assetToBuy }: EstimateSwapGasLimitArgs,
  config: QueryConfig<
    EstimateSwapGasLimitResult,
    Error,
    EstimateSwapGasLimitResult,
    EstimateSwapGasLimitQueryKey
  > = {},
) {
  return await queryClient.fetchQuery({
    queryKey: estimateSwapGasLimitQueryKey({
      chainId,
      quote,
      assetToSell,
      assetToBuy,
    }),
    queryFn: estimateSwapGasLimitQueryFunction,
    ...config,
  });
}

// ///////////////////////////////////////////////
// Query Hook

export function useEstimateSwapGasLimit(
  { chainId, quote, assetToSell, assetToBuy }: EstimateSwapGasLimitArgs,
  config: QueryConfig<
    EstimateSwapGasLimitResult,
    Error,
    EstimateSwapGasLimitResult,
    EstimateSwapGasLimitQueryKey
  > = {},
) {
  return useQuery({
    queryKey: estimateSwapGasLimitQueryKey({
      chainId,
      quote,
      assetToSell,
      assetToBuy,
    }),
    queryFn: estimateSwapGasLimitQueryFunction,
    ...config,
    placeholderData: (previousData) => previousData,
  });
}
