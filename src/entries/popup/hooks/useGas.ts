/* eslint-disable no-nested-ternary */
import { TransactionRequest } from '@ethersproject/abstract-provider';
import { CrosschainQuote, Quote, QuoteError } from '@rainbow-me/swaps';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Address } from 'viem';

import {
  isSameGasEstimateRequest,
  useEstimateGasLimit,
  useGasData,
} from '~/core/resources/gas';
import { isLegacyMeteorologyFeeData } from '~/core/resources/gas/classification';
import { useEstimateApprovalGasLimit } from '~/core/resources/gas/estimateApprovalGasLimit';
import { useEstimateSwapGasLimit } from '~/core/resources/gas/estimateSwapGasLimit';
import { useOptimismL1SecurityFee } from '~/core/resources/gas/optimismL1SecurityFee';
import { useCurrentCurrencyStore, useGasStore } from '~/core/state';
import { useNetworkStore } from '~/core/state/networks/networks';
import { ParsedAsset, ParsedSearchAsset } from '~/core/types/assets';
import { ChainId } from '~/core/types/chains';
import {
  GasFeeLegacyParamsBySpeed,
  GasFeeParamsBySpeed,
  GasSpeed,
} from '~/core/types/gas';
import { gweiToWei, weiToGwei } from '~/core/utils/ethereum';
import {
  gasFeeParamsChanged,
  parseCustomGasFeeLegacyParams,
  parseCustomGasFeeParams,
  parseGasFeeParamsBySpeed,
  withMaxGasFee,
} from '~/core/utils/gas';

import { useDebounce } from './useDebounce';
import usePrevious from './usePrevious';
import { useUserNativeAsset } from './useUserNativeAsset';

