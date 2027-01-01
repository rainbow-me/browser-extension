import { describe, expect, it } from 'vitest';

import { i18n } from '~/core/languages';
import { ChainId } from '~/core/types/chains';

import {
  getOptimismFundingRoute,
  needsOptimismGasCheck,
} from './optimismFunding';

type Send = Parameters<typeof getOptimismFundingRoute>[0];
type Asset = NonNullable<Send['asset']>;

const usdc: Asset = {
  chainId: ChainId.optimism,
  address: '0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85',
  decimals: 6,
  isNativeAsset: false,
  balance: { amount: '2', display: '2' },
};
const baseUsdc: Asset = {
  ...usdc,
  chainId: ChainId.base,
  address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
};
const eth: Asset = {
  chainId: ChainId.optimism,
  address: '0x0000000000000000000000000000000000000000',
  decimals: 18,
  isNativeAsset: true,
  balance: { amount: '0.1', display: '0.1' },
};
const baseEth = { ...eth, chainId: ChainId.base };
const empty = { amount: '0', display: '0' };

const quote = (changes: Partial<Send>) =>
  getOptimismFundingRoute({
    asset: usdc,
    activeChainId: ChainId.optimism,
    assetAmount: '3',
    visibleAssets: [usdc, eth, baseUsdc, baseEth],
    gasFee: '20000',
    enoughAssetBalance: false,
    enoughNativeAssetForGas: true,
    ...changes,
  });

describe('Optimism USDC send funding', () => {
  const missingEth: Send = {
    asset: usdc,
    activeChainId: ChainId.optimism,
    assetAmount: '1',
    visibleAssets: [usdc, baseEth],
    enoughAssetBalance: true,
    enoughNativeAssetForGas: false,
  };

  it('can bridge gas without an estimate only after confirming zero ETH', () => {
    expect(needsOptimismGasCheck(missingEth)).toBe(true);
    expect(getOptimismFundingRoute(missingEth)).toBeNull();
    expect(getOptimismFundingRoute(missingEth, 1n)).toBeNull();
    expect(getOptimismFundingRoute(missingEth, 0n)?.href).toBe(
      'https://www.bitpont.com/bridge/base/eth/optimism/eth/#bridgeTicket',
    );
    expect(needsOptimismGasCheck({ ...missingEth, gasFee: '1' })).toBe(false);
  });

  it('does not request a fallback balance for unrelated or incomplete sends', () => {
    for (const changes of [
      { asset: baseUsdc },
      { activeChainId: ChainId.base },
      { assetAmount: '0' },
      { enoughAssetBalance: false },
      { enoughAssetBalance: undefined },
      { enoughNativeAssetForGas: true },
      { gasFee: '0' },
      { visibleAssets: [usdc] },
      { visibleAssets: [usdc, eth, baseEth] },
    ]) {
      const input = { ...missingEth, ...changes };
      expect(needsOptimismGasCheck(input)).toBe(false);
      expect(getOptimismFundingRoute(input, 0n)).toBeNull();
    }
  });

  it('requires 18-decimal Binance-Peg USDC and BNB on the same network', () => {
    const coin: Asset = {
      ...usdc,
      chainId: ChainId.bsc,
      decimals: 18,
      address: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',
    };
    const gas = { ...eth, chainId: ChainId.bsc };
    expect(quote({ visibleAssets: [coin, gas] })?.href).toBe(
      'https://www.bitpont.com/bridge/evm-56/usdc/optimism/usdc/#bridgeTicket',
    );
    expect(quote({ visibleAssets: [coin, baseEth] })).toBeNull();
    expect(
      quote({ visibleAssets: [{ ...coin, decimals: 6 }, gas] }),
    ).toBeNull();
  });

  it('offers a fixed USDC bridge link when Base USDC and gas are available', () => {
    const route = quote({});
    expect(route?.href).toBe(
      'https://www.bitpont.com/bridge/base/usdc/optimism/usdc/#bridgeTicket',
    );
    expect(i18n.t(route!.label)).toContain('Bridge USDC');
  });

  it('offers only ETH when gas is the sole shortfall', () => {
    const route = quote({
      enoughAssetBalance: true,
      enoughNativeAssetForGas: false,
      assetAmount: '1',
      visibleAssets: [usdc, baseEth],
    });
    expect(route?.href).toBe(
      'https://www.bitpont.com/bridge/base/eth/optimism/eth/#bridgeTicket',
    );
    expect(i18n.t(route!.label)).toContain('Bridge ETH');
  });

  it('requires both the native USDC contract and gas on Base to offer the bridge', () => {
    for (const visibleAssets of [
      [usdc, eth, baseUsdc],
      [usdc, eth, baseEth, { ...baseUsdc, balance: empty }],
      [usdc, eth, baseEth, { ...baseUsdc, address: usdc.address }],
    ]) {
      const route = quote({ visibleAssets });
      expect(route?.href).toBe(
        'https://www.bitpont.com/swap/optimism/eth/usdc/#swap-workspace',
      );
      expect(i18n.t(route!.label)).toContain('Swap ETH');
    }
  });

  it('skips sufficient balances, double shortfalls and unusable funding sources', () => {
    expect(quote({ enoughAssetBalance: true })).toBeNull();
    expect(quote({ enoughNativeAssetForGas: false })).toBeNull();
    expect(quote({ visibleAssets: [usdc, baseUsdc] })).toBeNull();
    expect(
      quote({ visibleAssets: [usdc, { ...eth, isNativeAsset: false }] }),
    ).toBeNull();
    expect(
      quote({
        enoughAssetBalance: true,
        enoughNativeAssetForGas: false,
        visibleAssets: [usdc, { ...baseEth, balance: empty }],
      }),
    ).toBeNull();
  });

  it('rejects other networks, native assets, USDC.e and unexpected decimals', () => {
    expect(quote({ activeChainId: ChainId.base })).toBeNull();
    expect(quote({ asset: baseUsdc })).toBeNull();
    expect(quote({ asset: eth })).toBeNull();
    expect(
      quote({
        asset: {
          ...usdc,
          address: '0x7f5c764cbc14f9669b88837ca1490cca17c31607',
        },
      }),
    ).toBeNull();
    expect(quote({ asset: { ...usdc, decimals: 18 } })).toBeNull();
  });

  it('falls back to English for missing funding labels and the fee warning', () => {
    for (const key of ['bridge_eth', 'bridge_usdc', 'swap_eth', 'disclosure']) {
      const scope = `send.funding.${key}`;
      expect(i18n.t(scope, { locale: 'test_missing_locale' })).toBe(
        i18n.t(scope, { locale: 'en_US' }),
      );
    }
  });

  it('handles a fraction entered without a leading zero', () => {
    expect(quote({ assetAmount: '.5' })).toEqual(quote({ assetAmount: '0.5' }));
    expect(quote({ assetAmount: '.000001' })?.label).toBe(
      'send.funding.bridge_usdc',
    );
    for (const assetAmount of ['.', '.0', '..5', '.5.0', ' .5', '-.5']) {
      expect(quote({ assetAmount })).toBeNull();
    }
  });

  it('waits for the token, amount, fee and balance check', () => {
    expect(quote({ asset: null })).toBeNull();
    expect(quote({ enoughAssetBalance: undefined })).toBeNull();
    for (const value of [undefined, '', '0', '0.00', '-1', 'NaN']) {
      expect(quote({ assetAmount: value })).toBeNull();
      expect(quote({ gasFee: value })).toBeNull();
    }
  });
});
