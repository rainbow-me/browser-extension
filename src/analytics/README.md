# `~/analytics`

Our direct PostHog wrapper.

```typescript
import { analytics } from '~/analytics';

analytics.identify({
  ...userProperties,
});

analytics.track(analytics.event.applicationDidMount);
analytics.track(analytics.event.appStateChange, {
  category: 'app state',
  label: 'foo',
});

analytics.screen(Routes.SWAPS_PROMO_SHEET, {
  ...metadata,
});
```

## Events

Events are managed as const objects in `~/analytics/event` to reduce the possibility of developer
error and help us strictly type their payloads where we can. Event names should
adhere to a naming convention as much as possible. Roughly:

```bash
<name_or_category>.<action>
```

Here, `name_or_category` should be descriptive, can contain multiple `.` separated
parts, and increase in specificity from left to right. For instance, swaps
related events might start with `swaps`. But different features within swaps
might warrant bucketing into separate sub-categories, like:

```bash
swaps.user_form
swaps.backend_processing
```

Finally, the `action` should be the _past-tense_ action that occurred:

```bash
swaps.user_form.submitted
swaps.backend_processing.network_failed
```

### Adding a new event

Add to the `event` object in `~/analytics/event`. Use a camelCase value for the
key, and the event name (following the convention above) as the value.

```typescript
export const event = {
  swapsUserFormSubmitted: 'swaps.user_form.submitted',
};
```

You'll also need to define the payload for the event on the `EventProperties` type. If your event doesn't have a payload, use `undefined` as its value. See the file for examples.

## Configuration

Set `POSTHOG_API_KEY` and `POSTHOG_HOST` in `.env` and in the `dotenv` file in
`rainbow-me/browser-extension-env`, which CI uses for builds and releases:

```dotenv
POSTHOG_API_KEY=phc_your_project_key
POSTHOG_HOST=https://us.i.posthog.com
```

The host must also be allowed in `static/allowlist.json`. The wrapper uses the
extension-safe `posthog-js/dist/module.no-external` bundle, with automatic
capture, session recording, surveys, and remote feature flags disabled. Popup
URLs are removed from event and automatic person properties to avoid sending
wallet addresses or other route parameters.

Existing event names and wallet metadata are preserved. `track` calls `capture`,
`identify` updates person properties using the persisted device ID, and `screen`
emits `$screen` with `$screen_name`. Background events still use the existing
foreground queue. Events wait for the saved analytics preference and device ID;
opting out clears pending events and disables PostHog. Development and test
builds do not initialize PostHog. Requests are sent immediately because popups
are short-lived.
