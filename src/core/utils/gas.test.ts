import { Provider } from '@ethersproject/abstract-provider';
import { BigNumber } from '@ethersproject/bignumber';
import { describe, expect, test, vi } from 'vitest';

import { useNetworkStore } from '~/core/state/networks/networks';
import { ChainId } from '~/core/types/chains';
import {
  type GasFeeLegacyParams,
  type GasFeeParams,
  GasSpeed,
} from '~/core/types/gas';

import {
  estimateGasWithPadding,
  gasFeeParamsChanged,
  getGasFeeForBalanceCheck,
  getMaxNativeValueForSignedGas,
  withMaxGasFee,
} from './gas';

const FROM = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const TO = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
// eth_estimateGas for an ETH transfer to a non-existent account after
// Glamsterdam: 21,000 + 183,600 (EIP-2780 + EIP-8037).
const NEW_ACCOUNT_TRANSFER_GAS = '204600';

const mockProvider = ({
  code = '0x',
  estimate = NEW_ACCOUNT_TRANSFER_GAS,
}: { code?: string; estimate?: string } = {}) => {
  const provider = {
    getBlock: vi
      .fn()
      .mockResolvedValue({ gasLimit: BigNumber.from('60000000') }),
    getCode: vi.fn().mockResolvedValue(code),
    estimateGas: vi.fn().mockResolvedValue(BigNumber.from(estimate)),
  };
  return {
    provider,
    asProvider: provider as unknown as Provider,
  };
};

describe('estimateGasWithPadding', () => {
  test('estimates an ETH transfer without data instead of returning 21000', async () => {
    const { provider, asProvider } = mockProvider();

    const gasLimit = await estimateGasWithPadding({
      transactionRequest: {
        from: FROM,
        to: TO,
        value: BigNumber.from(1),
        chainId: ChainId.mainnet,
      },
      provider: asProvider,
    });

    expect(provider.estimateGas).toHaveBeenCalledTimes(1);
    expect(gasLimit).toBe('225060');
  });

  test('estimates a transfer to an EIP-7702 delegated EOA', async () => {
    const { provider, asProvider } = mockProvider({
      code: '0xef0100000000000000000000000000000000000000000001',
      estimate: '30000',
    });

    const gasLimit = await estimateGasWithPadding({
      transactionRequest: {
        from: FROM,
        to: TO,
        value: '0x0',
        data: '0x',
        chainId: ChainId.mainnet,
      },
      provider: asProvider,
    });

    expect(provider.estimateGas).toHaveBeenCalledTimes(1);
    expect(gasLimit).toBe('33000');
  });

  test('estimates when there is no recipient', async () => {
    const { provider, asProvider } = mockProvider({ estimate: '53000' });

    await estimateGasWithPadding({
      transactionRequest: { from: FROM, chainId: ChainId.mainnet },
      provider: asProvider,
    });

    expect(provider.estimateGas).toHaveBeenCalledTimes(1);
  });

  test.each([undefined, '0x', '0x0', '0', 0])(
    'keeps the base transfer shortcut for a 0-value call without data to an address without code (value %s)',
    async (value) => {
      const { provider, asProvider } = mockProvider();

      const gasLimit = await estimateGasWithPadding({
        transactionRequest: {
          from: FROM,
          to: TO,
          value,
          data: '0x',
          chainId: ChainId.mainnet,
        },
        provider: asProvider,
      });

      expect(provider.estimateGas).not.toHaveBeenCalled();
      expect(gasLimit).toBe(
        useNetworkStore.getState().getChainGasUnits(ChainId.mainnet).basic
          .eoaTransfer,
      );
    },
  );

  test('returns null when the estimate fails instead of a default limit', async () => {
    const { provider, asProvider } = mockProvider();
    provider.estimateGas.mockRejectedValue(
      Object.assign(new Error('execution reverted'), {
        code: 'UNPREDICTABLE_GAS_LIMIT',
      }),
    );

    const gasLimit = await estimateGasWithPadding({
      transactionRequest: {
        from: FROM,
        to: TO,
        value: '0x1',
        data: '0x',
        chainId: ChainId.mainnet,
      },
      provider: asProvider,
    });

    expect(gasLimit).toBeNull();
  });
});

