import {
  ETH_ADDRESS,
  SwapType,
  isAllowedTargetContract,
} from '@rainbow-me/swaps';

import { add } from '../utils/numbers';

import {
  type SwapGasLimitEstimate,
  createSwapGasLimitEstimate,
  estimateApprove,
  estimateSwapGasLimits,
  needsTokenApproval,
} from './actions';
import { estimateUnlockAndSwap as estimateUnlockAndSwapSteps } from './actions/swap';
import { createNewAction, createNewRap } from './common';
import {
  type RapAction,
  type RapSwapActionParameters,
  type RapUnlockActionParameters,
} from './references';
import { getQuoteAllowanceTargetAddress } from './validation';

function resolveAllowanceTargetAddress(
  quote: RapSwapActionParameters<'swap'>['quote'],
) {
  if (isWrappedNativeSwap(quote)) return null;
  if (isNativeSellToken(quote.sellTokenAddress)) return null;
  return getQuoteAllowanceTargetAddress(quote);
}

function isWrappedNativeSwap(
  quote: RapSwapActionParameters<'swap'>['quote'],
): boolean {
  return quote.swapType === SwapType.wrap || quote.swapType === SwapType.unwrap;
}

function isNativeSellToken(sellTokenAddress: string): boolean {
  return sellTokenAddress.toLowerCase() === ETH_ADDRESS.toLowerCase();
}

/**
 * The gas limits for approve (if needed) plus swap: the one the transactions
 * are signed with, and the one the displayed fee uses.
 */
export const estimateUnlockAndSwapGasLimits = async (
  swapParameters: RapSwapActionParameters<'swap'>,
): Promise<SwapGasLimitEstimate> => {
  const { sellAmount, quote, chainId, assetToSell } = swapParameters;

  const allowanceTargetAddress = resolveAllowanceTargetAddress(quote);

  let unlockGasLimit = '0';
  let requiresApprove = false;

  if (allowanceTargetAddress) {
    if (!isAllowedTargetContract(allowanceTargetAddress, chainId)) {
      throw new Error('Target contract is not allowed');
    }

    requiresApprove = await needsTokenApproval({
      owner: quote.from,
      tokenAddress: quote.sellTokenAddress,
      spender: allowanceTargetAddress,
      amount: sellAmount,
      chainId,
      decimals: assetToSell.decimals,
    });
  }

  if (requiresApprove && allowanceTargetAddress) {
    const gasLimitFromMetadata = await estimateUnlockAndSwapSteps({
      requiresApprove,
      chainId,
      accountAddress: quote.from,
      sellTokenAddress: quote.sellTokenAddress,
      quote,
    });

    if (gasLimitFromMetadata) {
      return createSwapGasLimitEstimate(gasLimitFromMetadata);
    }

    unlockGasLimit = await estimateApprove({
      owner: quote.from,
      tokenAddress: quote.sellTokenAddress,
      spender: allowanceTargetAddress,
      chainId,
    });
  }

  const swapGasLimits = await estimateSwapGasLimits({
    chainId,
    requiresApprove,
    quote,
  });

  return createSwapGasLimitEstimate(
    add(unlockGasLimit, swapGasLimits.transactionGasLimit).toString(),
    add(unlockGasLimit, swapGasLimits.feeEstimateGasLimit).toString(),
  );
};

export const createUnlockAndSwapRap = async (
  swapParameters: RapSwapActionParameters<'swap'>,
) => {
  let actions: RapAction<'swap' | 'unlock'>[] = [];

  const { sellAmount, quote, chainId, assetToSell, assetToBuy } =
    swapParameters;

  const allowanceTargetAddress = resolveAllowanceTargetAddress(quote);

  let requiresApprove = false;

  if (allowanceTargetAddress) {
    if (!isAllowedTargetContract(allowanceTargetAddress, chainId)) {
      throw new Error('Target contract is not allowed');
    }

    requiresApprove = await needsTokenApproval({
      owner: quote.from,
      tokenAddress: quote.sellTokenAddress,
      spender: allowanceTargetAddress,
      amount: sellAmount,
      chainId,
      decimals: assetToSell.decimals,
    });
  }

  if (requiresApprove && allowanceTargetAddress) {
    const unlock = createNewAction('unlock', {
      fromAddress: quote.from,
      amount: sellAmount,
      assetToUnlock: assetToSell,
      chainId,
      contractAddress: allowanceTargetAddress,
    } satisfies RapUnlockActionParameters);

    actions = actions.concat(unlock);
  }

  const swap = createNewAction('swap', {
    chainId,
    sellAmount,
    requiresApprove,
    quote,
    gasParams: swapParameters.gasParams,
    meta: swapParameters.meta,
    assetToSell,
    assetToBuy,
  } satisfies RapSwapActionParameters<'swap'>);
  actions = actions.concat(swap);

  return createNewRap(actions);
};
