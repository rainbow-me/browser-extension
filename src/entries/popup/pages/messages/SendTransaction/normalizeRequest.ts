import { TransactionRequest } from '@ethersproject/abstract-provider';
import { type Hex, isHex } from 'viem';

import type { SendCallsParams } from '~/core/sendCalls/types';
import { ProviderRequestPayload } from '~/core/transports/providerRequestTransport';

const isHexString = (v: unknown): v is Hex => isHex(v);

const isSendCallsCall = (
  call: unknown,
): call is SendCallsParams['calls'][0] => {
  if (call === null || typeof call !== 'object') return false;
  const c = call as Record<string, unknown>;
  if (c.to !== undefined && !isHexString(c.to)) return false;
  if (c.data !== undefined && !isHexString(c.data)) return false;
  if (c.value !== undefined && !isHexString(c.value)) return false;
  return true;
};

export function isSendCallsParams(params: unknown): params is SendCallsParams {
  if (!params || typeof params !== 'object') return false;
  const p = params as Record<string, unknown>;
  if (typeof p.version !== 'string') return false;
  if (!isHexString(p.chainId)) return false;
  if (p.from !== undefined && !isHexString(p.from)) return false;
  if (!Array.isArray(p.calls)) return false;
  if (!p.calls.every(isSendCallsCall)) return false;
  if (p.id !== undefined && typeof p.id !== 'string') return false;
  if (p.atomicRequired !== undefined && typeof p.atomicRequired !== 'boolean')
    return false;
  return true;
}

const isTransactionRequestLike = (p: unknown): p is TransactionRequest =>
  p !== null && typeof p === 'object' && !Array.isArray(p);

/**
 * Returns the unsigned transaction. Batches use the delegation SDK's prepared envelope.
 */
export function getTransactionRequestFromRequest(
  request: ProviderRequestPayload,
): TransactionRequest | null {
  const transaction = request.params?.[0];
  return request.method === 'eth_sendTransaction' &&
    isTransactionRequestLike(transaction)
    ? transaction
    : null;
}

export const isWalletSendCallsRequest = (
  request: ProviderRequestPayload,
): boolean => request?.method === 'wallet_sendCalls';

export const getSendCallsParams = (
  request: ProviderRequestPayload,
): SendCallsParams | null => {
  if (request?.method !== 'wallet_sendCalls') return null;
  const params = request?.params?.[0];
  return isSendCallsParams(params) ? params : null;
};
