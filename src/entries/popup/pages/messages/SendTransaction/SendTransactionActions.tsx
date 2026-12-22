import { DAppStatus } from '~/core/graphql/__generated__/metadata';
import { i18n } from '~/core/languages';
import { ActiveSession } from '~/core/state/appSessions';
import { Inline } from '~/design-system';
import { useApproveAppRequestValidations } from '~/entries/popup/hooks/approveAppRequest/useApproveAppRequestValidations';

import { AcceptRequestButton, RejectRequestButton } from '../BottomActions';

export const SendTransactionActions = ({
  session,
  onAcceptRequest,
  onRejectRequest,
  waitingForDevice,
  disabled,
  loading = false,
  dappStatus,
  reverted,
  signingWithDevice,
}: {
  session: ActiveSession;
  onAcceptRequest: () => void;
  onRejectRequest: () => void;
  waitingForDevice: boolean;
  disabled: boolean;
  loading: boolean;
  dappStatus?: DAppStatus;
  reverted: boolean;
  signingWithDevice: boolean;
}) => {
  const { enoughNativeAssetForGas, buttonLabel } =
    useApproveAppRequestValidations({ session, dappStatus, signingWithDevice });

  return (
    <Inline space="12px" wrap={false}>
      <RejectRequestButton
        onClick={onRejectRequest}
        label={i18n.t('common_actions.cancel')}
        dappStatus={dappStatus}
        waitingForDevice={signingWithDevice && enoughNativeAssetForGas}
      />
      {enoughNativeAssetForGas && (
        <AcceptRequestButton
          onClick={onAcceptRequest}
          label={buttonLabel}
          waitingForDevice={waitingForDevice}
          disabled={disabled}
          loading={loading}
          reverted={reverted}
          dappStatus={dappStatus}
        />
      )}
    </Inline>
  );
};
