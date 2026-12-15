import { TransactionRequest } from '@ethersproject/abstract-provider';
import {
  type BatchCall,
  type Transaction as DelegationPreparedTransaction,
  prepareBatchedTransaction,
  supportsDelegation,
} from '@rainbow-me/delegation';
import { type Address, type Hex, concatHex, numberToHex } from 'viem';

import type { SendCallsParams } from './types';

/**
 * Normalizes the dapp's calls for both preparation and execution.
 */
export function sendCallsParamsToBatchCalls(
  sendParams: SendCallsParams,
  from: Address,
): BatchCall[] {
  return sendParams.calls.map((call) => ({
    to: call.to ?? from,
    value: numberToHex(BigInt(call.value ?? '0x0')),
    data: call.data ?? '0x',
  }));
}

/**
 * Provisional nonce is only passed through to the delegation SDK for simulation
 * calldata shape; the real nonce is applied at broadcast.
 */
export async function prepareSendCallsEnvelope({
  sendParams,
  from,
  provisionalNonce,
}: {
  sendParams: SendCallsParams;
  from: Address;
  provisionalNonce: number;
}): Promise<DelegationPreparedTransaction> {
  const chainId = Number(sendParams.chainId);
  const { supported } = await supportsDelegation({ address: from, chainId });
  if (!supported) throw new Error('Delegation unavailable for this batch');

  const calls = sendCallsParamsToBatchCalls(sendParams, from);
  const envelope = await prepareBatchedTransaction({
    from,
    calls,
    chainId,
    nonce: provisionalNonce,
  });

  return { ...envelope, value: numberToHex(getBatchValue(calls)) };
}

/**
 * The wallet sends the total call value to itself when executing a batch.
 */
export function getBatchValue(calls: BatchCall[]): bigint {
  return calls.reduce((sum, call) => sum + BigInt(call.value ?? 0), 0n);
}

/**
 * Builds the EIP-7702 code the sender will have during execution. An existing
 * delegation needs no override: the RPC already sees it on the account.
 */
export function getDelegationCode(
  envelope?: DelegationPreparedTransaction,
): Hex | undefined {
  const authorization = envelope?.authorization_list?.[0];
  return authorization
    ? concatHex(['0xef0100', authorization.address])
    : undefined;
}

/**
 * Adapts the wallet's prepared self-call for fee estimation and the signing preview.
 */
export function envelopeToTransactionRequest(
  envelope: DelegationPreparedTransaction,
  chainId: number,
): TransactionRequest {
  return {
    from: envelope.from,
    to: envelope.to,
    data: envelope.data,
    value: envelope.value,
    chainId,
  };
}
