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

import { getFunctionSelector } from '../data/requestPayload';

import { signingClient } from './signingPreviewQueries';

/** The recipient identified by the signing request, with its available contract metadata. */
export type SigningTarget = {
  address: Address;
  type: 'to' | 'contract';
  name?: string;
  iconUrl?: string;
  method?: string;
  sourceCodeStatus?: VerificationStatus;
  createdAt?: string;
};

/**
 * Resolves the recipient of a signing request. The address and four-byte selector
 * remain available if metadata is missing. Contract creation has no recipient.
 */
export function useSigningTarget(
  chainId: ChainId,
  to: unknown,
  calldata: unknown,
): SigningTarget | undefined {
  const selector = useMemo(() => getFunctionSelector(calldata), [calldata]);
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
    type: contract ? 'contract' : 'to',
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