describe('getMaxNativeValueForSignedGas', () => {
  const BALANCE = '10000000000000000';
  // 20 gwei
  const FEE_PER_GAS = '0x4a817c800';

  test('reserves the signed gas limit times the fee per gas', () => {
    const value = getMaxNativeValueForSignedGas({
      value: BALANCE,
      balance: BALANCE,
      gasLimit: '225060',
      feePerGas: FEE_PER_GAS,
    });

    expect(value).toBe(
      BigNumber.from(BALANCE)
        .sub(BigNumber.from('225060').mul(FEE_PER_GAS))
        .toString(),
    );
  });

  test('reserves the selected fee when it is larger (OP-stack L1 fee)', () => {
    const signedFee = BigNumber.from('225060').mul(FEE_PER_GAS);
    const reservedGasFee = signedFee.add('1000000000000').toString();

    expect(
      getMaxNativeValueForSignedGas({
        value: BALANCE,
        balance: BALANCE,
        gasLimit: '225060',
        feePerGas: FEE_PER_GAS,
        reservedGasFee,
      }),
    ).toBe(BigNumber.from(BALANCE).sub(reservedGasFee).toString());
  });

  test('never goes above the confirmed value', () => {
    expect(
      getMaxNativeValueForSignedGas({
        value: '0x1',
        balance: BALANCE,
        gasLimit: '21000',
        feePerGas: FEE_PER_GAS,
      }),
    ).toBe('1');
  });

  test('throws when the balance does not cover the gas', () => {
    expect(() =>
      getMaxNativeValueForSignedGas({
        value: '1',
        balance: '1000',
        gasLimit: '225060',
        feePerGas: FEE_PER_GAS,
      }),
    ).toThrow('insufficient funds for gas');
  });
});

describe('withMaxGasFee', () => {
  // 2 gwei max base fee + 1 gwei tip: 3 gwei a gas
  const eip1559Params = (gasFeeAmount: string): GasFeeParams => ({
    maxBaseFee: { amount: '2000000000', display: '2', gwei: '2' },
    maxPriorityFeePerGas: { amount: '1000000000', display: '1', gwei: '1' },
    option: GasSpeed.NORMAL,
    estimatedTime: { amount: 12, display: '~ 12 sec' },
    display: '',
    transactionGasParams: {
      maxPriorityFeePerGas: '0x3b9aca00',
      maxFeePerGas: '0xb2d05e00',
    },
    gasFee: { amount: gasFeeAmount, display: '' },
  });

  test('adds the extra gas the transaction can spend at the max fee', () => {
    // Shown for 300k gas, signed with 600k: 300k more at 3 gwei
    const params = withMaxGasFee(
      eip1559Params('900000000000000'),
      '300000',
      '600000',
    );

    expect(params.gasFee.amount).toBe('900000000000000');
    expect(params.maxGasFee?.amount).toBe('1800000000000000');
    expect(getGasFeeForBalanceCheck(params)).toBe('1800000000000000');
  });

  test('keeps an L1 security fee that gasFee already includes', () => {
    // gasFee: 300k × 3 gwei + 0.0001 ETH L1 fee
    const params = withMaxGasFee(
      eip1559Params('1000000000000000'),
      '300000',
      '600000',
    );

    expect(params.maxGasFee?.amount).toBe('1900000000000000');
  });

  test('uses the gas price on legacy chains', () => {
    const legacyParams: GasFeeLegacyParams = {
      gasPrice: { amount: '5000000000', display: '5', gwei: '5' },
      option: GasSpeed.NORMAL,
      estimatedTime: { amount: 3, display: '~ 3 sec' },
      display: '',
      transactionGasParams: { gasPrice: '0x12a05f200' },
      gasFee: { amount: '1000000000000000', display: '' },
    };
    const params = withMaxGasFee(legacyParams, '200000', '500000');

    expect(params.maxGasFee?.amount).toBe('2500000000000000');
  });

  test.each([
    ['no transaction limit', undefined],
    ['the same limit', '300000'],
    ['a smaller limit', '250000'],
  ])('adds nothing with %s', (_, transactionGasLimit) => {
    const params = withMaxGasFee(
      eip1559Params('900000000000000'),
      '300000',
      transactionGasLimit,
    );

    expect(params.maxGasFee).toBeUndefined();
    expect(getGasFeeForBalanceCheck(params)).toBe('900000000000000');
  });

  test('a change in the max fee alone counts as a change', () => {
    const shown = eip1559Params('900000000000000');

    expect(
      gasFeeParamsChanged(shown, withMaxGasFee(shown, '300000', '600000')),
    ).toBe(true);
    expect(gasFeeParamsChanged(shown, { ...shown })).toBe(false);
  });
});
