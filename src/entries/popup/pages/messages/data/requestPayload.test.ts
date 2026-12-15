import { encodeFunctionData, erc20Abi, zeroAddress } from 'viem';
import { expect, it } from 'vitest';

import {
  getSimulationTransaction,
  getTransferRecipient,
} from './requestPayload';

it('previews the calldata used by the signer, never an input-only or conflicting call', () => {
  const data = '0xaabb';
  const preview = (
    transaction: Parameters<typeof getSimulationTransaction>[0],
  ) => getSimulationTransaction(transaction, zeroAddress, 1);

  expect(preview({ to: zeroAddress }).data).toBe('0x');
  expect(preview({ data, input: '0xAABB' }).data).toBe(data);
  expect(() => preview({ input: data })).toThrow();
  expect(() => preview({ data, input: '0xcc' })).toThrow();
});

it('records the recipient of a direct transfer, not the spender in an approval with the same arguments', () => {
  const recipient = '0x0000000000000000000000000000000000000001';
  const args = [recipient, 3n] as const;
  expect(
    getTransferRecipient(
      encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args }),
    ),
  ).toBe(recipient);
  expect(
    getTransferRecipient(
      encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args }),
    ),
  ).toBeUndefined();
});
