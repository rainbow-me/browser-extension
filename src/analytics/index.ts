import { PostHog } from 'posthog-js/dist/module.no-external';

import { EventProperties, event } from '~/analytics/event';
import { UserProperties } from '~/analytics/userProperties';
import { type WalletContext } from '~/analytics/util';
import { useAnalyticsDisabledStore } from '~/core/state/currentSettings/analyticsDisabled';
import { RainbowError, logger } from '~/logger';

import pkg from '../../package.json';

const IS_DEV = process.env.IS_DEV === 'true';
const IS_TESTING = process.env.IS_TESTING === 'true';

/**
 * Metadata about the current application and browser/device.
 */
const context = {
  direct: true /* collect ip address for geoip */,
  app: { version: pkg.version },
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  locale: window?.navigator?.language,
  screen: {
    width: window?.screen.width,
    height: window?.screen.height,
    density: window?.devicePixelRatio,
  },
  userAgent: window?.navigator?.userAgent,
  // eslint-disable-next-line @typescript-eslint/ban-ts-comment
  // @ts-ignore - userAgentData is experimental and supported in Chrome
  userAgentData: window?.navigator?.userAgentData,
};

export class Analytics {
  client?: PostHog;
  deviceId?: string;
  walletAddressHash?: WalletContext['walletAddressHash'];
  walletType?: WalletContext['walletType'];
  event = event;
  disabled = true;

  private preferenceReady = false;
  private pending: (() => void)[] = [];

  constructor() {
    if (IS_DEV || IS_TESTING) return;
    if (!process.env.POSTHOG_API_KEY || !process.env.POSTHOG_HOST) {
      logger.warn('POSTHOG_API_KEY and POSTHOG_HOST are required');
      return;
    }

    void useAnalyticsDisabledStore.persist
      .hydrationPromise()
      .then(() => {
        this.preferenceReady = true;
        useAnalyticsDisabledStore.subscribe(
          (state) => state.analyticsDisabled,
          (disabled) => (disabled ? this.disable() : this.enable()),
          { fireImmediately: true },
        );
      })
      .catch((error) => {
        this.preferenceReady = true;
        this.disable();
        logger.error(
          new RainbowError('Analytics preference failed to load', {
            cause: error,
          }),
        );
      });
  }

  /**
   * Sends an `identify` event to PostHog along with the traits you pass in
   * here. This uses the `deviceId` as the identifier, and attaches the hashed
   * wallet address as a property, if available.
   */
  identify(userProperties?: UserProperties) {
    const metadata =
      this.walletAddressHash || this.walletType
        ? this.getDefaultMetadata()
        : undefined;
    const traits = { ...userProperties };
    this.enqueue(() => {
      if (this.deviceId)
        this.client?.identify(this.deviceId, {
          ...(metadata ?? this.getDefaultMetadata()),
          ...traits,
        });
    });
  }

  /**
   * Sends a `screen` event to PostHog.
   */
  screen(
    name: string,
    params?: Record<string, string>,
    walletContext?: WalletContext,
  ) {
    const metadata =
      this.walletAddressHash || this.walletType
        ? this.getDefaultMetadata()
        : undefined;
    const properties = { ...walletContext, ...params };
    this.enqueue(
      () =>
        this.client?.capture('$screen', {
          ...(metadata ?? this.getDefaultMetadata()),
          ...properties,
          $screen_name: name,
        }),
    );
  }

  /**
   * Send an event to PostHog. Param `event` must exist in
   * `~/analytics/event`, and if properties are associated with it, they must
   * be defined as part of `EventProperties` in the same file
   */
  track<T extends keyof EventProperties>(
    event: T,
    params?: EventProperties[T],
    walletContext?: WalletContext,
  ) {
    // Keep known event-time context; resolve missing startup context on flush.
    const metadata =
      this.walletAddressHash || this.walletType
        ? this.getDefaultMetadata()
        : undefined;
    const properties = { ...walletContext, ...params };
    this.enqueue(
      () =>
        this.client?.capture(event, {
          ...(metadata ?? this.getDefaultMetadata()),
          ...properties,
        }),
    );
  }

  /**
   * Scaffolding for Default Metadata params
   * This is used in the App for `walletAddressHash` and `walletType`
   */
  private getDefaultMetadata() {
    return {
      ...context,
      $app_name: 'Rainbow Browser Extension',
      $app_version: pkg.version,
      walletAddressHash: this.walletAddressHash,
      walletType: this.walletType,
    };
  }

  /**
   * Set `deviceId` for use as the identifier in PostHog. This DOES NOT call
   * `identify()`, you must do that on your own.
   */
  setDeviceId(deviceId: string) {
    this.deviceId = deviceId;
    this.flushPending();
    logger.debug(`Set deviceId on analytics instance`, { deviceId });
  }

  /**
   * Set `walletAddressHash` and `walletType` for use in events.
   * This DOES NOT call `identify()`, you must do that on your own.
   */
  setWalletContext(walletContext: WalletContext) {
    this.walletAddressHash = walletContext.walletAddressHash;
    this.walletType = walletContext.walletType;
    logger.debug(
      `Set walletAddressHash and walletType on analytics instance`,
      walletContext,
    );
  }

  /**
   * Enable PostHog tracking. Defaults to enabled.
   */
  enable() {
    this.disabled = false;
    this.client?.opt_in_capturing({ captureEventName: false });
    this.flushPending();
  }

  /**
   * Disable PostHog tracking. Defaults to enabled.
   */
  disable() {
    this.disabled = true;
    this.pending = [];
    this.client?.opt_out_capturing();
  }

  private enqueue(fn: () => void) {
    if (
      IS_DEV ||
      IS_TESTING ||
      !process.env.POSTHOG_API_KEY ||
      !process.env.POSTHOG_HOST
    )
      return;
    if (this.preferenceReady && this.disabled) return;
    this.pending.push(fn);
    this.flushPending();
  }

  private flushPending() {
    if (!this.preferenceReady || this.disabled || !this.deviceId) return;
    if (!this.client) {
      try {
        this.client = new PostHog();
        this.client.init(process.env.POSTHOG_API_KEY, {
          api_host: process.env.POSTHOG_HOST,
          bootstrap: { distinctID: this.deviceId, isIdentifiedID: true },
          persistence: 'memory',
          ip: true,
          save_referrer: false,
          save_campaign_params: false,
          // Popup URLs can contain wallet addresses and other route parameters.
          property_denylist: [
            '$current_url',
            '$pathname',
            '$session_entry_url',
            '$session_entry_pathname',
            '$session_entry_referrer',
          ],
          opt_out_capturing_persistence_type: 'localStorage',
          autocapture: false,
          capture_pageview: false,
          capture_pageleave: false,
          capture_performance: false,
          capture_exceptions: false,
          disable_session_recording: true,
          disable_surveys: true,
          advanced_disable_flags: true,
          // Send immediately: extension popups can close before a batch flushes.
          request_batching: false,
          before_send: (event) => {
            if (this.disabled) return null;
            // The SDK adds popup URLs to automatic person properties too.
            delete event.$set_once;
            return event;
          },
        });
        this.client.opt_in_capturing({ captureEventName: false });
      } catch (error) {
        this.disable();
        this.client = undefined;
        logger.error(
          new RainbowError('PostHog failed to initialize', { cause: error }),
        );
        return;
      }
    }
    const pending = this.pending;
    this.pending = [];
    for (const fn of pending) fn();
  }
}

/**
 * Our core analytics tracking client. See individual methods for docs, and
 * review this directory's files for more information.
 */
export const analytics = new Analytics();
