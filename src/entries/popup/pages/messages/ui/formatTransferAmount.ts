import BigNumber from 'bignumber.js';

import {
  type SupportedCurrencyKey,
  supportedCurrencies,
} from '~/core/references/supportedCurrencies';

/** Maximum precision for values in the selected currency, including ETH. */
export const MAX_CURRENCY_DECIMALS = 6;

/**
 * Rounds to the precision of the display currency. Without a price, keeps
 * three decimal places, or three significant digits for amounts below one.
 */
export function formatTransferAmount(
  value: string,
  currency: SupportedCurrencyKey,
  price?: string,
): string {
  const amount = new BigNumber(value);
  const unitPrice = Number(price);
  if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
    return (
      amount.lt(1) ? amount.precision(3) : amount.decimalPlaces(3)
    ).toFormat();
  }

  const currencyDecimals = Math.min(
    supportedCurrencies[currency].decimals,
    MAX_CURRENCY_DECIMALS,
  );
  const tokenDecimals = Math.max(
    0,
    Math.ceil(Math.log10(unitPrice)) + currencyDecimals,
  );
  const rounded = amount.decimalPlaces(tokenDecimals);
  return (rounded.isZero() ? amount.precision(1) : rounded).toFormat();
}
