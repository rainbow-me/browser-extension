import { type Quote, SwapType } from '@rainbow-me/swaps';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { useNetworkStore } from '~/core/state/networks/networks';
import { ChainId } from '~/core/types/chains';

import { estimateGasWithPadding } from '../../utils/gas';
import { estimateSwapGasLimitWithFakeApproval } from '../utils';

import { estimateCrosschainSwapGasLimit } from './crosschainSwap';
import {
  createSwapGasLimitEstimate,
  estimateSwapGasLimit,
  estimateSwapGasLimits,
} from './swap';

vi.mock('~/core/viem/clientToProvider', () => ({
  getProvider: vi.fn(() => ({})),
}));

vi.mock('../utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils')>()),
  estimateSwapGasLimitWithFakeApproval: vi.fn(),
}));

vi.mock('../../utils/gas', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/gas')>()),
  estimateGasWithPadding: vi.fn(),
}));

vi.mock('@rainbow-me/swaps', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@rainbow-me/swaps')>()),
  getQuoteExecutionDetails: vi.fn(() => ({
    params: {},
    method: vi.fn(),
    methodArgs: [],
  })),
}));

// Backend gas units: basic swap 200k, so the fee fallback is 200k × 1.5
const BASIC_SWAP = '200000';
const FEE_FALLBACK = '300000';
const QUOTE_DEFAULT = '600000';

const quote = (overrides: Partial<Quote> = {}) =>
  ({
    from: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
    swapType: SwapType.normal,
    defaultGasLimit: QUOTE_DEFAULT,
    buyAmount: '1',
    ...overrides,
  }) as unknown as Quote;

beforeEach(() => {
  vi.spyOn(useNetworkStore, 'getState').mockReturnValue({
    getChainGasUnits: () => ({
      basic: { swap: BASIC_SWAP, approval: '60000', tokenTransfer: '65000' },
      wrapped: { wrap: '31000', unwrap: '40000' },
    }),
  } as unknown as ReturnType<typeof useNetworkStore.getState>);
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('createSwapGasLimitEstimate', () => {
  test('uses one limit for both when given one', () => {
    expect(createSwapGasLimitEstimate('250000')).toEqual({
      transactionGasLimit: '250000',
      feeEstimateGasLimit: '250000',
    });
  });

  test('never shows a fee for more gas than the transaction can spend', () => {
    expect(createSwapGasLimitEstimate('250000', '300000')).toEqual({
      transactionGasLimit: '250000',
      feeEstimateGasLimit: '250000',
    });
  });
});

describe('estimateSwapGasLimits', () => {
  test('approval swap: signs and shows the search result', async () => {
    vi.mocked(estimateSwapGasLimitWithFakeApproval).mockResolvedValue(
      '1400000',
    );

    expect(
      await estimateSwapGasLimits({
        chainId: ChainId.mainnet,
        requiresApprove: true,
        quote: quote(),
      }),
    ).toEqual({
      transactionGasLimit: '1400000',
      feeEstimateGasLimit: '1400000',
    });
  });

  test("approval swap the search can't size: signs with the quote's limit, shows a typical swap", async () => {
    vi.mocked(estimateSwapGasLimitWithFakeApproval).mockResolvedValue(
      undefined,
    );

    expect(
      await estimateSwapGasLimits({
        chainId: ChainId.mainnet,
        requiresApprove: true,
        quote: quote(),
      }),
    ).toEqual({
      transactionGasLimit: QUOTE_DEFAULT,
      feeEstimateGasLimit: FEE_FALLBACK,
    });
  });

  test('approval swap off mainnet: no search, same fallback split', async () => {
    expect(
      await estimateSwapGasLimits({
        chainId: ChainId.optimism,
        requiresApprove: true,
        quote: quote(),
      }),
    ).toEqual({
      transactionGasLimit: QUOTE_DEFAULT,
      feeEstimateGasLimit: FEE_FALLBACK,
    });
    expect(estimateSwapGasLimitWithFakeApproval).not.toHaveBeenCalled();
  });

  test('swap without approval: signs and shows the node estimate', async () => {
    vi.mocked(estimateGasWithPadding).mockResolvedValue('180000');

    expect(
      await estimateSwapGasLimits({
        chainId: ChainId.mainnet,
        quote: quote(),
      }),
    ).toEqual({
      transactionGasLimit: '180000',
      feeEstimateGasLimit: '180000',
    });
  });

  test('swap without approval whose estimate fails: fallback split', async () => {
    vi.mocked(estimateGasWithPadding).mockRejectedValue(new Error('revert'));

    expect(
      await estimateSwapGasLimits({
        chainId: ChainId.mainnet,
        quote: quote(),
      }),
    ).toEqual({
      transactionGasLimit: QUOTE_DEFAULT,
      feeEstimateGasLimit: FEE_FALLBACK,
    });
  });

  test("a quote limit below a typical swap caps the fee's limit", async () => {
    vi.mocked(estimateGasWithPadding).mockResolvedValue(null);

    expect(
      await estimateSwapGasLimits({
        chainId: ChainId.mainnet,
        quote: quote({ defaultGasLimit: '250000' }),
      }),
    ).toEqual({
      transactionGasLimit: '250000',
      feeEstimateGasLimit: '250000',
    });
  });

  test("wrap whose estimate fails: signs with the quote's limit, shows the wrap units", async () => {
    vi.mocked(estimateGasWithPadding).mockRejectedValue(new Error('revert'));

    expect(
      await estimateSwapGasLimits({
        chainId: ChainId.mainnet,
        quote: quote({ swapType: SwapType.wrap, defaultGasLimit: '60000' }),
      }),
    ).toEqual({
      transactionGasLimit: '60000',
      feeEstimateGasLimit: '31000',
    });
  });

  test('estimateSwapGasLimit returns the limit the transaction is signed with', async () => {
    vi.mocked(estimateSwapGasLimitWithFakeApproval).mockResolvedValue(
      undefined,
    );

    expect(
      await estimateSwapGasLimit({
        chainId: ChainId.mainnet,
        requiresApprove: true,
        quote: quote(),
      }),
    ).toBe(QUOTE_DEFAULT);
  });
});

describe('estimateCrosschainSwapGasLimit', () => {
  const bridgeQuote = () =>
    quote({
      swapType: SwapType.crossChain,
      routes: [{ userTxs: [{ gasFees: { gasLimit: '350000' } }] }],
    } as unknown as Partial<Quote>) as unknown as Parameters<
      typeof estimateCrosschainSwapGasLimit
    >[0]['quote'];

  test("approval bridge the search can't size: signs with the quote's limit, not the route's", async () => {
    vi.mocked(estimateSwapGasLimitWithFakeApproval).mockResolvedValue(
      undefined,
    );

    expect(
      await estimateCrosschainSwapGasLimit({
        chainId: ChainId.mainnet,
        requiresApprove: true,
        quote: bridgeQuote(),
      }),
    ).toBe(QUOTE_DEFAULT);
  });

  test('approval bridge: signs with the search result', async () => {
    vi.mocked(estimateSwapGasLimitWithFakeApproval).mockResolvedValue('450000');

    expect(
      await estimateCrosschainSwapGasLimit({
        chainId: ChainId.mainnet,
        requiresApprove: true,
        quote: bridgeQuote(),
      }),
    ).toBe('450000');
  });
});
