import type { ParsedUserAsset } from '~/core/types/assets';
import { ChainId } from '~/core/types/chains';

// Circle's native USDC contracts. Bridged USDC.e cannot cover this transfer.
const optimismUsdc = '0x0b2c639c533813f4aa9d7837caf62653d097ff85';
const baseUsdc = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';

type Asset = Pick<
  ParsedUserAsset,
  'address' | 'chainId' | 'decimals' | 'isNativeAsset' | 'balance'
>;

const positive = (value?: string) =>
  !!value && /^(?:\d+|\d*\.\d+)$/.test(value) && /[1-9]/.test(value);

type FundingInput = {
  asset: Asset | null;
  assetAmount?: string;
  visibleAssets: Asset[];
  activeChainId: number;
  gasFee?: string;
  enoughAssetBalance?: boolean;
  enoughNativeAssetForGas: boolean;
};

const hasNativeBalance = (assets: Asset[], chainId: ChainId) =>
  assets.some(
    (token) =>
      token.chainId === chainId &&
      token.isNativeAsset &&
      token.decimals === 18 &&
      positive(token.balance.amount),
  );

const isOptimismSend = ({ activeChainId, asset, assetAmount }: FundingInput) =>
  activeChainId === ChainId.optimism &&
  asset?.chainId === ChainId.optimism &&
  !asset.isNativeAsset &&
  asset.decimals === 6 &&
  asset.address.toLowerCase() === optimismUsdc &&
  positive(assetAmount);

// The asset list omits zero balances, so useGas can have no native asset
// to price. Absence from the list alone is not evidence of zero ETH.
export const needsOptimismGasCheck = (input: FundingInput) =>
  isOptimismSend(input) &&
  input.gasFee === undefined &&
  input.enoughAssetBalance === true &&
  !input.enoughNativeAssetForGas &&
  !hasNativeBalance(input.visibleAssets, ChainId.optimism) &&
  hasNativeBalance(input.visibleAssets, ChainId.base);

export function getOptimismFundingRoute(
  input: FundingInput,
  optimismBalance?: bigint,
) {
  const { visibleAssets, gasFee, enoughAssetBalance, enoughNativeAssetForGas } =
    input;
  if (
    !isOptimismSend(input) ||
    (!positive(gasFee) &&
      !(optimismBalance === 0n && needsOptimismGasCheck(input))) ||
    enoughAssetBalance === undefined ||
    (enoughAssetBalance && enoughNativeAssetForGas)
  ) {
    return null;
  }

  const hasGas = (chainId: ChainId) => hasNativeBalance(visibleAssets, chainId);

  // No local swap without gas. Avoid suggesting a single route when both
  // USDC and gas are missing.
  if (!enoughNativeAssetForGas) {
    return enoughAssetBalance && hasGas(ChainId.base)
      ? {
          label: 'send.funding.bridge_eth',
          href: 'https://www.bitpont.com/bridge/base/eth/optimism/eth/#bridgeTicket',
        }
      : null;
  }

  if (
    hasGas(ChainId.base) &&
    visibleAssets.some(
      (token) =>
        token.chainId === ChainId.base &&
        !token.isNativeAsset &&
        token.decimals === 6 &&
        token.address.toLowerCase() === baseUsdc &&
        positive(token.balance.amount),
    )
  ) {
    return {
      label: 'send.funding.bridge_usdc',
      href: 'https://www.bitpont.com/bridge/base/usdc/optimism/usdc/#bridgeTicket',
    };
  }

  // Match the source contract, precision and gas on the same chain.
  for (const source of [
    {
      chain: ChainId.bsc,
      decimals: 18,
      address: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',
      label: 'send.funding.bridge_bnb',
      slug: 'evm-56',
    },
    {
      chain: ChainId.arbitrum,
      decimals: 6,
      address: '0xaf88d065e77c8cc2239327c5edb3a432268e5831',
      label: 'send.funding.bridge_arbitrum',
      slug: 'arbitrum',
    },
    {
      chain: ChainId.polygon,
      decimals: 6,
      address: '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359',
      label: 'send.funding.bridge_polygon',
      slug: 'polygon',
    },
  ] as const) {
    if (
      hasGas(source.chain) &&
      visibleAssets.some(
        (token) =>
          token.chainId === source.chain &&
          !token.isNativeAsset &&
          token.decimals === source.decimals &&
          token.address.toLowerCase() === source.address &&
          positive(token.balance.amount),
      )
    ) {
      return {
        label: source.label,
        href: `https://www.bitpont.com/bridge/${source.slug}/usdc/optimism/usdc/#bridgeTicket`,
      };
    }
  }

  return hasGas(ChainId.optimism)
    ? {
        label: 'send.funding.swap_eth',
        href: 'https://www.bitpont.com/swap/optimism/eth/usdc/#swap-workspace',
      }
    : null;
}
