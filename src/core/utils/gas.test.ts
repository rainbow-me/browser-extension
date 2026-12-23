import { Provider } from '@ethersproject/abstract-provider';
import { BigNumber } from '@ethersproject/bignumber';
import { describe, expect, test, vi } from 'vitest';

import { useNetworkStore } from '~/core/state/networks/networks';
import { ChainId } from '~/core/types/chains';

import { estimateGasWithPadding } from './gas';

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
  test('estimates an ETH transfer to an address without code instead of returning 21000', async () => {
    const { provider, asProvider } = mockProvider();

    const gasLimit = await estimateGasWithPadding({
      transactionRequest: {
        from: FROM,
        to: TO,
        value: '0x2386f26fc10000',
        data: '0x',
        chainId: ChainId.mainnet,
      },
      provider: asProvider,
    });

    expect(provider.estimateGas).toHaveBeenCalledTimes(1);
    // 204,600 * 1.1
    expect(gasLimit).toBe('225060');
  });

  test('estimates a value transfer with no data field', async () => {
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
