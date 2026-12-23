import { TransactionRequest } from '@ethersproject/abstract-provider';
import { BigNumber } from '@ethersproject/bignumber';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { MeteorologyResponse } from '~/core/resources/gas/meteorology';
import { useGasStore } from '~/core/state';
import { ParsedAsset } from '~/core/types/assets';
import { ChainId } from '~/core/types/chains';
import { GasFeeParams } from '~/core/types/gas';
import { parseGasFeeParamsBySpeed } from '~/core/utils/gas';
import {
  ETH_MAINNET_ASSET,
  TEST_ADDRESS_1,
  TEST_ADDRESS_2,
} from '~/test/utils';

import { getMaxSendableRawAmount } from '../hooks/send/useSendInputs';

import { popupClient } from './background';
import { sendTransaction } from './wallet';

// eth_estimateGas for an ETH transfer to a non-existent account after
// Glamsterdam: 21,000 + 183,600 (EIP-2780 + EIP-8037). Padded x1.1: 225,060.
const NEW_ACCOUNT_TRANSFER_GAS = '204600';
const SIGNED_GAS_LIMIT = '225060';
// 0.01 ETH
const BALANCE_WEI = '10000000000000000';

const provider = {
  getBlock: vi.fn(),
  getCode: vi.fn(),
  estimateGas: vi.fn(),
};

vi.mock('~/core/viem/clientToProvider', () => ({
  getProvider: vi.fn(() => provider),
}));

vi.mock('~/core/utils/transactions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('~/core/utils/transactions')>()),
  getNextNonce: vi.fn().mockResolvedValue(0),
}));

vi.mock('./background', () => ({
  popupClient: {
    wallet: {
      wallet: vi.fn(),
      sendTransaction: vi.fn(),
    },
  },
}));

vi.mock('./ledger', () => ({}));
vi.mock('./trezor', () => ({}));

const gasData = (currentBaseFee: string): MeteorologyResponse => ({
  data: {
    baseFeeSuggestion: currentBaseFee,
    baseFeeTrend: 0,
    blocksToConfirmationByBaseFee: {
      '4': currentBaseFee,
      '8': currentBaseFee,
      '40': currentBaseFee,
      '120': currentBaseFee,
      '240': currentBaseFee,
    },
    blocksToConfirmationByPriorityFee: {
      '1': '3000000000',
      '2': '2000000000',
      '3': '1000000000',
      '4': '500000000',
    },
    currentBaseFee,
    maxPriorityFeeSuggestions: {
      fast: '2000000000',
      normal: '1000000000',
      urgent: '3000000000',
    },
    secondsPerNewBlock: 12,
    meta: { blockNumber: 1, provider: 'test' },
  },
  meta: { feeType: 'eip1559', blockNumber: '1', provider: 'test' },
});

// The selected fee as useGas computes it with the padded estimate.
const selectGas = (currentBaseFee: string) => {
  const selectedGas = parseGasFeeParamsBySpeed({
    chainId: ChainId.mainnet,
    data: gasData(currentBaseFee),
    gasLimit: SIGNED_GAS_LIMIT,
    nativeAsset: ETH_MAINNET_ASSET as unknown as ParsedAsset,
    currency: 'USD',
  }).normal as GasFeeParams;
  useGasStore.setState({ selectedGas });
  return selectedGas;
};

const sendRequest = (value: string): TransactionRequest => ({
  from: TEST_ADDRESS_1,
  to: TEST_ADDRESS_2,
  value: BigNumber.from(value).toHexString(),
  data: '0x',
  chainId: ChainId.mainnet,
});

const signedParams = () => {
  const [params] = vi.mocked(popupClient.wallet.sendTransaction).mock
    .calls[0] as unknown as [
    { value: string; gasLimit: string; maxFeePerGas: string },
  ];
  return params;
};

const signedTotal = () => {
  const { value, gasLimit, maxFeePerGas } = signedParams();
  return BigNumber.from(value).add(
    BigNumber.from(gasLimit).mul(BigNumber.from(maxFeePerGas)),
  );
};

beforeEach(() => {
  vi.clearAllMocks();
  provider.getBlock.mockResolvedValue({ gasLimit: BigNumber.from('60000000') });
  provider.getCode.mockResolvedValue('0x');
  provider.estimateGas.mockResolvedValue(
    BigNumber.from(NEW_ACCOUNT_TRANSFER_GAS),
  );
  vi.mocked(popupClient.wallet.wallet).mockResolvedValue({
    type: 'HdKeychain',
  } as never);
  vi.mocked(popupClient.wallet.sendTransaction).mockImplementation(
    async (params) =>
      ({
        ...params,
        hash: '0x1',
        confirmations: 0,
      }) as never,
  );
});

describe('sendTransaction send max', () => {
  test('signs a max value that fits the balance with the ~204,600 gas estimate', async () => {
    const selectedGas = selectGas('18000000000');
    const maxValue = getMaxSendableRawAmount({
      balanceRawAmount: BALANCE_WEI,
      gasFeeRawAmount: selectedGas.gasFee.amount,
      isNativeAsset: true,
    });

    await sendTransaction(sendRequest(maxValue), {
      maxNativeBalance: BALANCE_WEI,
    });

    expect(BigNumber.from(signedParams().gasLimit).toString()).toBe(
      SIGNED_GAS_LIMIT,
    );
    expect(signedTotal().lte(BALANCE_WEI)).toBe(true);
    expect(BigNumber.from(signedParams().value).toString()).toBe(maxValue);
  });

  test('recomputes the max value when the fee rose after Max was pressed', async () => {
    const atMaxPress = selectGas('18000000000');
    const maxValue = getMaxSendableRawAmount({
      balanceRawAmount: BALANCE_WEI,
      gasFeeRawAmount: atMaxPress.gasFee.amount,
      isNativeAsset: true,
    });
    // A gas poll raises the base fee before the user confirms.
    selectGas('19000000000');

    await sendTransaction(sendRequest(maxValue), {
      maxNativeBalance: BALANCE_WEI,
    });

    expect(signedTotal().lte(BALANCE_WEI)).toBe(true);
    expect(BigNumber.from(signedParams().value).lt(maxValue)).toBe(true);
  });

  test('recomputes the max value when the signed estimate is above the displayed one', async () => {
    // Max reserved a fee for an existing account (21,000 padded to 23,100),
    // the recipient turns out to be a new account.
    const selectedGas = selectGas('18000000000');
    const existingAccountFee = BigNumber.from('23100')
      .mul(selectedGas.transactionGasParams.maxFeePerGas)
      .toString();
    const maxValue = getMaxSendableRawAmount({
      balanceRawAmount: BALANCE_WEI,
      gasFeeRawAmount: existingAccountFee,
      isNativeAsset: true,
    });
    useGasStore.setState({
      selectedGas: {
        ...selectedGas,
        gasFee: { ...selectedGas.gasFee, amount: existingAccountFee },
      },
    });

    await sendTransaction(sendRequest(maxValue), {
      maxNativeBalance: BALANCE_WEI,
    });

    expect(BigNumber.from(signedParams().gasLimit).toString()).toBe(
      SIGNED_GAS_LIMIT,
    );
    expect(signedTotal().lte(BALANCE_WEI)).toBe(true);
  });

  test('leaves the value of a send that is not max untouched', async () => {
    selectGas('19000000000');
    const value = '9000000000000000';

    await sendTransaction(sendRequest(value));

    expect(BigNumber.from(signedParams().value).toString()).toBe(value);
  });
});
