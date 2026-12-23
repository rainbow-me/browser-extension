import { BigNumber } from '@ethersproject/bignumber';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';

import { MeteorologyResponse } from '~/core/resources/gas/meteorology';
import { ParsedAsset, ParsedUserAsset } from '~/core/types/assets';
import { ChainId } from '~/core/types/chains';
import { parseGasFeeParamsBySpeed } from '~/core/utils/gas';
import { ETH_MAINNET_ASSET } from '~/test/utils';

import { getMaxSendableRawAmount, useSendInputs } from './useSendInputs';

// 0.01 ETH
const BALANCE_WEI = '10000000000000000';

const EIP1559_GAS_DATA: MeteorologyResponse = {
  data: {
    baseFeeSuggestion: '20000000000',
    baseFeeTrend: 0,
    blocksToConfirmationByBaseFee: {
      '4': '20000000000',
      '8': '19000000000',
      '40': '18000000000',
      '120': '17000000000',
      '240': '16000000000',
    },
    blocksToConfirmationByPriorityFee: {
      '1': '3000000000',
      '2': '2000000000',
      '3': '1000000000',
      '4': '500000000',
    },
    currentBaseFee: '18000000000',
    maxPriorityFeeSuggestions: {
      fast: '2000000000',
      normal: '1000000000',
      urgent: '3000000000',
    },
    secondsPerNewBlock: 12,
    meta: { blockNumber: 1, provider: 'test' },
  },
  meta: { feeType: 'eip1559', blockNumber: '1', provider: 'test' },
};

// The selected fee for a ~204,600 gas transfer, padded to 225,060 like the
// signed gas limit (see useGas.test.tsx).
const selectedGas = parseGasFeeParamsBySpeed({
  chainId: ChainId.mainnet,
  data: EIP1559_GAS_DATA,
  gasLimit: '225060',
  nativeAsset: ETH_MAINNET_ASSET as unknown as ParsedAsset,
  currency: 'USD',
}).normal;

const ethAsset = {
  ...ETH_MAINNET_ASSET,
  balance: { amount: '0.01', display: '0.01 ETH' },
} as ParsedUserAsset;

afterEach(() => cleanup());

describe('send max', () => {
  test('does not reserve gas for non-native assets', () => {
    expect(
      getMaxSendableRawAmount({
        balanceRawAmount: '1000000',
        gasFeeRawAmount: '5000',
        isNativeAsset: false,
      }),
    ).toBe('1000000');
  });

  test('useSendInputs reserves the selected gas fee for the native asset', () => {
    const { result } = renderHook(() =>
      useSendInputs({ asset: ethAsset, selectedGas }),
    );

    expect(result.current.rawMaxAssetBalanceAmount).toBe(
      BigNumber.from(BALANCE_WEI)
        .sub(BigNumber.from(selectedGas.gasFee.amount))
        .toString(),
    );
  });

  test('the amount is max after pressing Max, until it is edited', () => {
    const { result } = renderHook(() =>
      useSendInputs({ asset: ethAsset, selectedGas }),
    );
    expect(result.current.isMaxAmount).toBe(false);

    act(() => result.current.setMaxAssetAmount());
    expect(result.current.isMaxAmount).toBe(true);

    act(() => result.current.setIndependentAmount('0.001'));
    expect(result.current.isMaxAmount).toBe(false);
  });
});
