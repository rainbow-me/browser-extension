import { renderHook } from '@testing-library/react';
import { encodeFunctionData, erc20Abi } from 'viem';
import { describe, expect, it, vi } from 'vitest';

import { ETH_MAINNET_ASSET, USDC_MAINNET_ASSET } from '~/test/utils';

import { useSendState } from './useSendState';

vi.mock('../useEns', () => ({
  useEns: () => ({
    ensAddress: '0x0000000000000000000000000000000000000001',
  }),
}));

describe('token sends after NFT retirement', () => {
  it('keeps native sends addressed to the recipient with the exact value', () => {
    const { result } = renderHook(() =>
      useSendState({
        asset: { ...ETH_MAINNET_ASSET, address: 'eth' },
        assetAmount: '0.5',
        rawMaxAssetBalanceAmount: '1000000000000000000',
      }),
    );

    expect(result.current.txToAddress).toBe(result.current.toAddress);
    expect(BigInt(result.current.value)).toBe(500000000000000000n);
    expect(result.current.data).toBe('0x');
    expect(result.current.maxAssetBalanceParams).toEqual({
      value: '1000000000000000000',
    });
  });

  it('keeps ERC-20 sends addressed to the contract with exact transfer units', () => {
    const { result } = renderHook(() =>
      useSendState({
        asset: USDC_MAINNET_ASSET,
        assetAmount: '1.234567',
        rawMaxAssetBalanceAmount: '2000000',
      }),
    );

    expect(result.current.txToAddress).toBe(USDC_MAINNET_ASSET.address);
    expect(BigInt(result.current.value)).toBe(0n);
    expect(result.current.data).toBe(
      encodeFunctionData({
        abi: erc20Abi,
        functionName: 'transfer',
        args: ['0x0000000000000000000000000000000000000001', 1234567n],
      }),
    );
  });
});
