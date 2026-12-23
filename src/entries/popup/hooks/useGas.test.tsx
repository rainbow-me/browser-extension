import { TransactionRequest } from '@ethersproject/abstract-provider';
import { BigNumber } from '@ethersproject/bignumber';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { useGasData } from '~/core/resources/gas';
import { MeteorologyResponse } from '~/core/resources/gas/meteorology';
import { useCurrentCurrencyStore, useGasStore } from '~/core/state';
import { ChainId } from '~/core/types/chains';
import { GasFeeParams } from '~/core/types/gas';
import { estimateGasWithPadding } from '~/core/utils/gas';
import { getProvider } from '~/core/viem/clientToProvider';
import { ETH_MAINNET_ASSET, TEST_ADDRESS_1 } from '~/test/utils';

import { useTransactionGas } from './useGas';

// An address that already exists on chain, and a fresh one. After Glamsterdam
// (EIP-2780 + EIP-8037) an ETH transfer to a non-existent account costs
// 21,000 + 183,600 = 204,600 gas.
const EXISTING_ACCOUNT = '0x1111111111111111111111111111111111111111';
const NEW_ACCOUNT = '0x2222222222222222222222222222222222222222';
const GAS_BY_RECIPIENT: Record<string, string> = {
  [EXISTING_ACCOUNT]: '21000',
  [NEW_ACCOUNT]: '204600',
};

const provider = {
  getBlock: vi.fn(),
  getCode: vi.fn(),
  estimateGas: vi.fn(),
};

vi.mock('~/core/viem/clientToProvider', () => ({
  getProvider: vi.fn(() => provider),
}));

vi.mock('~/core/resources/gas', async (importOriginal) => ({
  ...(await importOriginal<typeof import('~/core/resources/gas')>()),
  useGasData: vi.fn(),
}));

vi.mock('~/entries/popup/hooks/useUserNativeAsset', () => ({
  useUserNativeAsset: () => ({ nativeAsset: ETH_MAINNET_ASSET }),
}));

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

const sendRequest = (to: string, value = '0x2386f26fc10000') =>
  ({
    from: TEST_ADDRESS_1,
    to,
    value,
    data: '0x',
    chainId: ChainId.mainnet,
  }) as TransactionRequest;

const selectedFee = () => {
  const selectedGas = useGasStore.getState().selectedGas as GasFeeParams;
  return {
    amount: selectedGas.gasFee?.amount,
    maxFeePerGas: selectedGas.transactionGasParams?.maxFeePerGas,
  };
};

const renderTransactionGas = (initialTo: string) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return renderHook(
    ({ transactionRequest }: { transactionRequest: TransactionRequest }) =>
      useTransactionGas({
        chainId: ChainId.mainnet,
        address: TEST_ADDRESS_1,
        transactionRequest,
      }),
    { wrapper, initialProps: { transactionRequest: sendRequest(initialTo) } },
  );
};

const LOAD = { timeout: 4000 };

beforeEach(() => {
  provider.getBlock.mockResolvedValue({ gasLimit: BigNumber.from('60000000') });
  provider.getCode.mockResolvedValue('0x');
  provider.estimateGas.mockReset();
  provider.estimateGas.mockImplementation(async ({ to }: { to: string }) =>
    BigNumber.from(GAS_BY_RECIPIENT[to]),
  );
  vi.mocked(useGasData).mockReturnValue({
    data: EIP1559_GAS_DATA,
    isLoading: false,
  } as ReturnType<typeof useGasData>);
  useCurrentCurrencyStore.setState({ currentCurrency: 'USD' });
  useGasStore.setState({
    selectedGas: {} as GasFeeParams,
    gasFeeParamsBySpeed: {} as never,
    customGasModified: false,
  });
});

// Two mounted useGas instances would fight over the shared selectedGas.
afterEach(() => cleanup());

describe('useTransactionGas', () => {
  test('the selected fee uses the padded gas limit the submit path signs', async () => {
    const { result } = renderTransactionGas(NEW_ACCOUNT);

    await waitFor(() => expect(result.current.isLoading).toBe(false), LOAD);

    // handlers/wallet.ts sendTransaction signs estimateGasWithPadding.
    const signedGasLimit = await estimateGasWithPadding({
      transactionRequest: sendRequest(NEW_ACCOUNT),
      provider: getProvider({ chainId: ChainId.mainnet }),
    });
    expect(signedGasLimit).toBe('225060');

    const { amount, maxFeePerGas } = selectedFee();
    expect(amount).toBe(
      BigNumber.from(signedGasLimit)
        .mul(BigNumber.from(maxFeePerGas))
        .toString(),
    );
  });

  test('a failed estimate shows the loading fee, not a 21000-based one', async () => {
    provider.estimateGas.mockRejectedValue(
      Object.assign(new Error('execution reverted'), {
        code: 'UNPREDICTABLE_GAS_LIMIT',
      }),
    );
    const { result } = renderTransactionGas(NEW_ACCOUNT);

    await waitFor(() => expect(provider.estimateGas).toHaveBeenCalled(), LOAD);
    // Past both 500ms debounces.
    await new Promise((resolve) => {
      setTimeout(resolve, 1200);
    });

    expect(result.current.isLoading).toBe(true);
  });

  test('a new recipient shows loading until its own estimate arrives', async () => {
    const { result, rerender } = renderTransactionGas(EXISTING_ACCOUNT);
    await waitFor(() => expect(result.current.isLoading).toBe(false), LOAD);
    const existingAccountFee = selectedFee();
    expect(existingAccountFee.amount).toBe(
      BigNumber.from('23100')
        .mul(BigNumber.from(existingAccountFee.maxFeePerGas))
        .toString(),
    );

    rerender({ transactionRequest: sendRequest(NEW_ACCOUNT) });

    // No frame where the previous recipient's 21000-based fee is shown.
    expect(result.current.isLoading).toBe(true);
    await waitFor(() => expect(result.current.isLoading).toBe(false), LOAD);

    const newAccountFee = selectedFee();
    expect(newAccountFee.amount).toBe(
      BigNumber.from('225060')
        .mul(BigNumber.from(newAccountFee.maxFeePerGas))
        .toString(),
    );
  });

  test('a new native value for the same recipient keeps the fee shown', async () => {
    const { result, rerender } = renderTransactionGas(NEW_ACCOUNT);
    await waitFor(() => expect(result.current.isLoading).toBe(false), LOAD);

    // A send max re-requests the estimate with a new value on every fee poll.
    rerender({
      transactionRequest: sendRequest(NEW_ACCOUNT, '0x2386f26fc0ffff'),
    });
    expect(result.current.isLoading).toBe(false);

    await waitFor(
      () => expect(provider.estimateGas).toHaveBeenCalledTimes(2),
      LOAD,
    );
    expect(result.current.isLoading).toBe(false);
  });
});
