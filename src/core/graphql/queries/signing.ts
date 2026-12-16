import gql from 'graphql-tag';

import type {
  Contract,
  ContractFunction,
  Token,
} from '../__generated__/metadata';

/** Display metadata for the token named by a signed permission. */
export type SigningTokenQuery = {
  token?: Pick<Token, 'symbol' | 'decimals' | 'iconUrl'> | null;
};

export const signingToken = gql`
  query signingToken($address: String!, $chainId: Int!) {
    token(address: $address, chainID: $chainId) {
      symbol
      decimals
      iconUrl
    }
  }
`;

/** Destination and optional selector metadata for the signing sheet. */
export type SigningContractDetailsQuery = {
  contract?: Pick<
    Contract,
    'name' | 'iconURL' | 'typeLabel' | 'sourceCodeVerified' | 'created'
  > | null;
  contractFunction?: Pick<ContractFunction, 'humanText'> | null;
};

export const signingContractDetails = gql`
  query signingContractDetails(
    $chainID: Int!
    $address: String!
    $selector: String!
    $hasSelector: Boolean!
  ) {
    contract(chainID: $chainID, address: $address) {
      name
      iconURL
      typeLabel
      sourceCodeVerified
      created
    }
    contractFunction(chainID: $chainID, address: $address, hex: $selector)
      @include(if: $hasSelector) {
      humanText
    }
  }
`;
