import {
  type BatchCall,
  prepareBatchedTransaction,
  supportsDelegation,
} from '@rainbow-me/delegation';
import { type Address, concatHex, numberToHex } from 'viem';

import type { TransactionEnvelope } from '~/core/types/transactions';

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
 * Prepares the wallet's self-call for simulation and fee estimation.
 * The SDK requires a nonce to build the unsigned authorization, but only
 * its target affects the preview. The wallet selects the nonce at submission.
 */
export async function prepareSendCallsEnvelope(
  sendParams: SendCallsParams,
  from: Address,
): Promise<TransactionEnvelope> {
  const chainId = Number(sendParams.chainId);
  const { supported } = await supportsDelegation({ address: from, chainId });
  if (!supported) throw new Error('Delegation unavailable for this batch');

  const calls = sendCallsParamsToBatchCalls(sendParams, from);
  const batch = await prepareBatchedTransaction({
    from,
    calls,
    chainId,
    nonce: 0,
  });

  const transaction = {
    chainId,
    from,
    to: batch.to,
    data: batch.data,
    value: numberToHex(getBatchValue(calls)),
  };

  const authorization = batch.authorization_list?.[0];
  if (!authorization) return { transaction };

  const delegationCode = concatHex(['0xef0100', authorization.address]);
  return { transaction, delegationCode };
}

/**
 * The wallet sends the total call value to itself when executing a batch.
 */
export function getBatchValue(calls: BatchCall[]): bigint {
  return calls.reduce((sum, call) => sum + BigInt(call.value ?? 0), 0n);
}
