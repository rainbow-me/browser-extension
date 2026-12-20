import { time } from '@storesjs/stores';
import BigNumber from 'bignumber.js';

import { i18n } from '~/core/languages';
import type { SupportedCurrencyKey } from '~/core/references/supportedCurrencies';
import type { Amount, Effect } from '~/core/simulation/types';
import { truncateAddress } from '~/core/utils/address';
import { convertAmountAndPriceToNativeDisplayWithThreshold } from '~/core/utils/numbers';

import type { AssetDetails } from '../data/simulationAssets';

import { formatApprovalExpiry } from './formatApprovalExpiry';
import {
  MAX_CURRENCY_DECIMALS,
  formatTransferAmount,
} from './formatTransferAmount';

type Approval = Extract<Effect, { spender: string | null }>;

/** Text for a single wallet effect, with optional details disclosed when the row is tapped. */
export type RowContent = {
  type: 'send' | 'receive' | 'approve' | 'revoke' | 'unavailable';
  label: string;
  action?: string;
  convertedValue?: string;
  expiryBadge?: string;
  details?: () => string;
};

/**
 * Describes the wallet effect in the signing row. Approval rows show the resulting
 * permission; tapping one discloses its contract, spender and exact expiry when known.
 */
export function getSimulationRowContent(
  effect: Effect,
  currency: SupportedCurrencyKey,
  metadata: AssetDetails,
  contractName?: string,
): RowContent {
  if ('spender' in effect)
    return getApprovalRow(effect, metadata.name, contractName);

  const asset = metadata.name || effect.asset.label;
  if (effect.action === 'unavailable')
    return {
      type: 'unavailable',
      label: i18n.t('simulation.event_row.balance_unavailable', { asset }),
    };

  const { quantity } = effect;
  if (quantity.unit === 'base' || effect.asset.kind === 'nft') {
    return {
      type: effect.action,
      label: `${formatQuantity(quantity)} ${asset}`,
    };
  }

  const unitPrice = metadata.isDisplayCurrency ? '1' : metadata.price;
  const amount = formatTransferAmount(quantity.value, currency, unitPrice);

  return {
    type: effect.action,
    label: `${amount} ${asset}`,
    convertedValue: metadata.price
      ? convertAmountAndPriceToNativeDisplayWithThreshold(
          quantity.value,
          metadata.price,
          currency,
          MAX_CURRENCY_DECIMALS,
        ).display
      : undefined,
  };
}

/**
 * Formats the spending limit and disclosure identically for signed and transacted approvals.
 */
export function getApprovalRow(
  effect: Approval,
  name?: string,
  contractName?: string,
): RowContent {
  const asset = name || effect.asset.label;
  const unnamedCollection =
    effect.asset.kind === 'collection' && asset === effect.asset.address;
  const label = unnamedCollection
    ? contractName || truncateAddress(effect.asset.address)
    : asset;

  const details = () => describeApproval(effect);

  if (effect.action === 'unavailable') {
    return {
      type: 'unavailable',
      action: i18n.t('simulation.event_row.approval_details'),
      label: i18n.t('simulation.event_row.approval_unavailable', {
        asset: label,
      }),
      details,
    };
  }
  if (effect.action === 'revoke') return { type: 'revoke', label, details };

  const limit =
    effect.quantity === 'all'
      ? i18n.t('simulation.event_row.all_collection_nfts', {
          collection: label,
        })
      : `${formatQuantity(effect.quantity)} ${label}`;
  const expiryBadge =
    'expiresAt' in effect && effect.expiresAt !== null
      ? formatApprovalExpiry(effect.expiresAt)
      : undefined;

  return {
    type: 'approve',
    action:
      effect.action === 'reduceApproval'
        ? i18n.t('simulation.event_row.reduce_approval_to')
        : undefined,
    label: limit,
    expiryBadge,
    details,
  };
}

function describeApproval(effect: Approval): string {
  const lines: string[] = [];
  if ('quantity' in effect) {
    const limit =
      effect.quantity === 'all'
        ? i18n.t('simulation.event_row.all_nfts')
        : `${formatQuantity(effect.quantity)} ${effect.asset.label}`;
    lines.push(limit);
    if ('expiresAt' in effect && effect.expiresAt !== null) {
      const date = new Date(time.seconds(effect.expiresAt));
      const expiry = Number.isNaN(date.getTime())
        ? i18n.t('simulation.event_row.distant_expiry', {
            timestamp: String(effect.expiresAt),
          })
        : date.toLocaleString(i18n.locale.replace('_', '-'), {
            timeZoneName: 'short',
          });
      lines.push(i18n.t('simulation.event_row.expires', { date: expiry }));
    }
    lines.push('');
  } else if (effect.asset.kind === 'nft') {
    lines.push(`NFT #${effect.asset.tokenId}`);
  }

  lines.push(
    i18n.t(
      effect.asset.kind === 'collection'
        ? 'simulation.event_row.collection_contract'
        : 'simulation.event_row.token_contract',
      { address: effect.asset.address },
    ),
  );
  if (effect.spender) {
    lines.push(
      i18n.t(
        'via' in effect
          ? 'simulation.event_row.spender_via_permit'
          : 'simulation.event_row.spender',
        { address: effect.spender },
      ),
    );
  }
  return lines.join('\n');
}

function formatQuantity(quantity: Amount | 'unlimited'): string {
  if (quantity === 'unlimited') return i18n.t('simulation.event_row.unlimited');

  const amount = new BigNumber(quantity.value).toFormat();
  return quantity.unit === 'base'
    ? i18n.t('simulation.event_row.base_units', { amount })
    : amount;
}
