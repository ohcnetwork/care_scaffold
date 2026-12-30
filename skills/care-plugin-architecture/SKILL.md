---
name: care-plugin-architecture
description: Load FIRST for CARE plugin work. Identify the plugin type, choose CARE interfaces and decide which repositories the feature needs. Keep both core checkouts read-only.
---

# CARE Plugin Architecture

## Plugin type

Start with the user's stated type or the current plugin's `.agent/plugin-brief.md`. If the type
is missing, ask **“What type of CARE plugin are we building?”** Offer these three choices with
examples. Save the answer before choosing a frontend, a backend or both.

| Type | Primary workflow | Where to start |
| --- | --- | --- |
| **Questionnaire Plugins** | Capture data such as dental charts or vision prescriptions. | Check [questionnaire groups](../care-extension-points/SKILL.md#choosing) and how CARE saves the child answers. |
| **Workspaces & Widgets** | Visualise clinical data such as vitals in a patient’s encounter. | Check [encounter widgets](../care-extension-points/SKILL.md#choosing), their data sources and configuration. |
| **Integration Plugins** | Exchange data with services such as WhatsApp or TeleICU. | Map triggers, data flow and permissions with the [third-party services guide](../care-third-party-services/SKILL.md). Keep service credentials on the backend. |

If the plugin combines workflows, record the primary type and plan each additional workflow
with its own [verification steps](../care-plugin-verification/SKILL.md#verify-the-plugin-workflow).

## The prime directive

> A plugin owns a **complete vertical feature** — models, migrations, API, UI, i18n, background
> jobs — with **zero changes** to tracked core files in `care` and `care_fe`.

Core repositories are independent, ignored checkouts with read-only tracked files. All feature
code belongs in the independent plugin repositories. Never add a generic core extension point or fix core during plugin work.
Report unsupported capabilities and incorrect scaffold guidance on `ohcnetwork/care_scaffold`;
a reusable template fix may follow as a scaffold PR. Continue only work supported by existing APIs.

## Two sides, two mechanisms

| | Backend | Frontend |
| --- | --- | --- |
| Repo | `care_<name>` | `care_<name>_fe` |
| Unit | Django app (pip package) | Vite app (Module Federation remote) |
| Registered in | External `ADDITIONAL_PLUGS` environment → `Plug(...)` | Host process `REACT_ENABLED_APPS`, or `GET /api/v1/plug_config/` |
| Loaded by | `PlugManager` → `INSTALLED_APPS` + `config/urls.py` loop | `src/PluginEngine.tsx` → `setFederationRemote()` → `./manifest` |
| Namespace | `/api/care_<name>/…` | `manifest.components` / `manifest.routes` |
| Isolation | Own models, own migrations dir | Own bundle, own i18n namespace, own Tailwind scope |

Both sides are **optional and independent**. A UI-only plugin needs no Django app; a
webhook-only integration needs no frontend.

## Where does this code go? — decision tree

```
Need to store new data?
├─ Is it a new domain concept (a call session, a lab order, a transcript)?
│  └─ YES → new model in the plugin. Reference core models by FK; core never references you.
└─ Is it an attribute of an existing core record?
   ├─ The resource and its API support extensions → register a PlugExtension.
   └─ Otherwise → use namespaced meta if the resource exposes it; if not, report the gap.

Need to react to something happening in core?
├─ Django `post_save` / `pre_delete` signal on the core model, registered in your AppConfig.ready()
└─ NEVER add a call to your plugin from inside a core viewset.

Need to show UI somewhere in care_fe?
├─ Does a `SupportedPluginComponents` extension point already exist there?
│  ├─ YES → implement it in your manifest.
│  └─ NO  → check whether the host can register an override via REACT_MFE_REGISTERED_COMPONENTS.
│           Otherwise report a scaffold blocker; do not edit core.
└─ Need a whole staff page? → `manifest.routes` under the signed-in layout.

Need a new setting / credential?
└─ `PluginSettings` in your plugin's settings.py. Use runtime environment variables for
   credentials and external `ADDITIONAL_PLUGS` configs for nonsecret settings.

Need a background job?
└─ Celery task inside your plugin. Register periodic work from a module Celery loads.

Need to talk to a third-party service (video, LLM, SMS, payments)?
└─ The plugin backend brokers it. It holds the API secret, authorises the CARE user, and
   mints a short-lived scoped token for the browser. The credential NEVER reaches the client.
   Inbound webhooks are signature-verified, not CARE-JWT authenticated.
   → care-third-party-services
```

## Typed resource extensions

Prefer a registered `PlugExtension` for attributes of an existing record when the core resource's
API accepts and returns `extensions`. Start with `ExtensionResource` in
`care/emr/extensions/base.py`, then check the target endpoint's resource spec. For example,
current CARE supports extensions on `Schedule` but its individual `Availability` rows only
inherit `meta`. Check for a matching care_fe form separately. See the
[backend registration example](../care-backend-plugin/SKILL.md#typed-resource-extensions).

## The `meta` JSONField fallback

If a resource does not support typed extensions but exposes `meta`, use a namespaced `meta` key.
For example, an availability record can store a plugin flag without a core migration.

```python
# Read
enabled = availability.meta.get("care_connect", {}).get("enabled", False)

# Write from an authorized plugin endpoint.
availability.meta.setdefault("care_connect", {})["enabled"] = True
availability.save(update_fields=["meta"])
```

Preserve other keys when updating `meta`. Core's `EMRResource.to_json()` excludes `meta`.
Expose only the required values in your own serializer.

## The signal pattern

Auto-create your plugin's records when a core record appears, without core knowing you exist:

```python
# care_<name>/signals.py
@receiver(post_save, sender=TokenBooking)
def on_booking_created(sender, instance, created, **kwargs):
    if not created:
        return
    if not availability_is_enabled(instance):
        return
    TeleSession.objects.create(booking=instance)
```

Registered from `AppConfig.ready()`. Core ships unchanged.

## When core cannot support the feature

First check existing extension points, routes, overrides, resource extensions, `meta` fields and signals. If none fits,
record the exact missing interface and checked-out core revision in a `care_scaffold` issue, following
`AGENTS.md`. Use a supported plugin design or leave that feature blocked. A missing core field,
incorrect core type or absent UI hook does not authorize a core edit.

The default workspace is the `care_scaffold` checkout itself. Backend plugins live at
`$WORKSPACE/care/care_<name>` and frontend plugins at `$WORKSPACE/care_<name>_fe`, each with its
own Git root. Core and plugins are ignored by the scaffold; the nested backend plugin is also
excluded from core through its local `.git/info/exclude`. Plugin source stays trackable inside
its own repository. Runtime registration and mounts live in `.agent/`.

## Directory shape to aim for

```
care/care_<name>/                 # backend repo inside the workspace
├── setup.py                      # name=care_<name>, install_requires
├── MANIFEST.in
└── care_<name>/
    ├── apps.py                   # PLUGIN_NAME + AppConfig.ready() → signals
    ├── settings.py               # PluginSettings, DEFAULTS, REQUIRED_SETTINGS
    ├── urls.py                   # DefaultRouter; mounted at /api/care_<name>/
    ├── signals.py
    ├── models/  serializers/  viewsets/  tasks/  utils/  integrations/  tests/
    └── migrations/

care_<name>_fe/                   # frontend repo inside the workspace
├── vite.config.ts                # federation({ name, exposes: {"./manifest"} })
├── public/locale/en.json         # keys prefixed <name>__
└── src/
    ├── manifest.tsx              # THE entrypoint — only thing federation exposes
    ├── utils/api.ts              # window.CARE_API_URL + localStorage token
    ├── components/               # one file per extension point + shared UI
    ├── pages/                    # for manifest.routes
    └── hooks/
```

## Order of work

Follow the brief and skip steps the selected workflows do not need.

1. Model + migrations.
2. Serializers + viewsets + urls.
3. **Verify with curl.** Do not write React against an unverified API.
4. Frontend types + API client.
5. Components → manifest.
6. i18n keys.
7. Celery/webhooks.

## Related skills

- `care-backend-plugin` — Django app mechanics.
- `care-frontend-plugin` — federation, manifest, styling, i18n.
- `care-design-system` — Tailwind theme, CARE palette, shadcn/ui, making UI look native.
- `care-extension-points` — the existing catalog and reporting missing capabilities.
- `care-auth-contexts` — staff JWT vs. patient OTP.
- `care-third-party-services` — brokering an external service, token minting, webhooks.
- `care-plugin-interop` — cross-plugin integration.
- `care-plugin-verification` — running and debugging.
