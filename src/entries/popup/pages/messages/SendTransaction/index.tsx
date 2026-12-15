import { useCallback, useEffect, useMemo, useState } from 'react';
import { Address, getAddress } from 'viem';

import { analytics } from '~/analytics';
import { event } from '~/analytics/event';
import { getWalletContext } from '~/analytics/util';
import config from '~/core/firebase/remoteConfig';
import { i18n } from '~/core/languages';
import { useDappMetadata } from '~/core/resources/metadata/dapp';
import {
  envelopeToTransactionRequest,
  getDelegationCode,
} from '~/core/sendCalls/prepareEnvelope';
import { useGasStore } from '~/core/state';
import { useConnectedToHardhatStore } from '~/core/state/currentSettings/connectedToHardhat';
import { useFeatureFlagLocalOverwriteStore } from '~/core/state/currentSettings/featureFlags';
import { useNetworkStore } from '~/core/state/networks/networks';
import { ProviderRequestPayload } from '~/core/transports/providerRequestTransport';
import { AddressOrEth } from '~/core/types/assets';
import { ChainId } from '~/core/types/chains';
import { NewTransaction, TxHash } from '~/core/types/transactions';
import { chainIdToUse } from '~/core/utils/chains';
import { getDappHost } from '~/core/utils/connectedApps';
import { POPUP_DIMENSIONS } from '~/core/utils/dimensions';
import { isLowerCaseMatch } from '~/core/utils/strings';
import { addNewTransaction } from '~/core/utils/transactions';
import { Bleed, Box, Separator, Stack } from '~/design-system';
import { triggerAlert } from '~/design-system/components/Alert/Alert';
import { TransactionFee } from '~/entries/popup/components/TransactionFee/TransactionFee';
import { showLedgerDisconnectedAlertIfNeeded } from '~/entries/popup/handlers/ledger';
import { useSendAsset } from '~/entries/popup/hooks/send/useSendAsset';
import { useAppSession } from '~/entries/popup/hooks/useAppSession';
import { useWallets } from '~/entries/popup/hooks/useWallets';
import { RainbowError, logger } from '~/logger';

import { popupClient } from '../../../handlers/background';
import * as wallet from '../../../handlers/wallet';
import { AccountSigningWith } from '../AccountSigningWith';
import { useTransactionPreview } from '../ui/signingPreviewQueries';

import { SendTransactionActions } from './SendTransactionActions';
import { SendTransactionInfo } from './SendTransactionsInfo';
import {
  getSendCallsParams,
  getTransactionRequestFromRequest,
  isWalletSendCallsRequest,
} from './normalizeRequest';
import { usePrepareSendCallsEnvelope } from './usePrepareSendCallsEnvelope';

interface ApproveRequestProps {
  approveRequest: (payload: unknown) => void;
  rejectRequest: () => void;
  request: ProviderRequestPayload;
}

