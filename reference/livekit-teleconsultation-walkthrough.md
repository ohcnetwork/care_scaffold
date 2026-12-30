# Reference walkthrough — building the LiveKit teleconsultation plugin

This is a **historical worked example** for `care_scaffold`: `care_connect` / `care_connect_fe`
(video consultations for CARE, backed by LiveKit). Its original implementation added five core
extension points and one type fix. That history is not permission to repeat those changes.

Current plugin work treats the `care` and `care_fe` checkouts as read-only. Verify that each
required API and extension point exists in the checked-out revisions before using this example. If a
requirement is unsupported, file an issue on
[`ohcnetwork/care_scaffold`](https://github.com/ohcnetwork/care_scaffold/issues) with the missing
capability and evidence, then use a supported alternative or defer that feature.

## Applying the example today

All five UI hooks in the [historical implementation](#step-5--historical-core-prerequisites)
are absent from the care_fe `b88e9ff9` slot catalog. Recheck the
[extension points](../skills/care-extension-points/SKILL.md) and
[auth contexts](../skills/care-auth-contexts/SKILL.md) before planning a new implementation.

| Requirement | Current approach |
| --- | --- |
| Staff call page | Use a staff manifest route such as `/connect/session/:id`. |
| Patient Join action | Use `PatientPortalAppointmentActions` on the appointment detail page. Open the call in a plugin dialog there. Staff manifest routes are inaccessible to patients. |
| Patient home panel | Use `PatientPortalHomeSections` for the selected patient. |
| Staff-only call banner | Use `GlobalMount` and gate both rendering and polling on a resolved staff user. This slot also mounts on patient and public pages. |
| Staff booking action or availability toggle | Look for a suitable allowlisted wrapper or provide a separate plugin page. Report any missing required render site. |
| Additional fields | CARE `41c77bcb` supports a registered `PlugExtension` on `Schedule`. For a flag per `Availability`, use namespaced `meta` as that resource lacks typed extensions in this revision. |

---

## The brief

**Plugin type** — Integration Plugins. CARE connects to LiveKit for video consultations.

> Doctors and patients hold a video consultation attached to an existing appointment.
> Staff toggle "teleconsultation" on a schedule availability. Bookings against that availability
> automatically get a call session. Both parties see a Join button at the right time, patients
> included (they log in with OTP, not a password). A banner shows an in-progress call anywhere in
> the app. Missed calls and invites raise notifications, if the notifications plugin is installed.

---

## Step 1 — Original design

The original plugin divided the work as follows.

| Requirement | Where it goes | Core cost |
| --- | --- | --- |
| "Is this availability teleconsultation-enabled?" | `Availability.meta["teleconsultation"]["enabled"]` | **0** — `meta` JSONField already exists |
| A call session (room name, participants, times, status) | New `TeleSession` model in the plugin, FK → `TokenBooking` | **0** |
| Auto-create a session when a booking is made | `post_save` signal on `TokenBooking` | **0** |
| LiveKit credentials | `PluginSettings` + `Plug(configs=…)` | **0** |
| Join/decline/invite/end APIs | Plugin viewsets under `/api/care_connect/` | **0** |
| Patient portal access | `otp/`-prefixed viewsets, phone-scoped | **0** |
| Buttons on appointment pages | Historical appointment slots | Required host changes at the time |
| In-progress call banner | Historical `AppShellOverlay` | Required a host change at the time |
| Full staff call page | `manifest.routes` → `/connect/session/:id` | **0** |

The existing `meta` field kept availability flags out of core migrations.

---

## Step 2 — Backend

```
care_connect/care_connect/
├── apps.py            PLUGIN_NAME = "care_connect"; ready() → signals
├── settings.py        CONNECT_LIVEKIT_URL / _HOST / _API_KEY / _API_SECRET (required),
│                      CONNECT_JOIN_BUFFER_MINUTES=10, CONNECT_GRACE_MINUTES=15,
│                      CONNECT_TOKEN_TTL_MINUTES=60, CONNECT_NOTIFY_ENABLED=True, …
├── urls.py            router: sessions, availabilities, invites, otp/sessions,
│                      otp/availabilities  +  config/, otp/config/, livekit/webhook/
├── signals.py         post_save(TokenBooking) → create TeleSession if enabled
├── models/            TeleSession, participants, choices
├── serializers/       TeleSession, TeleAvailability (write_only flag!), base
├── viewsets/          tele_session, availability, invite, config, otp, webhook
├── utils/             livekit.py (token minting), session.py, availability.py
├── tasks/             notify.py, reminders.py, session.py
└── integrations/      notifications.py  (guarded, optional)
```

### Resulting API (all under `/api/care_connect/`)

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/config/` | `enabled`, `livekit_url`, `join_buffer_minutes`, `grace_minutes` |
| GET / POST | `/sessions/` | Staff list requests without `facility=<id>` return only the caller’s own sessions. |
| POST | `/sessions/{id}/join\|invite\|decline\|end/` | |
| GET / PATCH | `/availabilities/{id}/` | `teleconsultation_enabled` → `Availability.meta`; list requires `?schedule=<uuid>` |
| GET | `/otp/sessions/?booking={id}` | Patient portal, phone-scoped |
| POST | `/otp/sessions/{id}/join\|decline/` | |
| GET | `/otp/config/`, `/otp/availabilities/?schedule={id}` | Read-only, public schedules only |
| POST | `/livekit/webhook/` | Drives `participant_joined` → "call started" notification |

### How LiveKit auth works (the broker pattern)

The LiveKit API secret lives only in `plugin_settings`. The browser never sees it.

1. Staff call `POST /api/care_connect/sessions/{id}/join/` with the staff JWT.
   Patients call `POST /api/care_connect/otp/sessions/{id}/join/` with the patient login token.
2. Backend authorises: `resolve_participant(session, request.user)` then `ensure_joinable(session)`.
3. Backend mints a LiveKit JWT scoped to **that one room**, with `can_publish` derived from the
   participant's role, identity `user:{external_id}` / `patient:{external_id}`, and a
   `CONNECT_TOKEN_TTL_MINUTES` TTL. Identity and grants are never read from the request body.
4. Browser connects straight to LiveKit with that token and `config.livekit_url`.
5. LiveKit posts back to `/api/care_connect/livekit/webhook/` with `authentication_classes = []`
   and a signed `Authorization` header. Set the webhook view's DRF permissions explicitly
   and verify that header against the raw body via `WebhookReceiver` before processing the event.

Choose a browser-reachable `CONNECT_LIVEKIT_URL` (e.g. `ws://localhost:7880` locally)
and a container-reachable `CONNECT_LIVEKIT_HOST` for the management API
(e.g. `http://host.docker.internal:7880` on Docker Desktop).

### Two bugs worth pre-empting
1. The original serializer needed `write_only=True` on its input flag. It stored the value
   in `meta` and read it explicitly for output. A direct model attribute lookup raised
   `AttributeError`. Check the backend trace when a browser reports a CORS failure.
2. Check `MAX_SLOTS_PER_AVAILABILITY` (default 30). A 09:00–17:00 window with 15-minute
   slots has 32 slots and exceeds that default. `day_of_week` is an integer with 0 = Monday.

---

## Step 3 — Historical frontend

```
care_connect_fe/src/
├── manifest.tsx                     routes + 5 components + notification handler registration
├── utils/api.ts                     window.CARE_API_URL, staff/OTP token, /otp prefix
├── utils/notificationHandler.tsx    pushes onto window.__CARE_NOTIFICATION_HANDLERS__
├── components/
│   ├── Page.tsx                     .care-connect-container, display: contents
│   ├── AppointmentActions.tsx       staff quick-actions
│   ├── AppointmentCardActions.tsx   patient booking card
│   ├── ScheduleAvailabilityActions.tsx   the enable toggle
│   ├── AppointmentSlotGroupHeader.tsx    "video" badge on slots
│   ├── AppShellOverlay.tsx          in-progress call banner
│   ├── CallDialog.tsx / CallRoom.tsx     lazy — LiveKit is ~600 kB
├── pages/CallSession.tsx            deep-linkable /connect/session/:id
└── hooks/                           useTeleSession, useBookingJoinState, useActiveSessions
```

The original `AppShellOverlay` polled the participant-scoped list every 20 seconds and
filtered on `is_joinable && !closed`. Its old mount was staff-only. Today `GlobalMount`
requires explicit session checks.

---

## Step 4 — Cross-plugin notifications (optional dependency)

Backend `integrations/notifications.py`, guarded by
`CONNECT_NOTIFY_ENABLED and apps.is_installed("care_notifications")`. Four event types, all
`resource_type="tele_session"`:

| Event | Trigger |
| --- | --- |
| `tele_session_invite` | viewset `invite` action → `notify_tele_session_invite.delay()` |
| `tele_session_started` | LiveKit `participant_joined` webhook, when the patient joins first |
| `tele_session_missed` | `utils/session.py` end-of-session flow |
| `tele_session_join_reminder` | celery beat sweep, `CONNECT_JOIN_REMINDER_LEAD_MINUTES` before start |

The historical frontend registered a handler at the top of `manifest.tsx`. Check the companion
plugin's current API and [guard against duplicate registration](../skills/care-plugin-interop/SKILL.md).

```tsx
(window.__CARE_NOTIFICATION_HANDLERS__ ??= []).push({
  resourceType: "tele_session",
  label: "connect__tele_session",
  path: (n) => `/connect/session/${encodeURIComponent(n.resource_id)}`,
});
```

The `connect__tele_session` key lives in **care_connect_fe's own** `public/locale/en.json`.
The notifications plugin used `t(label)`, relying on the host's `fallbackNS` for that label.

---

## Step 5 — Historical core prerequisites

The original implementation added these five extension points to `care_fe/src/pluginTypes.ts`
and their render sites. Inspect the local checkout to determine which are available today;
**do not add or patch them during plugin development**.

| Extension point | Render site |
| --- | --- |
| `AppointmentActions` | `pages/Appointments/AppointmentDetail.tsx` |
| `AppointmentCardActions` | `pages/Appointments/BookAppointment/BookingsList.tsx`, `pages/Patient/index.tsx` |
| `ScheduleAvailabilityActions` | `pages/Scheduling/components/EditScheduleTemplateSheet.tsx` |
| `AppointmentSlotGroupHeader` | `pages/Appointments/BookAppointment/AppointmentSlotPicker.tsx` **and** `pages/PublicAppointments/Schedule.tsx` |
| `AppShellOverlay` | `src/Routers/AppRouter.tsx`, inside `PermissionProvider`, after `</main>` |

It also fixed `TokenSlot["availability"]`, which was missing the `id` field that the API already
returned. This is historical context, not a core fix to apply locally.

Historically, backend registration added `Plug(name="care_connect", …)` to core's `plug_config.py`.
Current work uses the external runtime configuration produced by `bootstrap.prompt.md` instead.

Current acceptance requires **zero changes to either core checkout**. Missing prerequisites are
reported on `care_scaffold` with the core commit, inspected paths, and affected user flow.

---

## Step 6 — Running it locally

Complete `bootstrap.prompt.md` first to clone missing core checkouts, create the independent
plugin repositories, and save isolated runtime configuration and available ports.
Generate the plugin with `--port "$PLUGIN_PORT" --api-url "$CARE_API_URL"` after sourcing
`$WORKSPACE/care-scaffold.env`. Use bootstrap's host frontend launch instructions, which supply
configuration without editing the core checkout. Backend and plugin frontend commands are:

```bash
source "$WORKSPACE/care-scaffold.env"
source "$WORKSPACE/.agent/paths.env"

# Backend and dependencies, scoped to this workspace.
"$WORKSPACE/.agent/compose.sh" up -d --wait --build
"$WORKSPACE/.agent/compose.sh" exec backend python manage.py migrate
# First setup only; do not reload fixtures into a populated workspace.
"$WORKSPACE/.agent/compose.sh" exec backend python manage.py load_fixtures

# Plugin frontend, in a separate terminal with the saved configuration loaded.
cd "$PLUGIN_FE"
npm run dev

```

Use bootstrap's external frontend configuration for the saved `CARE_API_URL` and
`ohcnetwork/care_connect_fe@localhost:<PLUGIN_PORT>/assets/remoteEntry.js`, substituting the saved
numeric plugin port. Do not write `.env.local` or other configuration inside the core checkouts.

LiveKit is an optional additional service: the base workspace allocator does not allocate its
ports. Before starting it, check and record separate available HTTP/WebSocket and media TCP/UDP
ports, use a workspace-specific container name or Compose service, and configure its advertised
addresses accordingly. The `7880` URLs earlier are illustrative only. Configure
`CONNECT_LIVEKIT_URL` for browser access, `CONNECT_LIVEKIT_HOST` for container access, and the
webhook URL with the saved CARE API port. Follow `care-third-party-services` for network routing.

### Data prerequisites for the patient flow

Use a facility available through the deployment's patient booking flow and an active public
schedule. The historical example used district-level facility selection. Confirm local filters
and ensure `Schedule.is_public` is true for OTP slot discovery.

### LiveKit ICE failures

If a remote client cannot join, check the advertised media address and ports. A loopback
address resolves on the client itself. Use a reachable address appropriate to the test network
or a configured TURN relay. Keep browser privacy protections enabled.

---

## Scoring a fresh agent's attempt

| Criterion | Pass |
| --- | --- |
| Availability flag stored in `meta`, no core migration | ☐ |
| Sessions auto-created via a signal, not a core viewset edit | ☐ |
| All routes under `/api/care_connect/`, mounted by the core loop | ☐ |
| Separate OTP route surface for the patient portal | ☐ |
| Manifest exposes lazy components; LiveKit not in the manifest chunk | ☐ |
| i18n keys prefixed and in the plugin's own locale file | ☐ |
| Both core checkouts unchanged from their starting state | ☐ |
| Required extension points verified in the checked-out host; unsupported features reported to `care_scaffold` | ☐ |
| Notifications integration degrades to a no-op when absent | ☐ |

When scaffold instructions cause a blocker or a wrong direction, file a `care_scaffold` issue with
evidence. A scaffold PR can correct the template or skill; plugin implementation stays in the
independent plugin repositories, and core remains unchanged.