const useGas = ({
  chainId,
  address,
  defaultSpeed = GasSpeed.NORMAL,
  estimatedGasLimit,
  transactionGasLimit,
  transactionRequest,
  enabled,
  additionalTime,
  requireEstimatedGasLimit = false,
}: {
  chainId: ChainId;
  address?: Address;
  defaultSpeed?: GasSpeed;
  /** The gas limit the displayed fee uses. */
  estimatedGasLimit?: string;
  /**
   * The gas limit the transaction is signed with, when it can be larger than
   * estimatedGasLimit. The fees then carry maxGasFee for balance checks.
   */
  transactionGasLimit?: string;
  transactionRequest: TransactionRequest | null;
  enabled?: boolean;
  additionalTime?: number;
  /** Show the loading fee state instead of a fee based on a default gas limit while there is no estimate. */
  requireEstimatedGasLimit?: boolean;
}) => {
  const { currentCurrency } = useCurrentCurrencyStore();
  const { data: gasData, isLoading } = useGasData({ chainId });
  const { nativeAsset } = useUserNativeAsset({ chainId, address });
  const needsSecurityFee = useNetworkStore((state) =>
    state.getNeedsL1SecurityFeeChainIds(),
  ).includes(chainId);
  const chainGasUnits = useNetworkStore((state) =>
    state.getChainGasUnits(chainId),
  );
  const prevDefaultSpeed = usePrevious(defaultSpeed);

  const [internalMaxPriorityFee, setInternalMaxPriorityFee] = useState('');
  const [internalMaxBaseFee, setInternalMaxBaseFee] = useState('');
  const [internalGasPrice, setInternalGasPrice] = useState('');

  const legacyGasData =
    gasData && isLegacyMeteorologyFeeData(gasData) ? gasData : undefined;
  const eip1559GasData =
    gasData && !isLegacyMeteorologyFeeData(gasData) ? gasData : undefined;
  const feeType: 'legacy' | 'eip1559' = legacyGasData ? 'legacy' : 'eip1559';
  const debouncedEstimatedGasLimit = useDebounce(estimatedGasLimit, 500);
  const debouncedTransactionGasLimit = useDebounce(transactionGasLimit, 500);
  // When an estimate is required, go to the loading state as soon as it is
  // missing rather than keep the previous (debounced) one for another 500ms.
  const gasLimitForFee = requireEstimatedGasLimit
    ? estimatedGasLimit && (debouncedEstimatedGasLimit || estimatedGasLimit)
    : debouncedEstimatedGasLimit;
  const debouncedMaxPriorityFee = useDebounce(internalMaxPriorityFee, 300);
  const prevDebouncedMaxPriorityFee = usePrevious(debouncedMaxPriorityFee);
  const debouncedMaxBaseFee = useDebounce(internalMaxBaseFee, 300);
  const prevDebouncedMaxBaseFee = usePrevious(debouncedMaxBaseFee);
  const debouncedGasPrice = useDebounce(internalGasPrice, 300);
  const prevDebouncedGasPrice = usePrevious(debouncedGasPrice);

  const prevChainId = usePrevious(chainId);

  const { data: optimismL1SecurityFee } = useOptimismL1SecurityFee(
    {
      transactionRequest: useDebounce(transactionRequest || {}, 500),
      chainId,
    },
    { enabled: needsSecurityFee },
  );

  const {
    selectedGas,
    setSelectedGas,
    gasFeeParamsBySpeed: storeGasFeeParamsBySpeed,
    setGasFeeParamsBySpeed,
    customGasModified,
    setCustomSpeed,
    setCustomLegacySpeed,
    clearCustomGasModified,
  } = useGasStore();
  const customGas = storeGasFeeParamsBySpeed.custom;
  const customEip1559Gas =
    customGas && 'maxPriorityFeePerGas' in customGas ? customGas : undefined;

  const setCustomMaxBaseFee = useCallback((maxBaseFee = '0') => {
    setInternalMaxBaseFee(maxBaseFee);
  }, []);

  const setCustomMaxPriorityFee = useCallback((maxPriorityFee = '0') => {
    setInternalMaxPriorityFee(maxPriorityFee);
  }, []);

  const setCustomGasPrice = useCallback((gasPrice = '0') => {
    setInternalGasPrice(gasPrice);
  }, []);

  useQuery({
    queryKey: [
      'customSpeedByBaseFee',
      gasData,
      prevDebouncedMaxBaseFee,
      debouncedMaxBaseFee,
      enabled,
      feeType,
      nativeAsset,
      chainId,
      currentCurrency,
    ],
    queryFn: () => {
      if (!eip1559GasData || !nativeAsset) return;
      const { data } = eip1559GasData;
      const currentBaseFee = data.currentBaseFee;
      const secondsPerNewBlock = data.secondsPerNewBlock;

      const blocksToConfirmation = {
        byBaseFee: data.blocksToConfirmationByBaseFee,
        byPriorityFee: data.blocksToConfirmationByPriorityFee,
      };

      const newCustomSpeed = parseCustomGasFeeParams({
        currentBaseFee,
        maxPriorityFeeWei:
          customEip1559Gas?.maxPriorityFeePerGas?.amount ?? '0',
        speed: GasSpeed.CUSTOM,
        baseFeeWei: gweiToWei(debouncedMaxBaseFee || '0'),
        blocksToConfirmation,
        gasLimit: estimatedGasLimit || chainGasUnits.basic.tokenTransfer,
        nativeAsset,
        currency: currentCurrency,
        secondsPerNewBlock,
      });
      setCustomSpeed(
        withMaxGasFee(
          newCustomSpeed,
          estimatedGasLimit || chainGasUnits.basic.tokenTransfer,
          estimatedGasLimit && transactionGasLimit,
        ),
      );
      return newCustomSpeed;
    },
    enabled:
      !!gasData &&
      enabled &&
      feeType === 'eip1559' &&
      !!eip1559GasData &&
      !!nativeAsset &&
      prevDebouncedMaxBaseFee !== debouncedMaxBaseFee,
  });

  useQuery({
    queryKey: [
      'customSpeedByPriorityFee',
      gasData,
      prevDebouncedMaxPriorityFee,
      debouncedMaxPriorityFee,
      enabled,
      feeType,
      nativeAsset,
      chainId,
      currentCurrency,
    ],
    queryFn: () => {
      if (!eip1559GasData || !nativeAsset) return;
      const { data } = eip1559GasData;
      const currentBaseFee = data.currentBaseFee;
      const secondsPerNewBlock = data.secondsPerNewBlock;

      const blocksToConfirmation = {
        byBaseFee: data.blocksToConfirmationByBaseFee,
        byPriorityFee: data.blocksToConfirmationByPriorityFee,
      };

      const maxPriorityFeeWei = gweiToWei(debouncedMaxPriorityFee || '0');

      const newCustomSpeed = parseCustomGasFeeParams({
        currentBaseFee,
        maxPriorityFeeWei,
        speed: GasSpeed.CUSTOM,
        baseFeeWei: customEip1559Gas?.maxBaseFee?.amount ?? '0',
        blocksToConfirmation,
        gasLimit: estimatedGasLimit || chainGasUnits.basic.tokenTransfer,
        nativeAsset,
        currency: currentCurrency,
        secondsPerNewBlock,
      });
      setCustomSpeed(
        withMaxGasFee(
          newCustomSpeed,
          estimatedGasLimit || chainGasUnits.basic.tokenTransfer,
          estimatedGasLimit && transactionGasLimit,
        ),
      );
      return newCustomSpeed;
    },
    enabled:
      !!gasData &&
      enabled &&
      feeType === 'eip1559' &&
      !!eip1559GasData &&
      !!nativeAsset &&
      prevDebouncedMaxPriorityFee !== debouncedMaxPriorityFee,
  });

  useQuery({
    queryKey: [
      'customLegacySpeed',
      gasData,
      enabled,
      debouncedGasPrice,
      prevDebouncedGasPrice,
      feeType,
      nativeAsset,
      chainId,
      currentCurrency,
    ],
    queryFn: () => {
      if (!nativeAsset) return;
      const gasPrice = gweiToWei(debouncedGasPrice || '0');
      const newCustomSpeed = parseCustomGasFeeLegacyParams({
        speed: GasSpeed.CUSTOM,
        gasPriceWei: gasPrice,
        gasLimit: estimatedGasLimit || chainGasUnits.basic.tokenTransfer,
        nativeAsset,
        currency: currentCurrency,
        waitTime: 0,
      });
      setCustomLegacySpeed(
        withMaxGasFee(
          newCustomSpeed,
          estimatedGasLimit || chainGasUnits.basic.tokenTransfer,
          estimatedGasLimit && transactionGasLimit,
        ),
      );
      return newCustomSpeed;
    },
    enabled:
      !!gasData &&
      enabled &&
      feeType === 'legacy' &&
      !!legacyGasData &&
      !!nativeAsset &&
      prevDebouncedGasPrice !== debouncedGasPrice,
  });

  const [selectedSpeed, setSelectedSpeed] = useState<GasSpeed>(defaultSpeed);

  const gasFeeParamsBySpeed:
    | GasFeeParamsBySpeed
    | GasFeeLegacyParamsBySpeed
    | null = useMemo(() => {
    if (isLoading || !gasData || !nativeAsset) return null;

    const hasGasPayload = legacyGasData
      ? !!legacyGasData.data?.legacy
      : !!eip1559GasData?.data?.currentBaseFee;
    if (!hasGasPayload) return null;

    const gasLimit = gasLimitForFee || chainGasUnits.basic.tokenTransfer;
    const parsedGasFeeParamsBySpeed = parseGasFeeParamsBySpeed({
      chainId,
      data: gasData,
      gasLimit,
      nativeAsset,
      currency: currentCurrency,
      optimismL1SecurityFee,
      additionalTime,
    });
    // Only next to the displayed fee's own estimate, not the default above
    const maxGasLimit = gasLimitForFee && debouncedTransactionGasLimit;
    const newGasFeeParamsBySpeed = (
      parsedGasFeeParamsBySpeed && maxGasLimit
        ? Object.fromEntries(
            Object.entries(parsedGasFeeParamsBySpeed).map(
              ([speed, gasFeeParams]) => [
                speed,
                withMaxGasFee(gasFeeParams, gasLimit, maxGasLimit),
              ],
            ),
          )
        : parsedGasFeeParamsBySpeed
    ) as typeof parsedGasFeeParamsBySpeed;

    if (
      customGasModified &&
      newGasFeeParamsBySpeed &&
      (prevChainId === chainId || prevChainId === undefined)
    ) {
      newGasFeeParamsBySpeed.custom = storeGasFeeParamsBySpeed.custom;
    }
    return newGasFeeParamsBySpeed;
  }, [
    isLoading,
    gasData,
    nativeAsset,
    legacyGasData,
    eip1559GasData,
    chainId,
    gasLimitForFee,
    debouncedTransactionGasLimit,
    currentCurrency,
    optimismL1SecurityFee,
    additionalTime,
    customGasModified,
    prevChainId,
    storeGasFeeParamsBySpeed.custom,
    chainGasUnits.basic.tokenTransfer,
  ]);

  useEffect(() => {
    if (prevDefaultSpeed !== defaultSpeed) {
      setSelectedSpeed(defaultSpeed);
    }
  }, [defaultSpeed, prevDefaultSpeed]);

  useEffect(() => {
    if (
      enabled &&
      gasFeeParamsBySpeed?.[selectedSpeed] &&
      (gasFeeParamsChanged(selectedGas, gasFeeParamsBySpeed?.[selectedSpeed]) ||
        prevChainId !== chainId)
    ) {
      setSelectedGas({
        selectedGas: gasFeeParamsBySpeed[selectedSpeed],
      });
    }
  }, [
    chainId,
    enabled,
    gasFeeParamsBySpeed,
    prevChainId,
    selectedGas,
    selectedSpeed,
    setSelectedGas,
  ]);

  useEffect(() => {
    if (
      enabled &&
      gasFeeParamsBySpeed?.[selectedSpeed] &&
      (gasFeeParamsChanged(
        storeGasFeeParamsBySpeed[selectedSpeed],
        gasFeeParamsBySpeed[selectedSpeed],
      ) ||
        prevChainId !== chainId)
    ) {
      setGasFeeParamsBySpeed({
        gasFeeParamsBySpeed,
      });
    }
  }, [
    chainId,
    enabled,
    gasFeeParamsBySpeed,
    prevChainId,
    selectedSpeed,
    setGasFeeParamsBySpeed,
    storeGasFeeParamsBySpeed,
  ]);

  useEffect(() => {
    // Only clear when chain actually changed (not on initial mount when prevChainId is undefined)
    if ((prevChainId !== undefined && prevChainId !== chainId) || !chainId) {
      clearCustomGasModified();
    }
  }, [chainId, clearCustomGasModified, prevChainId]);

  return {
    gasFeeParamsBySpeed,
    setSelectedSpeed,
    selectedSpeed,
    isLoading: isLoading || (requireEstimatedGasLimit && !gasLimitForFee),
    setCustomMaxBaseFee,
    setCustomMaxPriorityFee,
    setCustomGasPrice,
    clearCustomGasModified,
    currentBaseFee: eip1559GasData
      ? weiToGwei(eip1559GasData.data?.currentBaseFee ?? '0')
      : '',
    baseFeeTrend: eip1559GasData ? eip1559GasData.data?.baseFeeTrend ?? 0 : 0,
    feeType,
  };
};

