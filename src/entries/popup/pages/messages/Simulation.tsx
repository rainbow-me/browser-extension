import { useEffect, useState } from 'react';

import { i18n } from '~/core/languages';
import { useCurrentCurrencyStore } from '~/core/state';
import { Box, Stack, Symbol, Text, TextOverflow } from '~/design-system';
import { triggerAlert } from '~/design-system/components/Alert/Alert';
import { Spinner } from '~/entries/popup/components/Spinner/Spinner';
import { Tag } from '~/entries/popup/components/Tag';

import * as styles from './Simulation.css';
import type { SimulationRow } from './data/simulationAssets';
import {
  type RowContent,
  getApprovalRow,
  getSimulationRowContent,
} from './ui/getSimulationRowContent';
import type { PreviewResult } from './ui/signingPreviewQueries';
import { ICON_SIZE, iconSource } from './ui/simulationIcon';
import { useSignedApproval } from './ui/useSignedApproval';
import type { SigningTarget } from './ui/useSigningTarget';

const MIN_SIMULATING_MS = 300;

const events = {
  send: {
    symbol: 'arrow.up.circle.fill',
    color: 'red',
    text: 'red',
    prefix: '− ',
  },
  receive: {
    symbol: 'arrow.down.circle.fill',
    color: 'green',
    text: 'green',
    prefix: '+ ',
  },
  approve: {
    symbol: 'lock.open.fill',
    color: 'green',
    text: 'label',
    prefix: '',
  },
  revoke: { symbol: 'lock.fill', color: 'blue', text: 'label', prefix: '' },
} as const;

/**
 * Shows the transaction outcome even if individual assets lack metadata.
 */
export function SimulationOverview({
  preview,
  target,
}: {
  preview: PreviewResult;
  target?: SigningTarget;
}) {
  const pending = useShowSpinner(!preview);

  if (preview === 'unavailable') return <Notice title="unavailable" />;
  if (preview === 'reverted') {
    return (
      <Stack space="12px">
        <Notice title="likely_to_fail" />
        <Text size="12pt" weight="semibold" color="labelSecondary">
          {i18n.t('simulation.failed_to_simulate')}
        </Text>
      </Stack>
    );
  }

  if (pending || !preview) return <Notice title="loading" />;
  if (!preview.rows.length) return <Notice title="no_changes" />;

  return (
    <Stack space="16px">
      <Notice title="title" />
      {preview.rows.map((row, index) => {
        const { asset } = row.effect;
        const name =
          asset.kind === 'collection' &&
          asset.address.toLowerCase() === target?.address.toLowerCase()
            ? target.name
            : undefined;
        return <TransactionRow key={index} row={row} contractName={name} />;
      })}
    </Stack>
  );
}

/**
 * Only a recognized, verified signed permission has an approval summary.
 */
export function MessagePreview({
  id,
  chainId,
  message,
}: {
  id: number;
  chainId?: number;
  message: string;
}) {
  const { approval, pending } = useSignedApproval(id, chainId, message);
  const loading = useShowSpinner(pending);

  if (loading) return <Notice title="loading" />;
  if (!approval) return <Notice title="unavailable" />;

  return (
    <Stack space="16px">
      <Notice title="event_row.approval_details" />
      <EffectRow
        content={getApprovalRow(approval.effect)}
        icon={approval.icon}
      />
    </Stack>
  );
}

function useShowSpinner(pending: boolean): boolean {
  const [revealAt, setRevealAt] = useState(() =>
    pending ? performance.now() + MIN_SIMULATING_MS : 0,
  );

  const waiting = !pending && performance.now() < revealAt;

  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(
      () => setRevealAt(0),
      Math.max(0, revealAt - performance.now()),
    );
    return () => clearTimeout(timer);
  }, [revealAt, waiting]);

  return pending || waiting;
}

