import type { TransactionRequest } from '@ethersproject/abstract-provider';
import {
  type Address,
  type Hex,
  decodeFunctionData,
  erc20Abi,
  getAbiItem,
  isAddress,
  isHex,
  size,
  sliceHex,
} from 'viem';

import type { SimulationTransaction } from '~/core/simulation/types';
import { matchesTransactionSender } from '~/core/utils/connectedApps';

const ERC20_TRANSFER_ABI = [
  getAbiItem({ abi: erc20Abi, name: 'transfer' }),
] as const;

/**
 * Returns the first four bytes of calldata, or undefined for malformed or shorter inputs.
 */
export function getFunctionSelector(calldata: unknown): Hex | undefined {
  if (!isCalldata(calldata) || size(calldata) < 4) return undefined;
  return sliceHex(calldata, 0, 4);
}

function isCalldata(value: unknown): value is Hex {
  return isHex(value) && value.length % 2 === 0;
}

/**
 * Builds the preview from the fields used by the signer. An input alias must
 * agree with data: the signer does not use input as a substitute for calldata.
 */
export function getSimulationTransaction(
  transaction: TransactionRequest & { input?: unknown },
  address: string,
  chainId: number,
): SimulationTransaction {
  if (!transaction || !isAddress(address, { strict: false }))
    throw new Error('Missing transaction or signing address');

  const { from, to, input } = transaction;
  const data = transaction.data === '' ? '0x' : transaction.data ?? '0x';
  const value = transaction.value ?? 0;

  if (!matchesTransactionSender(from, address)) {
    throw new Error('Transaction sender does not match the signing account');
  }
  if (
    to != null &&
    (typeof to !== 'string' || !isAddress(to, { strict: false }))
  )
    throw new Error('Invalid simulation recipient');
  if (!isCalldata(data)) throw new Error('Invalid transaction calldata');
  if (
    input != null &&
    (!isCalldata(input) || input.toLowerCase() !== data.toLowerCase())
  ) {
    throw new Error('Transaction input does not match data');
  }
  if (
    typeof value !== 'string' &&
    typeof value !== 'number' &&
    typeof value !== 'bigint'
  )
    throw new Error('Invalid simulation value');

  return { chainId, from: address, to, data, value: BigInt(value) };
}

/**
 * A direct ERC-20 transfer records its token recipient rather than the contract as its destination.
 */
export function getTransferRecipient(data: string): Address | undefined {
  if (!isHex(data) || data === '0x') return undefined;
  try {
    return decodeFunctionData({ abi: ERC20_TRANSFER_ABI, data }).args[0];
  } catch {
    return undefined;
  }
}
