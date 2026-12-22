import { type QueriesOptions, useQueries } from '@tanstack/react-query';
import { useMemo } from 'react';

import { metadataRequester } from '~/core/graphql';
import {
  type SigningTokenQuery,
  signingToken,
} from '~/core/graphql/queries/signing';
import { getPermit2Limit, verifyPermit2 } from '~/core/simulation/permit2';
import { withSimulationRpc } from '~/core/simulation/rpc';
import { displaySymbol } from '~/core/simulation/tokenDisplay';
import type { Permit2AllowanceEffect } from '~/core/simulation/types';
import { useNetworkStore } from '~/core/state/networks/networks';
import { handleRpcUrl } from '~/core/viem/clientRpc';

import {
  type Permit2Approval,
  readPermit2Approval,
} from '../data/permit2Approval';

import { signingClient } from './signingPreviewQueries';

type SignedApproval = { effect: Permit2AllowanceEffect; icon?: string | null };

type ApprovalQueries =
  | []
  | [
      { queryFnData: Permit2Approval | null },
      { queryFnData: SigningTokenQuery },
    ];

/**
 * Verifies the deployment in parallel with the token lookup. Without token
 * metadata the cap stays in base units; without proof it is not shown.
 */
export function useSignedApproval(
  id: number,
  chainId: number | undefined,
  message: string,
): { approval?: SignedApproval; pending: boolean } {
  const chain = useNetworkStore((s) =>
    chainId ? s.getActiveRpcForChain(chainId) : null,
  );

  const queries = useMemo<QueriesOptions<ApprovalQueries>>(() => {
    if (!chain || !chainId) return [];

    const permit = readPermit2Approval(message, chainId);
    if (!permit) return [];

    const rpcUrl = handleRpcUrl(chain);
    const variables = { chainId, address: permit.details.token };

    return [
      {
        queryKey: ['signedApproval', id, chainId, rpcUrl],
        queryFn: async ({ signal }) => {
          const verified = await withSimulationRpc(rpcUrl, signal, (rpc) =>
            verifyPermit2(rpc, chainId),
          );
          return verified ? permit : null;
        },
      },
      {
        queryKey: ['signingToken', variables],
        queryFn: ({ signal }) =>
          metadataRequester<SigningTokenQuery>(signingToken, variables, {
            signal,
          }),
      },
    ];
  }, [chain, chainId, id, message]);

  const [verification, metadata] = useQueries<ApprovalQueries>(
    { queries },
    signingClient,
  );
  const permit = verification?.data;
  const pending = verification?.status === 'pending';
  const token = metadata?.data?.token;

  return useMemo(() => {
    if (!permit) return { pending };

    const { details, spender } = permit;
    const decimals =
      token &&
      Number.isInteger(token.decimals) &&
      token.decimals >= 0 &&
      token.decimals <= 255
        ? token.decimals
        : null;
    const asset = {
      kind: 'token',
      address: details.token,
      label: displaySymbol(token?.symbol ?? null, details.token),
    } as const;
    const permission = { via: 'permit2', asset, spender } as const;
    const effect: Permit2AllowanceEffect =
      details.amount === 0n
        ? { ...permission, action: 'revoke' }
        : {
            ...permission,
            action: 'approve',
            ...getPermit2Limit(details.amount, details.expiration, decimals),
          };

    return { approval: { effect, icon: token?.iconUrl }, pending: false };
  }, [pending, permit, token]);
}
