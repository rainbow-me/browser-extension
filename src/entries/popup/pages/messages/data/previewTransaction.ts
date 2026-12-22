import type { SupportedCurrencyKey } from '~/core/references/supportedCurrencies';
import { simulateTransaction } from '~/core/simulation/simulation';
import type { WalletCall } from '~/core/simulation/types';
import type { ChainId } from '~/core/types/chains';
import type { TransactionEnvelope } from '~/core/types/transactions';

import { getSimulationTransaction } from './requestPayload';
import {
  type PrepareIcon,
  type PreviewNativeAsset,
  SimulationAssets,
  type SimulationRow,
} from './simulationAssets';

/** The dapp's unsigned transaction and the account and network selected for signing. */
export type TransactionPreviewRequest = {
  address: string;
  calls?: readonly WalletCall[];
  chainId: ChainId;
  envelope: TransactionEnvelope;
  nativeAsset: PreviewNativeAsset;
  rpcUrl: string;
};

/** An empty row list means no wallet effects were found; only execution failure yields `reverted`. */
export type TransactionPreview = { rows: SimulationRow[] } | 'reverted';

const MAX_REVEAL_WAIT_MS = 300;

/**
 * If metadata is still loading 300 ms after simulation completes, onRevealDeadline receives
 * the rows early. They continue to update until enrichment finishes or the request is cancelled.
 */
export async function previewTransaction(
  request: TransactionPreviewRequest,
  currency: SupportedCurrencyKey,
  prepareIcon: PrepareIcon,
  onRevealDeadline: (preview: TransactionPreview) => void,
  signal?: AbortSignal,
): Promise<TransactionPreview> {
  const { chainId, nativeAsset, rpcUrl } = request;
  const transaction = getSimulationTransaction(
    request.envelope.transaction,
    request.address,
    chainId,
  );
  const enrichment = new AbortController();
  const assets = new SimulationAssets({
    account: transaction.from,
    chainId,
    native: nativeAsset,
    currency,
    prepareIcon,
    signal: enrichment.signal,
  });
  const cancel = (): void => enrichment.abort();
  signal?.addEventListener('abort', cancel);

  let revealTimer: ReturnType<typeof setTimeout> | undefined;
  let ready: Promise<void> | undefined;

  try {
    const result = await simulateTransaction({
      transaction,
      calls: request.calls,
      senderCode: request.envelope.delegationCode,
      nativeAsset,
      rpcUrl,
      signal,
      onAssetsDiscovered(discovered) {
        ready = assets.prepare(discovered);
      },
    });

    if (result.status === 'reverted') return 'reverted';

    const preview = { rows: assets.rowsFor(result.effects) };
    if (ready && preview.rows.length) {
      revealTimer = setTimeout(() => {
        if (!enrichment.signal.aborted) onRevealDeadline(preview);
      }, MAX_REVEAL_WAIT_MS);
      await ready;
    }

    return preview;
  } finally {
    clearTimeout(revealTimer);
    signal?.removeEventListener('abort', cancel);
    enrichment.abort();
  }
}
