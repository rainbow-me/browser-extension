import {
  getDelegations,
  supportsDelegation,
  willDelegate,
} from '@rainbow-me/delegation';
import {
  AddEthereumChainProposedChain,
  type BatchRecord as ProviderBatchRecord,
  createProviderError,
  handleProviderRequest as rnbwHandleProviderRequest,
} from '@rainbow-me/provider';
import { Chain, UserRejectedRequestError } from 'viem';

import { event } from '~/analytics/event';
import { queueEventTracking } from '~/analytics/queueEvent';
import { hasVault, isInitialized, isPasswordSet } from '~/core/keychain';
import { Messenger } from '~/core/messengers';
import { CallbackOptions } from '~/core/messengers/internal/createMessenger';
import {
  getDelegationAvailable,
  getEip5792Enabled,
} from '~/core/resources/delegations/featureStatus';
import {
  useAppSessionsStore,
  useBatchStore,
  useNotificationWindowStore,
} from '~/core/state';
import {
  validateAndNormalizeBatchRecord,
  validateBatchKeyParams,
} from '~/core/state/batches/validation';
import { useNetworkStore } from '~/core/state/networks/networks';
import { usePendingRequestStore } from '~/core/state/requests';
import { SessionStorage } from '~/core/storage';
import { providerRequestTransport } from '~/core/transports';
import { ProviderRequestPayload } from '~/core/transports/providerRequestTransport';
import { isCustomChain } from '~/core/utils/chains';
import {
  getDappHost,
  isValidUrl,
  matchesTransactionSender,
} from '~/core/utils/connectedApps';
import { POPUP_DIMENSIONS } from '~/core/utils/dimensions';
import { WELCOME_URL, goToNewTab } from '~/core/utils/tabs';
import { getProvider } from '~/core/viem/clientToProvider';
import { IN_DAPP_NOTIFICATION_STATUS } from '~/entries/iframe/notification';

const MAX_REQUEST_PER_SECOND = 10;
const MAX_REQUEST_PER_MINUTE = 90;
let minuteTimer: NodeJS.Timeout | null = null;
let secondTimer: NodeJS.Timeout | null = null;

const getPopupTitleBarHeight = (platform: string) => {
  if (platform.includes('Mac')) return 28;
  if (platform.includes('Win')) return 30;
  if (platform.includes('Linux')) return 32;
  return 28;
};

const createNewWindow = async (tabId: string) => {
  const { setNotificationWindow } = useNotificationWindowStore.getState();
  const currentWindow = await chrome.windows.getCurrent();
  const window = await chrome.windows.create({
    url: chrome.runtime.getURL('popup.html') + '?tabId=' + tabId,
    type: 'popup',
    height:
      POPUP_DIMENSIONS.height + getPopupTitleBarHeight(navigator.userAgent),
    width: POPUP_DIMENSIONS.width,
    left:
      (currentWindow.left || 0) +
      (currentWindow.width || POPUP_DIMENSIONS.width) -
      POPUP_DIMENSIONS.width,
    top: currentWindow.top || 0,
  });
  setNotificationWindow(tabId, window);
};

const focusOnWindow = (windowId: number) => {
  chrome.windows.update(windowId, {
    focused: true,
  });
};

const openWindowForTabId = async (tabId: string) => {
  const { notificationWindows } = useNotificationWindowStore.getState();
  const notificationWindow = notificationWindows[tabId];
  if (notificationWindow) {
    chrome.windows.get(
      notificationWindow.id as number,
      async (existingWindow) => {
        if (chrome.runtime.lastError) {
          createNewWindow(tabId);
        } else {
          if (existingWindow) {
            focusOnWindow(existingWindow.id as number);
          } else {
            createNewWindow(tabId);
          }
        }
      },
    );
  } else {
    createNewWindow(tabId);
  }
};

const ACTIVITY_DETAILS_PATH = (chainId: number, txHash: string) =>
  `/home/activity-details/${chainId}/${txHash}`;

