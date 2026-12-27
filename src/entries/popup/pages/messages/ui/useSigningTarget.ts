import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { type Address, isAddress } from 'viem';

import { metadataRequester } from '~/core/graphql';
import { VerificationStatus } from '~/core/graphql/__generated__/metadata';
import {
  type SigningContractDetailsQuery,
  signingContractDetails,
} from '~/core/graphql/queries/signing';
import type { ChainId } from '~/core/types/chains';

import {
  getFunctionSelector,
  getTransferRecipient,
} from '../data/requestPayload';

import { signingClient } from './signingPreviewQueries';

/** The transaction destination and, for direct token transfers, the recipient. */
export type SigningTarget = {
  address: Address;
  type: 'to' | 'contract';
  transferRecipient?: Address;
  name?: string;
  iconUrl?: string;
  method?: string;
  sourceCodeStatus?: VerificationStatus;
  createdAt?: string;
};

/**
 * Identifies the destination and transfer recipient without waiting for
 * contract metadata. Contract creation has no destination.
 */
export function useSigningTarget(
  chainId: ChainId,
  to: unknown,
  calldata: unknown,
): SigningTarget | undefined {
  const { selector, transferRecipient } = useMemo(
    () => ({
      selector: getFunctionSelector(calldata),
      transferRecipient: getTransferRecipient(calldata),
    }),
    [calldata],
  );

  const variables =
    typeof to === 'string' && isAddress(to, { strict: false })
      ? {
          chainID: chainId,
          address: to,
          selector: selector ?? '',
          hasSelector: !!selector,
        }
      : undefined;

  const { data } = useQuery(
    {
      queryKey: ['signingTarget', variables],
      enabled: !!variables,
      queryFn: variables
        ? ({ signal }) =>
            metadataRequester<SigningContractDetailsQuery>(
              signingContractDetails,
              variables,
              { signal },
            )
        : undefined,
    },
    signingClient,
  );

  if (!variables) return undefined;

  const contract = data?.contract;

  return {
    address: variables.address,
    type: contract || transferRecipient ? 'contract' : 'to',
    transferRecipient,
    name: contract?.name,
    iconUrl: contract?.iconURL,
    method: data?.contractFunction?.humanText || selector,
    sourceCodeStatus: contract ? sourceCodeStatus(contract) : undefined,
    createdAt:
      typeof contract?.created === 'string' ? contract.created : undefined,
  };
}

/**
 * ERC-20 verification in Rainbow metadata refers to token curation, not source code.
 */
function sourceCodeStatus(
  contract: NonNullable<SigningContractDetailsQuery['contract']>,
): VerificationStatus {
  if (
    contract.typeLabel.toLowerCase() === 'erc20' ||
    contract.sourceCodeVerified == null
  )
    return VerificationStatus.Unknown;
  return contract.sourceCodeVerified
    ? VerificationStatus.Verified
    : VerificationStatus.Unverified;
}
