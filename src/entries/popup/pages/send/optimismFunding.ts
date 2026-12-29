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

export function getOptimismFundingRoute({
  asset,
  assetAmount,
  visibleAssets,
  activeChainId,
  gasFee,
  enoughAssetBalance,
  enoughNativeAssetForGas,
}: {
  asset: Asset | null;
  assetAmount?: string;
  visibleAssets: Asset[];
  activeChainId: number;
  gasFee?: string;
  enoughAssetBalance?: boolean;
  enoughNativeAssetForGas: boolean;
}) {
  if (
    activeChainId !== ChainId.optimism ||
    asset?.chainId !== ChainId.optimism ||
    asset.isNativeAsset ||
    asset.decimals !== 6 ||
    asset.address.toLowerCase() !== optimismUsdc ||
    !positive(assetAmount) ||
    !positive(gasFee) ||
    enoughAssetBalance === undefined ||
    (enoughAssetBalance && enoughNativeAssetForGas)
  ) {
    return null;
  }

  const hasEth = (chainId: ChainId) =>
    visibleAssets.some(
      (token) =>
        token.chainId === chainId &&
        token.isNativeAsset &&
        token.decimals === 18 &&
        positive(token.balance.amount),
    );

  // No local swap without gas. Avoid suggesting a single route when both
  // USDC and gas are missing.
  if (!enoughNativeAssetForGas) {
    return enoughAssetBalance && hasEth(ChainId.base)
      ? {
          label: 'send.funding.bridge_eth',
          href: 'https://www.bitpont.com/bridge/base/eth/optimism/eth/#bridgeTicket',
        }
      : null;
  }

  if (
    hasEth(ChainId.base) &&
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

  return hasEth(ChainId.optimism)
    ? {
        label: 'send.funding.swap_eth',
        href: 'https://www.bitpont.com/swap/optimism/eth/usdc/#swap-workspace',
      }
    : null;
}