const openWindowForActivityDetails = async (
  chainId: number,
  txHash: string,
  tabId: string,
) => {
  const { setNotificationWindow } = useNotificationWindowStore.getState();
  const currentWindow = await chrome.windows.getCurrent();
  const url =
    chrome.runtime.getURL('popup.html') +
    (tabId ? `?tabId=${tabId}` : '') +
    `#${ACTIVITY_DETAILS_PATH(chainId, txHash)}`;
  const window = await chrome.windows.create({
    url,
    type: 'popup',
    height:
      POPUP_DIMENSIONS.height + getPopupTitleBarHeight(navigator.userAgent),
    width: POPUP_DIMENSIONS.width,
    left:
      (currentWindow.left || 0) +
      (currentWindow.width || POPUP_DIMENSIONS.width) -
      POPUP_DIMENSIONS.width,
    top: currentWindow.top || 0,
  });
  if (tabId) {
    setNotificationWindow(tabId, window);
  }
};

/**
 * Uses extensionMessenger to send messages to popup for the user to approve or reject
 * @param {PendingRequest} request
 */
const messengerProviderRequest = async (request: ProviderRequestPayload) => {
  const transaction =
    request.method === 'eth_sendTransaction' ? request.params?.[0] : undefined;

  if (transaction && typeof transaction === 'object' && 'from' in transaction) {
    await useAppSessionsStore.persist.hydrationPromise();

    const host = getDappHost(request.meta?.sender.url);
    const session = useAppSessionsStore.getState().getActiveSession({ host });

    if (!matchesTransactionSender(transaction.from, session?.address)) {
      throw createProviderError(
        'INVALID_PARAMS',
        'Transaction sender does not match the connected account',
      );
    }
  }

  const { addPendingRequest, waitForPendingRequest } =
    usePendingRequestStore.getState();
  // Add pending request to global background state.
  addPendingRequest(request);

  let ready = isInitialized();
  while (!ready) {
    // eslint-disable-next-line no-promise-executor-return, no-await-in-loop
    await new Promise((resolve) => setTimeout(resolve, 100));
    ready = isInitialized();
  }
  const _hasVault = ready && (await hasVault());
  const passwordSet = _hasVault && (await isPasswordSet());

  if (_hasVault && passwordSet) {
    openWindowForTabId(Number(request.meta?.sender.tab?.id).toString());
  } else {
    goToNewTab({
      url: WELCOME_URL,
    });
  }
  // Wait for response from the popup.
  const { status, payload } = await waitForPendingRequest(request.id);
  if (status === 'REJECTED') {
    throw new UserRejectedRequestError(Error('User rejected the request.'));
  }
  return payload as object;
};

const resetRateLimit = async (host: string, second: boolean) => {
  const rateLimits = await SessionStorage.get('rateLimits');
  if (second) {
    if (rateLimits[host]) {
      rateLimits[host].perSecond = 0;
    }
    secondTimer = null;
  } else {
    if (rateLimits[host]) {
      rateLimits[host].perMinute = 0;
    }
    minuteTimer = null;
  }
  return SessionStorage.set('rateLimits', rateLimits);
};

const checkRateLimit = async ({
  url,
  host,
  name,
}: {
  url: string;
  host: string;
  name: string;
}) => {
  try {
    // Read from session
    let rateLimits = await SessionStorage.get('rateLimits');

    // Initialize if needed
    if (rateLimits === undefined) {
      rateLimits = {
        [host]: {
          perSecond: 0,
          perMinute: 0,
        },
      };
    }

    if (rateLimits[host] === undefined) {
      rateLimits[host] = {
        perSecond: 1,
        perMinute: 1,
      };
    } else {
      rateLimits[host] = {
        perSecond: rateLimits[host].perSecond + 1,
        perMinute: rateLimits[host].perMinute + 1,
      };
    }

    // Clear after 1 sec
    if (!secondTimer) {
      secondTimer = setTimeout(async () => {
        resetRateLimit(host, true);
      }, 1000);
    }

    if (!minuteTimer) {
      minuteTimer = // Clear after 1 min
        setTimeout(async () => {
          resetRateLimit(host, false);
        }, 60000);
    }

    // Write to session
    SessionStorage.set('rateLimits', rateLimits);

    // Check rate limits
    if (rateLimits[host].perSecond > MAX_REQUEST_PER_SECOND) {
      queueEventTracking(event.dappProviderRateLimit, {
        dappURL: url,
        dappDomain: host,
        dappName: name,
        typeOfLimitHit: 'perSecond',
        requests: rateLimits[host].perSecond,
      });
      return true;
    }

    if (rateLimits[host].perMinute > MAX_REQUEST_PER_MINUTE) {
      queueEventTracking(event.dappProviderRateLimit, {
        dappURL: url,
        dappDomain: host,
        dappName: name,
        typeOfLimitHit: 'perMinute',
        requests: rateLimits[host].perMinute,
      });
      return true;
    }
    return false;
  } catch (error) {
    return false;
  }
};

