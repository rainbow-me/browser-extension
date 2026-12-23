import { Provider, TransactionRequest } from '@ethersproject/abstract-provider';
import { BigNumber } from '@ethersproject/bignumber';
import { renderHook } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';

import {
  MeteorologyLegacyResponse,
  MeteorologyResponse,
} from '~/core/resources/gas/meteorology';
import { ParsedAsset, ParsedUserAsset } from '~/core/types/assets';
import { ChainId } from '~/core/types/chains';
import {
  GasFeeLegacyParams,
  GasFeeParams,
  TransactionGasParams,
  TransactionLegacyGasParams,
} from '~/core/types/gas';
import {
  estimateGasWithPadding,
  parseGasFeeParamsBySpeed,
} from '~/core/utils/gas';
import {
  ETH_MAINNET_ASSET,
  TEST_ADDRESS_1,
  TEST_ADDRESS_2,
} from '~/test/utils';

import { getMaxSendableRawAmount, useSendInputs } from './useSendInputs';

// eth_estimateGas for an ETH transfer to a non-existent account after
// Glamsterdam: 21,000 + 183,600 (EIP-2780 + EIP-8037).
const NEW_ACCOUNT_TRANSFER_GAS = '204600';
// 0.01 ETH
const BALANCE_WEI = '10000000000000000';

const provider = {
  getBlock: vi.fn().mockResolvedValue({ gasLimit: BigNumber.from('60000000') }),
  getCode: vi.fn().mockResolvedValue('0x'),
  estimateGas: vi
    .fn()
    .mockResolvedValue(BigNumber.from(NEW_ACCOUNT_TRANSFER_GAS)),
} as unknown as Provider;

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

const LEGACY_GAS_DATA: MeteorologyLegacyResponse = {
  data: {
    legacy: {
      fastGasPrice: '30',
      proposeGasPrice: '25',
      safeGasPrice: '20',
    },
  },
  meta: { feeType: 'legacy', blockNumber: 1, provider: 'test' },
};

const sendRequest = (value: string): TransactionRequest => ({
  from: TEST_ADDRESS_1,
  to: TEST_ADDRESS_2,
  value,
  data: '0x',
  chainId: ChainId.mainnet,
});

const feePerGas = (selectedGas: GasFeeParams | GasFeeLegacyParams) =>
  'maxFeePerGas' in selectedGas.transactionGasParams
    ? (selectedGas.transactionGasParams as TransactionGasParams).maxFeePerGas
    : (selectedGas.transactionGasParams as TransactionLegacyGasParams).gasPrice;

describe('send max', () => {
  test.each([
    ['eip1559', EIP1559_GAS_DATA],
    ['legacy', LEGACY_GAS_DATA],
  ] as const)(
    '%s: max value + signed gas limit * fee per gas <= balance for a ~204,600 gas transfer',
    async (_, gasData) => {
      // Display: the fee estimate (useEstimateGasLimit) uses estimateGasWithPadding.
      const displayGasLimit = await estimateGasWithPadding({
        transactionRequest: sendRequest(BALANCE_WEI),
        provider,
      });
      expect(displayGasLimit).toBe('225060');

      const selectedGas = parseGasFeeParamsBySpeed({
        chainId: ChainId.mainnet,
        data: gasData,
        gasLimit: displayGasLimit as string,
        nativeAsset: ETH_MAINNET_ASSET as unknown as ParsedAsset,
        currency: 'USD',
      }).normal;

      const maxValue = getMaxSendableRawAmount({
        balanceRawAmount: BALANCE_WEI,
        gasFeeRawAmount: selectedGas.gasFee.amount,
        isNativeAsset: true,
      });

      // Submit: handlers/wallet.ts sendTransaction signs estimateGasWithPadding.
      const signedGasLimit = await estimateGasWithPadding({
        transactionRequest: sendRequest(BigNumber.from(maxValue).toHexString()),
        provider,
      });
      expect(signedGasLimit).toBe(displayGasLimit);

      const signedMaxFee = BigNumber.from(signedGasLimit).mul(
        BigNumber.from(feePerGas(selectedGas)),
      );
      const total = BigNumber.from(maxValue).add(signedMaxFee);

      expect(total.lte(BigNumber.from(BALANCE_WEI))).toBe(true);
      // Nothing is left behind beyond the reserved fee.
      expect(total.toString()).toBe(BALANCE_WEI);
    },
  );

  test('reserving the unpadded estimate would exceed the balance at signing', () => {
    const maxFeePerGas = BigNumber.from('23000000000');
    const unpaddedReservation = BigNumber.from(NEW_ACCOUNT_TRANSFER_GAS).mul(
      maxFeePerGas,
    );
    const maxValue = BigNumber.from(BALANCE_WEI).sub(unpaddedReservation);
    const signedFee = BigNumber.from('225060').mul(maxFeePerGas);

    expect(maxValue.add(signedFee).gt(BigNumber.from(BALANCE_WEI))).toBe(true);
  });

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
    const selectedGas = parseGasFeeParamsBySpeed({
      chainId: ChainId.mainnet,
      data: EIP1559_GAS_DATA,
      gasLimit: '225060',
      nativeAsset: ETH_MAINNET_ASSET as unknown as ParsedAsset,
      currency: 'USD',
    }).normal;
    const asset = {
      ...ETH_MAINNET_ASSET,
      balance: { amount: '0.01', display: '0.01 ETH' },
    } as ParsedUserAsset;

    const { result } = renderHook(() => useSendInputs({ asset, selectedGas }));

    expect(result.current.rawMaxAssetBalanceAmount).toBe(
      BigNumber.from(BALANCE_WEI)
        .sub(BigNumber.from(selectedGas.gasFee.amount))
        .toString(),
    );
  });
});
