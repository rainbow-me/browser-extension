import { BigNumber } from '@ethersproject/bignumber';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { useNetworkStore } from '~/core/state/networks/networks';
import { ChainId } from '~/core/types/chains';

import { estimateApprove, estimateApproveGasLimit } from './unlock';

const { estimateApproveGas } = vi.hoisted(() => ({
  estimateApproveGas: vi.fn(),
}));

vi.mock('@ethersproject/contracts', () => ({
  Contract: vi.fn(function () {
    return { estimateGas: { approve: estimateApproveGas } };
  }),
}));

vi.mock('~/core/viem/clientToProvider', () => ({
  getProvider: vi.fn(),
}));

const args = {
  owner: '0x00000000000000000000000000000000000000a1',
  tokenAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
  spender: '0x00000000009726632680fb29d3f7a9734e3010e2',
  chainId: ChainId.mainnet,
} as const;

describe('approval gas estimates', () => {
  beforeEach(() => {
    estimateApproveGas.mockReset();
  });

  test('returns the node estimate', async () => {
    estimateApproveGas.mockResolvedValue(BigNumber.from(129_376));

    await expect(estimateApproveGasLimit(args)).resolves.toBe('129376');
    await expect(estimateApprove(args)).resolves.toBe('129376');
  });

  // A first approval needs ~130k after Glamsterdam: the signing path must not
  // fall back to the chain's basic approval units
  test('throws for signing when the node cannot estimate', async () => {
    estimateApproveGas.mockRejectedValue(new Error('rpc down'));

    await expect(estimateApproveGasLimit(args)).rejects.toThrow('rpc down');
  });

  test('throws for signing when the estimate is empty', async () => {
    estimateApproveGas.mockResolvedValue(undefined);

    await expect(estimateApproveGasLimit(args)).rejects.toThrow(
      'approval gas estimate is empty',
    );
  });

  test('falls back for fee display when the node cannot estimate', async () => {
    estimateApproveGas.mockRejectedValue(new Error('rpc down'));

    await expect(estimateApprove(args)).resolves.toBe(
      `${
        useNetworkStore.getState().getChainGasUnits(ChainId.mainnet).basic
          .approval
      }`,
    );
  });
});