export const useTransactionGas = ({
  chainId,
  address,
  defaultSpeed,
  transactionRequest,
  simulatedGasLimit,
}: {
  chainId: ChainId;
  address?: Address;
  defaultSpeed?: GasSpeed;
  transactionRequest: TransactionRequest;
  /** When set (e.g. from metadata simulation), skip RPC estimate and use this gas limit. */
  simulatedGasLimit?: string;
}) => {
  const useRpcEstimate =
    simulatedGasLimit === undefined || simulatedGasLimit === '';
  const debouncedTransactionRequest = useDebounce(transactionRequest, 500);
  const { data: rpcEstimatedGasLimit } = useEstimateGasLimit(
    {
      chainId,
      transactionRequest: debouncedTransactionRequest,
    },
    { enabled: useRpcEstimate },
  );
  // Until the debounced request catches up with a new recipient, chain or
  // calldata, the estimate belongs to the previous request: don't use it.
  const rpcEstimateIsForRequest = isSameGasEstimateRequest(
    { chainId, transactionRequest: debouncedTransactionRequest },
    { chainId, transactionRequest },
  );
  const estimatedGasLimit = useRpcEstimate
    ? (rpcEstimateIsForRequest && rpcEstimatedGasLimit) || undefined
    : simulatedGasLimit;
  return useGas({
    chainId,
    address,
    defaultSpeed,
    estimatedGasLimit,
    transactionRequest,
    enabled: true,
    requireEstimatedGasLimit: true,
  });
};