const skipRateLimitCheck = (method: string) =>
  [
    'eth_chainId',
    'eth_accounts',
    'eth_sendTransaction',
    'eth_signTransaction',
    'personal_sign',
    'eth_signTypedData',
    'eth_signTypedData_v3',
    'eth_signTypedData_v4',
    'wallet_watchAsset',
    'wallet_addEthereumChain',
    'wallet_switchEthereumChain',
    'eth_requestAccounts',
    'personal_ecRecover',
  ].includes(method) || method.startsWith('wallet_');

/**
 * Handles RPC requests from the provider.
 */
export const handleProviderRequest = ({
  inpageMessenger,
}: {
  inpageMessenger: Messenger;
}) =>
  rnbwHandleProviderRequest({
    providerRequestTransport: providerRequestTransport,
    getSupportedChainIds: () => {
      const { getAllChains, getBackendSupportedChain } =
        useNetworkStore.getState();
      const allChains = getAllChains(true);
      return Object.keys(allChains)
        .map(Number)
        .filter(
          (chainId) =>
            !!getBackendSupportedChain(chainId) || isCustomChain(chainId),
        );
    },
    getActiveSession: ({ host }: { host: string }) =>
      useAppSessionsStore.getState().getActiveSession({ host }),
    removeAppSession: ({ host }: { host: string }) => {
      inpageMessenger.send(`disconnect:${host}`, null);
      useAppSessionsStore.getState().removeAppSession({ host });
    },
    getChainNativeCurrency: (chainId: number) =>
      useNetworkStore.getState().getChain(chainId)?.nativeCurrency,
    getFeatureFlags: () => ({
      // TODO: Populate with the remote config feature flag
      custom_rpc: true,
    }),
    getProvider: getProvider,
    messengerProviderRequest: (request: ProviderRequestPayload) =>
      messengerProviderRequest(request),
    onAddEthereumChain: ({
      proposedChain,
      callbackOptions,
    }: {
      proposedChain: AddEthereumChainProposedChain;
      callbackOptions?: CallbackOptions;
    }): { chainAlreadyAdded: boolean } => {
      const url = callbackOptions?.sender.url || '';
      const host = (isValidUrl(url) && getDappHost(url)) || '';
      const { getAllChains, addCustomChain } = useNetworkStore.getState();

      const allChains = getAllChains(true);
      const alreadyAddedChain = allChains[+proposedChain.chainId];
      if (alreadyAddedChain) {
        const {
          chainId,
          rpcUrls: [rpcUrl],
          nativeCurrency: { name, symbol, decimals },
          blockExplorerUrls: [blockExplorerUrl],
        } = proposedChain;
        const chainObject: Chain = {
          id: Number(chainId),
          nativeCurrency: { name, symbol, decimals },
          name: proposedChain.chainName,
          rpcUrls: {
            default: { http: [rpcUrl] },
            public: { http: [rpcUrl] },
          },
          blockExplorers: {
            default: { name: '', url: blockExplorerUrl },
          },
        };
        const rainbowChain = allChains[chainObject.id];
        const alreadyAddedRpcUrl = rainbowChain.rpcs[rpcUrl];
        const isActiveRpc = rainbowChain.activeRpcUrl === rpcUrl;

        if (!alreadyAddedRpcUrl) {
          addCustomChain(chainObject.id, chainObject, rpcUrl, false);
        }

        let rpcStatus;
        if (alreadyAddedRpcUrl) {
          if (isActiveRpc) {
            rpcStatus = IN_DAPP_NOTIFICATION_STATUS.already_active;
          } else {
            rpcStatus = IN_DAPP_NOTIFICATION_STATUS.already_added;
          }
        } else {
          rpcStatus = IN_DAPP_NOTIFICATION_STATUS.rpc_added;
        }

        const extensionUrl = chrome.runtime.getURL('');
        inpageMessenger?.send('rainbow_ethereumChainEvent', {
          chainId: Number(proposedChain.chainId),
          status: rpcStatus,
          extensionUrl,
          host,
        });
      }
      return { chainAlreadyAdded: !!alreadyAddedChain };
    },
    checkRateLimit: async ({
      id,
      meta,
      method,
    }: {
      id: number;
      meta: CallbackOptions;
      method: string;
    }) => {
      const url = meta?.sender.url || '';
      const host = (isValidUrl(url) && getDappHost(url)) || '';
      const name = meta?.sender.tab?.title || host;
      if (!skipRateLimitCheck(method)) {
        const rateLimited = await checkRateLimit({ url, host, name });
        if (rateLimited) {
          return { id, error: <Error>new Error('Rate Limit Exceeded') };
        }
      }
    },
    onSwitchEthereumChainNotSupported: ({
      proposedChain,
      callbackOptions,
    }: {
      proposedChain: AddEthereumChainProposedChain;
      callbackOptions?: CallbackOptions;
    }) => {
      const url = callbackOptions?.sender.url || '';
      const host = (isValidUrl(url || '') && getDappHost(url)) || '';
      const extensionUrl = chrome.runtime.getURL('');
      const proposedChainId = Number(proposedChain.chainId);
      const chain = useNetworkStore
        .getState()
        .getActiveRpcForChain(proposedChainId);
      const supportedChain =
        isCustomChain(proposedChainId) ||
        !!useNetworkStore.getState().getBackendSupportedChain(proposedChainId);

      inpageMessenger?.send('rainbow_ethereumChainEvent', {
        chainId: proposedChainId,
        chainName: chain?.name || 'NO NAME',
        status: !supportedChain
          ? IN_DAPP_NOTIFICATION_STATUS.unsupported_network
          : IN_DAPP_NOTIFICATION_STATUS.no_active_session,
        extensionUrl,
        host,
      });
      console.warn('Chain Id not supported', {
        proposedChainId,
        host,
      });
    },
    getCapabilities: async ({ address, chainIds }) => {
      if (!getEip5792Enabled()) {
        throw createProviderError(
          'METHOD_NOT_SUPPORTED',
          'EIP-5792 methods are not enabled',
        );
      }
      const delegationAvailability = getDelegationAvailable(address);
      if (!delegationAvailability.available) {
        // Non-compliant: spec expects a capabilities object (e.g. atomic: unsupported) rather than an error.
        // We throw here because some dapps (e.g. revoke.cash) interpret any non-error response from
        // wallet_getCapabilities as full EIP-5792 support and immediately call wallet_sendCalls.
        // Since Rainbow only executes batches atomically via delegation, returning unsupported capabilities
        // would mislead those dapps into attempting a flow that will always fail.
        throw createProviderError(
          'METHOD_NOT_SUPPORTED',
          `Delegation not available: ${delegationAvailability.reason}`,
        );
      }

      // Pre-warm delegation cache: getDelegations fetches WalletStatus (all chains
      // in one request). Both getDelegationStatus and getChainDelegationStatus
      // share the same cache keyed by { address }, so subsequent
      // supportsDelegation/willDelegate calls hit cache. Without this, each chain
      // would trigger a separate NetworkStatus request.
      await getDelegations({ address });

      const results = await Promise.all(
        chainIds.map(async (chainId) => {
          try {
            const { supported } = await supportsDelegation({
              address,
              chainId,
            });
            if (!supported) {
              throw new Error('Delegation not supported');
            }
            const { willDelegate: needsAuth } = await willDelegate({
              address,
              chainId,
            });
            return [
              chainId,
              {
                atomic: {
                  status: needsAuth ? 'ready' : 'supported',
                },
              },
            ] as const;
          } catch {
            return [chainId, { atomic: { status: 'unsupported' } }] as const;
          }
        }),
      );
      return Object.fromEntries(results);
    },
    getBatchByKey: (params) => {
      if (!getEip5792Enabled()) {
        throw createProviderError(
          'METHOD_NOT_SUPPORTED',
          'EIP-5792 methods are not enabled',
        );
      }
      if (!validateBatchKeyParams(params)) return undefined;
      const batch = useBatchStore.getState().getBatchByKey(params);
      if (!batch) return undefined;
      const { nonces: _, ...rest } = batch;
      return rest as ProviderBatchRecord;
    },
    setBatch: (record) => {
      if (!getEip5792Enabled()) {
        throw createProviderError(
          'METHOD_NOT_SUPPORTED',
          'EIP-5792 methods are not enabled',
        );
      }
      const validated = validateAndNormalizeBatchRecord(record);
      if (!validated) return;
      if (!validated.app.trim()) {
        throw createProviderError(
          'INVALID_PARAMS',
          'wallet_sendCalls requires a known app host',
        );
      }
      // Validate session before any address-dependent checks to avoid leaking
      // wallet-address info (e.g. keychain type) to unauthorized callers.
      const session = useAppSessionsStore
        .getState()
        .getActiveSession({ host: validated.app });
      if (!session) {
        throw createProviderError(
          'INVALID_PARAMS',
          'No active session for this app',
        );
      }
      if (session.chainId !== validated.chainId) {
        throw createProviderError(
          'INVALID_PARAMS',
          'Active chain must match wallet_sendCalls batch chain',
        );
      }
      if (session.address.toLowerCase() !== validated.sender.toLowerCase()) {
        throw createProviderError(
          'INVALID_PARAMS',
          'Active session address must match wallet_sendCalls batch sender',
        );
      }
      const delegationAvailability = getDelegationAvailable(validated.sender);
      if (!delegationAvailability.available) {
        // Non-compliant: spec allows wallet_sendCalls with atomicRequired: false to proceed even when
        // atomic capability is unsupported (wallet MAY execute sequentially). We block it regardless
        // because Rainbow only executes batches atomically via delegation — there is no sequential
        // fallback path, so allowing the call through would open the UI and then fail on execution.
        throw createProviderError(
          'METHOD_NOT_SUPPORTED',
          `Delegation not available: ${delegationAvailability.reason}`,
        );
      }
      useBatchStore.getState().setBatch(validated);
    },
    showCallsStatus: async ({ chainId, tabId, batchId: id, ...params }) => {
      if (!getEip5792Enabled()) {
        throw createProviderError(
          'METHOD_NOT_SUPPORTED',
          'EIP-5792 methods are not enabled',
        );
      }
      const batch = useBatchStore.getState().getBatchByKey({ id, ...params });
      const txHash = batch?.receipts?.[0]?.transactionHash;
      if (txHash) {
        await openWindowForActivityDetails(chainId, txHash, tabId);
      }
    },
    onSwitchEthereumChainSupported: ({
      proposedChain,
      callbackOptions,
    }: {
      proposedChain: AddEthereumChainProposedChain;
      callbackOptions?: CallbackOptions;
    }) => {
      const url = callbackOptions?.sender.url || '';
      const host = (isValidUrl(url || '') && getDappHost(url)) || '';
      const dappName = callbackOptions?.sender.tab?.title || host;
      const extensionUrl = chrome.runtime.getURL('');
      const proposedChainId = Number(proposedChain.chainId);
      const { updateActiveSessionChainId } = useAppSessionsStore.getState();
      updateActiveSessionChainId({
        chainId: proposedChainId,
        host,
      });
      const chain = useNetworkStore
        .getState()
        .getActiveRpcForChain(proposedChainId);
      inpageMessenger?.send('rainbow_ethereumChainEvent', {
        chainId: proposedChainId,
        chainName: chain?.name,
        status: IN_DAPP_NOTIFICATION_STATUS.success,
        extensionUrl,
        host,
      });
      queueEventTracking(event.dappProviderNetworkSwitched, {
        dappURL: host,
        dappDomain: host,
        dappName: dappName,
        chainId: proposedChainId,
      });
      inpageMessenger.send(`chainChanged:${host}`, proposedChainId);
    },
  });
