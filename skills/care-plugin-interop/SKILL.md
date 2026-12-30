---
name: care-plugin-interop
description: How one CARE plugin integrates with another without a hard dependency — optional Django app detection, window-based registry bridges (e.g. care_notifications_fe notification handlers), structural type mirroring across federation boundaries, and i18n label resolution across plugin namespaces. Use when a plugin should send notifications, extend another plugin's UI, or degrade gracefully when a companion plugin is absent.
---

# Cross-Plugin Integration

A deployment may enable any subset of plugins. Keep optional integrations dormant when
their companion is absent. The notification API and window registry below illustrate the
[historical LiveKit integration](../../reference/livekit-teleconsultation-walkthrough.md).
They are plugin-defined contracts. Verify the installed companion's module, function signature
and registry before using them.

## Backend: optional Django app detection

Add `"CONNECT_NOTIFY_ENABLED": False` to `DEFAULTS` in the plugin settings and check both
the flag and the installed app in `care_<name>/integrations/<other>.py`.

```python
from django.apps import apps
from care_connect.settings import plugin_settings

def is_enabled() -> bool:
    return bool(plugin_settings.CONNECT_NOTIFY_ENABLED) and apps.is_installed("care_notifications")

def notify_invite(session, recipient) -> bool:
    if not is_enabled():
        return False
    from care_notifications.api import create_notification   # import INSIDE the function
    create_notification(
        recipient=recipient,
        resource_type="tele_session",
        resource_id=str(session.external_id),
    )
    return True
```

- Import the other plugin **inside the function**, never at module top level — a top-level import
  crashes the whole app when the companion is not installed.
- Expose a settings flag (`<PREFIX>_NOTIFY_ENABLED`) so operators can turn it off.
- Return a boolean so callers/tests can assert whether it actually fired.
- For asynchronous delivery, enqueue the Celery task after the database transaction commits.
  Pass record IDs and check the setting inside the worker too. Install the plugin in both
  services as described in `care-backend-plugin`.

## Frontend: window-registry bridges

For separate bundles that agree on an array on `window`, register once per resource type
when the manifest loads. Both plugins should preserve an existing array regardless of load
order. Keep credentials and private patient data out of the registry.

```tsx
// src/utils/notificationHandler.tsx

// Separate bundles ⇒ cannot import the real types. Mirror only what we use.
interface NotificationHandler {
  resourceType: string;
  label: string;
  icon?: React.ReactNode;
  path?: (n: { resource_id: string }) => string;
  onClick?: (n: { resource_id: string }) => void;
}

declare global {
  interface Window {
    __CARE_NOTIFICATION_HANDLERS__?: NotificationHandler[];
  }
}

export function registerTeleSessionNotificationHandler() {
  const handlers = (window.__CARE_NOTIFICATION_HANDLERS__ ??= []);
  if (handlers.some((handler) => handler.resourceType === "tele_session")) return;
  handlers.push({
    resourceType: "tele_session",
    label: "connect__tele_session",
    path: (n) => `/connect/session/${encodeURIComponent(n.resource_id)}`,
  });
}
```

```tsx
// src/manifest.tsx — the ONLY module federation exposes, so the only guaranteed load-time hook
import { registerTeleSessionNotificationHandler } from "./utils/notificationHandler";

registerTeleSessionNotificationHandler();
```

- **`manifest.tsx` is your only reliable entrypoint.** Side-effectful registrations go at its top
  level. Anything in another module runs only if something imports it.
- `??= []` — you may load before or after the plugin that owns the registry. Never assume it
  exists. Preserve any existing handlers.
- Declare a local TypeScript interface matching the agreed fields. Coordinate incompatible
  changes across both plugins. Separate builds cannot catch a runtime mismatch.
- Keep registration lightweight. Lazy-load heavy SDKs when the feature opens.

## i18n across plugin boundaries

When the consumer uses `t(label)`, `care_fe/src/i18n.ts` searches enabled plugin namespaces
via `fallbackNS`. The host loads the bundles asynchronously. Check the request to
`/locale/<language>.json` on the remote origin if a key stays visible after loading.

- Define the label in the plugin that owns the feature, in `public/locale/en.json`.
- It must be prefixed with your plugin's convention (`connect__tele_session`) so it cannot
  collide with another plugin's key.

Use a staff manifest route only for staff notifications. For a patient notification, choose a
supported patient portal URL and recheck access to the referenced record on the server.

## Designing your own registry (when you're the host plugin)

1. Publish `window.__CARE_<NAME>_<THING>__` as an array, initialised with `??= []`.
2. Read it when rendering. If registrations can arrive after mount, agree on a change
   notification or subscription too. Mutating a global array does not trigger a React render.
3. Document the entry shape in your README, including which fields are required.
4. Maintain compatibility by adding optional fields.

## Checklist

- [ ] No top-level import of another plugin, on either side.
- [ ] Backend integration guarded by `apps.is_installed(...)` **and** a settings flag.
- [ ] Frontend registration happens at the top of `manifest.tsx`.
- [ ] Repeated registration leaves one handler and preserves unrelated handlers.
- [ ] Types are locally-declared structural mirrors.
- [ ] Labels are prefixed keys defined in the *owning* plugin's `en.json`.
- [ ] Tested with the companion plugin **disabled** — nothing crashes, nothing is logged as an error.