export const useSwapGas = ({
  chainId,
  defaultSpeed,
  quote,
  assetToSell,
  assetToBuy,
  enabled,
  quoteServiceTime,
}: {
  chainId: ChainId;
  defaultSpeed?: GasSpeed;
  quote?: Quote | CrosschainQuote | QuoteError;
  assetToSell?: ParsedSearchAsset | ParsedAsset;
  assetToBuy?: ParsedSearchAsset | ParsedAsset;
  enabled?: boolean;
  quoteServiceTime?: number;
}) => {
  const { data: swapGasLimits } = useEstimateSwapGasLimit({
    chainId,
    quote,
    assetToSell,
    assetToBuy,
  });

  const transactionRequest: TransactionRequest | null = useMemo(() => {
    if (quote && !(quote as QuoteError).error) {
      const q = quote as Quote | CrosschainQuote;
      const { to, from, value, data } = q;
      return {
        to,
        from,
        value,
        chainId,
        data,
      };
    } else {
      return null;
    }
  }, [chainId, quote]);

  return useGas({
    chainId,
    defaultSpeed,
    estimatedGasLimit: swapGasLimits?.feeEstimateGasLimit,
    transactionGasLimit: swapGasLimits?.transactionGasLimit,
    transactionRequest,
    enabled,
    additionalTime: quoteServiceTime,
  });
};

export const useApprovalGas = ({
  chainId,
  address,
  assetAddress,
  spenderAddress,
  defaultSpeed,
  transactionRequest,
  assetType,
}: {
  chainId: ChainId;
  address: Address;
  assetAddress?: Address;
  spenderAddress?: Address;
  defaultSpeed?: GasSpeed;
  transactionRequest: TransactionRequest;
  assetType: 'erc20' | 'nft';
}) => {
  const { data: estimatedGasLimit } = useEstimateApprovalGasLimit({
    chainId,
    ownerAddress: address,
    assetAddress,
    spenderAddress,
    assetType,
  });

  return useGas({
    chainId,
    address,
    defaultSpeed,
    estimatedGasLimit,
    transactionRequest,
    enabled: true,
  });
};