type Title =
  | 'title'
  | 'event_row.approval_details'
  | 'loading'
  | 'unavailable'
  | 'likely_to_fail'
  | 'no_changes';

function Notice({ title }: { title: Title }) {
  const color =
    title === 'likely_to_fail'
      ? 'red'
      : title === 'loading'
      ? 'blue'
      : 'labelTertiary';

  return (
    <div className={styles.label}>
      <div className={styles.iconSlot}>
        {title === 'loading' ? (
          <Spinner size={16} color="blue" />
        ) : (
          <Symbol
            symbol={
              title === 'likely_to_fail'
                ? 'exclamationmark.triangle.fill'
                : 'waveform.badge.magnifyingglass'
            }
            size={16}
            weight="semibold"
            color={color}
          />
        )}
      </div>
      <Text size="14pt" weight="bold" color={color}>
        {i18n.t(`simulation.${title}`)}
      </Text>
    </div>
  );
}

function TransactionRow({
  row: { effect, useDetails },
  contractName,
}: {
  row: SimulationRow;
  contractName?: string;
}) {
  const metadata = useDetails();
  const currency = useCurrentCurrencyStore((s) => s.currentCurrency);
  const content = getSimulationRowContent(
    effect,
    currency,
    metadata,
    contractName,
  );
  const nft = effect.asset.kind === 'nft' || effect.asset.kind === 'collection';

  return <EffectRow content={content} icon={metadata.icon} nft={nft} />;
}

type EffectRowProps = {
  content: RowContent;
  icon?: string | null;
  nft?: boolean;
};

function EffectRow(props: EffectRowProps) {
  const { details } = props.content;
  const body = (
    <RowLabel content={props.content} icon={props.icon} nft={props.nft} />
  );

  if (!details) return body;

  return (
    <Box
      as="button"
      width="full"
      onClick={() =>
        triggerAlert({
          text: i18n.t('simulation.event_row.approval_details'),
          description: (
            <span style={{ whiteSpace: 'pre-wrap', userSelect: 'text' }}>
              {details()}
            </span>
          ),
        })
      }
    >
      {body}
    </Box>
  );
}

function RowLabel({ content, icon, nft }: EffectRowProps) {
  if (content.type === 'unavailable') {
    return (
      <TextOverflow color="labelTertiary" size="14pt" weight="semibold">
        {content.label}
      </TextOverflow>
    );
  }

  const event = events[content.type];
  const action =
    content.action ?? i18n.t(`simulation.event_row.types.${content.type}`);

  return (
    <div className={styles.row}>
      <Box className={styles.label} flexGrow="1">
        <div className={styles.iconSlot}>
          <Symbol
            symbol={event.symbol}
            color={event.color}
            size={16}
            weight="bold"
          />
        </div>
        <Box
          display="flex"
          flexGrow="1"
          gap="6px"
          alignItems={content.expiryBadge ? 'center' : 'flex-end'}
        >
          <Text size="14pt" weight="bold" color="label">
            {action}
          </Text>
          {content.fiatValue && (
            <div className={styles.quote} title={content.fiatValue}>
              <TextOverflow size="12pt" weight="bold" color="labelTertiary">
                {content.fiatValue}
              </TextOverflow>
            </div>
          )}
          {content.expiryBadge && <Tag>{content.expiryBadge}</Tag>}
        </Box>
      </Box>
      <div className={styles.asset}>
        <div className={styles.iconSlot}>
          {icon && (
            <img
              className={styles.reveal}
              src={iconSource(icon)}
              alt=""
              width={ICON_SIZE}
              height={ICON_SIZE}
              style={{ borderRadius: nft ? 4 : '50%' }}
            />
          )}
        </div>
        <div
          key={content.label}
          className={styles.reveal}
          style={{ minWidth: 0 }}
        >
          <TextOverflow size="14pt" weight="bold" color={event.text}>
            {event.prefix}
            {content.label}
          </TextOverflow>
        </div>
      </div>
    </div>
  );
}