export function SendTransaction({
  approveRequest,
  rejectRequest,
  request,
}: ApproveRequestProps) {
  const [waitingForDevice, setWaitingForDevice] = useState(false);
  const [loading, setLoading] = useState(false);
  const { data: dappMetadata } = useDappMetadata({
    url: request?.meta?.sender?.url,
  });
  const { activeSession } = useAppSession({
    host: dappMetadata?.appHost,
  });
  const selectedGas = useGasStore((state) => state.selectedGas);
  const chainsNativeAsset = useNetworkStore((state) =>
    state.getChainsNativeAsset(),
  );
  const selectedWallet = activeSession?.address || '';
  const { connectedToHardhat, connectedToHardhatOp } =
    useConnectedToHardhatStore();
  const { asset, selectAssetAddressAndChain } = useSendAsset();
  const { allWallets, watchedWallets } = useWallets();
  const { featureFlags } = useFeatureFlagLocalOverwriteStore();

  const isSendCalls = isWalletSendCallsRequest(request);
  const sendParams = useMemo(() => getSendCallsParams(request), [request]);

  const chainId = chainIdToUse(
    connectedToHardhat,
    connectedToHardhatOp,
    sendParams
      ? Number(sendParams.chainId)
      : activeSession?.chainId ?? ChainId.mainnet,
  );

  const {
    data: preparedEnvelope,
    isPending: envelopePending,
    isError: envelopeFailed,
  } = usePrepareSendCallsEnvelope(
    request.id,
    sendParams,
    activeSession?.address,
  );

  const transaction = getTransactionRequestFromRequest(request);
  const delegationCode = getDelegationCode(preparedEnvelope);
  const transactionRequest = useMemo(
    () =>
      preparedEnvelope
        ? envelopeToTransactionRequest(preparedEnvelope, chainId)
        : transaction,
    [transaction, preparedEnvelope, chainId],
  );

  const preview = useTransactionPreview({
    id: request.id,
    address: selectedWallet,
    chainId,
    transaction: transactionRequest,
    delegationCode,
  });

  const isSigningWithDevice = useMemo(() => {
    const signingWithDevice =
      allWallets.find((w) => isLowerCaseMatch(w.address, selectedWallet))
        ?.type === 'HardwareWalletKeychain';
    return signingWithDevice;
  }, [allWallets, selectedWallet]);

  const onAcceptRequest = useCallback(async () => {
    if (!config.tx_requests_enabled) return;
    if (!selectedWallet || !activeSession) return;

    if (isSendCalls) {
      if (isSigningWithDevice) {
        triggerAlert({
          text: i18n.t('approve_request.batch_hardware_unsupported'),
        });
        return;
      }
      const sp = sendParams;
      if (!sp?.calls?.length || !preparedEnvelope) return;
      const senderUrl = request?.meta?.sender?.url;
      const app =
        dappMetadata?.appHost ??
        (typeof senderUrl === 'string' ? getDappHost(senderUrl) : '') ??
        '';
      if (!app) {
        logger.error(new RainbowError('send: batch approval missing app host'));
        return;
      }
      setLoading(true);
      try {
        const { vendor } = await wallet.getWallet(selectedWallet);
        await popupClient.wallet.executeSendCallsBatch({
          sendParams: {
            version: sp.version,
            chainId: sp.chainId,
            from: sp.from,
            calls: sp.calls,
            id: sp.id,
            atomicRequired: sp.atomicRequired,
          },
          sender: selectedWallet,
          app,
        });
        approveRequest({ id: sp.id });

        analytics.track(
          event.dappPromptSendTransactionApproved,
          {
            chainId,
            dappURL: dappMetadata?.url || '',
            dappDomain: dappMetadata?.appHost || '',
            dappName: dappMetadata?.appName,
            hardwareWallet: false,
            hardwareWalletVendor: vendor,
          },
          await getWalletContext(activeSession?.address),
        );
      } catch (e) {
        if (e instanceof Error) showLedgerDisconnectedAlertIfNeeded(e);
        logger.error(new RainbowError('send: batch approval error'), {
          message: (e as Error)?.message,
        });
        const extractedError =
          e instanceof Error ? e.message.split('[')[0] : String(e);
        triggerAlert({
          text: i18n.t('errors.sending_transaction'),
          description: extractedError,
        });
      } finally {
        setLoading(false);
      }
      return;
    }

    setLoading(true);
    try {
      const txRequest = getTransactionRequestFromRequest(request);
      if (!txRequest) return;
      const { type, vendor } = await wallet.getWallet(selectedWallet);

      if (type === 'HardwareWalletKeychain') {
        setWaitingForDevice(true);
      }
      const activeChainId = chainIdToUse(
        connectedToHardhat,
        connectedToHardhatOp,
        activeSession.chainId,
      );
      const txData = {
        from: selectedWallet,
        to: txRequest?.to ? (getAddress(txRequest?.to) as Address) : undefined,
        value: txRequest.value || '0x0',
        data: txRequest.data ?? '0x',
        chainId: activeChainId,
      };
      const result = await wallet.sendTransaction(txData);
      if (result) {
        const hasNativeValue = result.value?.gt(0);
        const transaction = {
          ...(hasNativeValue && asset
            ? {
                type: 'send' as const,
                changes: [
                  {
                    direction: 'out' as const,
                    asset,
                    value: result.value.toString(),
                  },
                ],
              }
            : {
                type: 'contract_interaction' as const,
                changes: [],
              }),
          asset: asset || undefined,
          value: result.value.toString(),
          data: result.data,
          from: txData.from,
          to: txData.to,
          hash: result.hash as TxHash,
          chainId: txData.chainId,
          nonce: result.nonce,
          status: 'pending',
          ...selectedGas.transactionGasParams,
        } satisfies NewTransaction;

        addNewTransaction({
          address: txData.from,
          chainId: txData.chainId,
          transaction,
        });
        approveRequest(result.hash);
        setWaitingForDevice(false);

        analytics.track(
          event.dappPromptSendTransactionApproved,
          {
            chainId: txData.chainId,
            dappURL: dappMetadata?.url || '',
            dappDomain: dappMetadata?.appHost || '',
            dappName: dappMetadata?.appName,
            hardwareWallet: !!vendor,
            hardwareWalletVendor: vendor,
          },
          await getWalletContext(activeSession?.address),
        );
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (e: any) {
      showLedgerDisconnectedAlertIfNeeded(e);
      logger.error(
        new RainbowError('send: error executing send dapp approval'),
        {
          message: (e as Error)?.message,
        },
      );
      const extractedError = (e as Error).message.split('[')[0];
      triggerAlert({
        text: i18n.t('errors.sending_transaction'),
        description: extractedError,
      });
    } finally {
      setWaitingForDevice(false);
      setLoading(false);
    }
  }, [
    request,
    selectedWallet,
    activeSession,
    sendParams,
    preparedEnvelope,
    isSendCalls,
    isSigningWithDevice,
    connectedToHardhat,
    connectedToHardhatOp,
    asset,
    selectedGas.transactionGasParams,
    approveRequest,
    dappMetadata?.url,
    dappMetadata?.appHost,
    dappMetadata?.appName,
    chainId,
  ]);

  const onRejectRequest = useCallback(async () => {
    rejectRequest();
    if (activeSession) {
      const { vendor } = await wallet.getWallet(activeSession.address);
      analytics.track(
        event.dappPromptSendTransactionRejected,
        {
          chainId: activeSession?.chainId,
          dappURL: dappMetadata?.url || '',
          dappDomain: dappMetadata?.appHost || '',
          dappName: dappMetadata?.appName,
          hardwareWallet: !!vendor,
          hardwareWalletVendor: vendor,
        },
        await getWalletContext(activeSession?.address),
      );
    }
  }, [
    rejectRequest,
    activeSession,
    dappMetadata?.url,
    dappMetadata?.appHost,
    dappMetadata?.appName,
  ]);

  const isWatchingWallet = useMemo(() => {
    const watchedAddresses = watchedWallets?.map(({ address }) => address);
    return selectedWallet && watchedAddresses?.includes(selectedWallet);
  }, [selectedWallet, watchedWallets]);

  useEffect(() => {
    if (!featureFlags.full_watching_wallets && isWatchingWallet) {
      triggerAlert({
        text: i18n.t('alert.wallet_watching_mode'),
        callback: rejectRequest,
      });
    }
  }, [featureFlags.full_watching_wallets, isWatchingWallet, rejectRequest]);

  useEffect(() => {
    if (activeSession) {
      const activeChainId = chainIdToUse(
        connectedToHardhat,
        connectedToHardhatOp,
        activeSession?.chainId,
      );
      selectAssetAddressAndChain(
        chainsNativeAsset[activeChainId]?.address as AddressOrEth,
        activeChainId,
      );
    }
  }, [
    activeSession,
    connectedToHardhat,
    selectAssetAddressAndChain,
    connectedToHardhatOp,
    chainsNativeAsset,
  ]);

  return (
    <Box
      display="flex"
      flexDirection="column"
      style={{ height: POPUP_DIMENSIONS.height, overflow: 'hidden' }}
    >
      <SendTransactionInfo
        activeSession={activeSession}
        dappMetadata={dappMetadata}
        transaction={transaction}
        calls={sendParams?.calls}
        chainId={chainId}
        preview={envelopeFailed ? 'unavailable' : preview}
        onRejectRequest={rejectRequest}
      />
      <Stack space="20px" padding="20px">
        <Bleed vertical="4px">
          <AccountSigningWith session={activeSession} />
        </Bleed>
        <Separator color="separatorTertiary" />
        {transactionRequest ? (
          <TransactionFee
            analyticsEvents={{
              customGasClicked: event.dappPromptSendTransactionCustomGasClicked,
              transactionSpeedSwitched:
                event.dappPromptSendTransactionSpeedSwitched,
              transactionSpeedClicked:
                event.dappPromptSendTransactionSpeedClicked,
            }}
            chainId={chainId}
            address={activeSession?.address}
            transactionRequest={transactionRequest}
            delegationCode={delegationCode}
            plainTriggerBorder
            feeInfoButton={
              isSendCalls
                ? {
                    onClick: () => {
                      triggerAlert({
                        text: i18n.t('approve_request.batch_fee_note'),
                      });
                    },
                  }
                : undefined
            }
          />
        ) : null}
        <SendTransactionActions
          session={activeSession}
          waitingForDevice={waitingForDevice}
          onAcceptRequest={onAcceptRequest}
          onRejectRequest={onRejectRequest}
          loading={loading || (isSendCalls && envelopePending)}
          disabled={envelopeFailed}
          dappStatus={dappMetadata?.status}
          reverted={preview === 'reverted'}
          signingWithDevice={isSigningWithDevice}
        />
      </Stack>
    </Box>
  );
}
