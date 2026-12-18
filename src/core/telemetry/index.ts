import { useEffect } from 'react';

import { analytics } from '~/analytics';
import { getWalletContext } from '~/analytics/util';
import { popupClient } from '~/entries/popup/handlers/background';
import { useAuth } from '~/entries/popup/hooks/useAuth';
import { RainbowError, logger } from '~/logger';

import { setSentryUser } from '../sentry';
import { useCurrentAddressStore } from '../state';

export const TelemetryIdentifier = () => {
  const { status: authStatus } = useAuth();
  const { currentAddress } = useCurrentAddressStore();

  // update telemetry wallet each time selected wallet changes
  useEffect(() => {
    if (authStatus === null) return;
    let cancelled = false;
    // update wallet context and trigger identify
    const identify = async () => {
      try {
        const deviceId = await popupClient.telemetry.getDeviceId();
        const { walletType, walletAddressHash } =
          await getWalletContext(currentAddress);
        if (cancelled) return;
        setSentryUser({ deviceId, walletAddressHash, walletType });
        // allows calling telemetry before currentAddress is available (i.e. onboarding)
        if (walletType || walletAddressHash)
          analytics.setWalletContext({ walletAddressHash, walletType });
        analytics.setDeviceId(deviceId);
        analytics.identify();
      } catch (error) {
        logger.error(
          new RainbowError('Telemetry identification failed', {
            cause: error,
          }),
        );
      }
    };

    void identify();
    return () => {
      cancelled = true;
    };
  }, [currentAddress, authStatus]);

  return null;
};
