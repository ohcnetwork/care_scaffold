---
name: care-backend-plugin
description: How to build the Django side of a CARE plugin — package layout, AppConfig, PluginSettings, external ADDITIONAL_PLUGS registration, URL mounting under /api/care_<name>/, migrations, signals, celery tasks, and the editable-install gotchas that silently break celery. Use when creating or modifying a care_<name> backend plugin.
---

# CARE Backend Plugin (Django)

A backend plugin is an ordinary pip-installable Django app in its own Git repository. Core is
a read-only checkout. Register the plugin through the existing `ADDITIONAL_PLUGS` environment
variable, supplied to both backend and Celery by `.agent/plugin.compose.yaml`.

## How core loads plugins

`PlugManager` combines the core's existing plugins with this external JSON array:

```json
[{
  "name": "care_connect",
  "package_name": "/plugins/care_connect",
  "version": "",
  "configs": {"CONNECT_LIVEKIT_URL": "ws://localhost:7880"}
}]
```

The `name` is the Django app label; `package_name` is a pip target. An empty version is required
for a local path. Editable installation is a separate `python -m pip install -e` step; the core
installer does not add `-e`. Do not edit `care/plug_config.py`.

Core then does, in `config/settings/base.py`:

```python
PLUGIN_APPS    = manager.get_apps()
PLUGIN_CONFIGS = manager.get_config()
INSTALLED_APPS = DJANGO_APPS + THIRD_PARTY_APPS + LOCAL_APPS + PLUGIN_APPS
```

and in `config/urls.py`:

```python
for plug in settings.PLUGIN_APPS:
    urlpatterns += [path(f"api/{plug}/", include(f"{plug}.urls"))]
```

**Consequence:** your `urls.py` is automatically mounted at `/api/care_<name>/`. Never hardcode
that prefix in your route definitions.

For deployments, supply a published package or Git URL through the same external registration
mechanism; never encode a developer's local filesystem path in deployment configuration.

## Package layout

```
care_connect/                      # repo root
├── setup.py
├── MANIFEST.in
├── README.md
└── care_connect/                  # the importable package
    ├── __init__.py
    ├── apps.py
    ├── settings.py
    ├── urls.py
    ├── signals.py
    ├── models/__init__.py
    ├── serializers/__init__.py
    ├── viewsets/__init__.py
    ├── tasks/__init__.py
    ├── utils/__init__.py
    ├── integrations/__init__.py
    ├── migrations/__init__.py
    └── tests/__init__.py
```

`setup.py` must use `packages=find_packages(include=["care_connect", "care_connect.*"])` and
`include_package_data=True`, with `python_requires=">=3.13"`.

## apps.py

```python
from django.apps import AppConfig

PLUGIN_NAME = "care_connect"

class CareConnectConfig(AppConfig):
    name = PLUGIN_NAME
    verbose_name = "Care Connect"

    def ready(self):
        from care_connect import settings, signals  # noqa: F401
```

Import settings in `ready()` so both the web server and Celery validate required settings
at startup. Register signal receivers and [resource extensions](#typed-resource-extensions)
here too. Avoid database queries at import time.

## settings.py — the PluginSettings pattern

Start from the generated `settings.py`. Configure `DEFAULTS`, `REQUIRED_SETTINGS` and
the `validate()` method for your plugin.

Resolution order for each key: `settings.PLUGIN_CONFIGS[plugin][key]` → environment variable →
`DEFAULTS[key]`. The env cast is inferred from the type of the default, so **give every default a
correctly-typed value** (`0` for integers, `False` for booleans, `""` for strings).
`ADDITIONAL_PLUGS` configs bypass the environment cast. Use native JSON types such as
`false` for a boolean.

```python
from care_connect.settings import plugin_settings
plugin_settings.CONNECT_LIVEKIT_URL
```

Put required credentials in `REQUIRED_SETTINGS` so a misconfigured deploy fails loudly at boot,
and validate ranges in `validate()`.

Never add your keys to core's `config/settings/base.py`.

## urls.py

```python
from rest_framework.routers import DefaultRouter
from django.urls import path

router = DefaultRouter()
router.register("sessions", TeleSessionViewSet, basename="tele-session")
router.register("otp/sessions", OTPTeleSessionViewSet, basename="otp-tele-session")

urlpatterns = [
    *router.urls,
    path("config/", ConfigView.as_view(), name="care-connect-config"),
    path("webhook/", WebhookView.as_view(), name="care-connect-webhook"),
]
```

The template's `config/` endpoint uses CARE's default staff authentication and permissions.
Return only explicitly chosen client-safe settings, such as feature flags or public URLs.
For patient access, implement a separate OTP endpoint as described in
[care-auth-contexts](../care-auth-contexts/SKILL.md#backend-otp-viewsets).

## Models

- Inherit CARE's `EMRBaseModel` (or `BaseModel`) so you get `external_id`, `created_date`,
  `modified_date`, `deleted` for free. `external_id` is the UUID the API exposes; never leak `id`.
- FK **into** core models is fine (`models.ForeignKey("emr.TokenBooking", ...)`).
  FK **from** core into your model is forbidden.
- Choose a foreign key deletion policy appropriate to your retention requirements. For
  disposable dependent rows, `on_delete=models.CASCADE` handles hard deletion only.
- Your migrations live in your package. `makemigrations care_connect` — never touch core migrations.
- **Soft delete does not cascade.** CARE's `BaseManager` filters out soft-deleted rows on
  the queried model. Joins need their own checks, such as `booking__deleted=False` and
  `booking__patient__deleted=False`.

### Error responses

Raise DRF exceptions and let them serialise — the frontend's `readErrorMessage` helper reads
`detail` and `non_field_errors`:

| Situation | Raise |
| --- | --- |
| Caller lacks permission | `PermissionDenied("…")` → 403 `{"detail": "…"}` |
| Invalid input / bad state | `ValidationError("…")` → 400 |
| Not found / not visible to caller | let `get_object()` 404 — do not confirm existence |

Do not invent a custom error envelope.

## Typed resource extensions

Prefer a registered `PlugExtension` over `meta` when the resource API supports `extensions`.
Check `care/emr/extensions/base.py` and the endpoint's write, list and retrieve specs.
For example, this extension stores a boolean preference on a patient without changing the model.

```python
# care_connect/extensions.py
from jsonschema import validate

from care.emr.extensions.base import ExtensionResource, PlugExtension


class ContactPreference(PlugExtension):
    resource_type = ExtensionResource.patient
    extension_name = "care_connect_contact_preference"
    extension_version = "1"
    write_schema = {
        "type": "object",
        "properties": {"prefers_callback": {"type": "boolean", "title": "Prefers callback"}},
        "required": ["prefers_callback"],
        "additionalProperties": False,
    }
    read_schema = write_schema
    retrieve_schema = write_schema

    def validate(self, data, resource=None):
        validate(data, self.write_schema)
```

Add this registration to the plugin's existing `AppConfig.ready()`, alongside any signal setup:

```python
# Inside CareConnectConfig
def ready(self):
    from care.emr.registries.extensions.registry import ExtensionRegistry

    from care_connect import settings, signals  # noqa: F401
    from care_connect.extensions import ContactPreference

    ExtensionRegistry.register(ContactPreference())
```

Include `{"extensions": {"care_connect_contact_preference": {"prefers_callback": true}}}`
in the patient write payload. Preserve other registered values when replacing the
`extensions` object on an update.

- `validate_extensions` **silently drops unregistered names**. Check the resource, name,
  owner (`plug`), version and schemas at `GET /api/v1/extensions/` before submitting data.
- `PlugExtension.validate()` is a no-op by default. Validate explicitly as above and test
  that the endpoint rejects wrong types and extra properties. The default list and retrieve
  hooks pass through stored values. Check every read surface, including OTP responses,
  before storing sensitive data. A schema does not enforce access control.
- In care_fe, `useExtensionSchemas` fetches the registry. `useEntityExtensions` in
  `src/hooks/useExtensions.tsx` prepares namespaced values and renders `ExtensionFields`
  on forms such as `PatientRegistration` and `AccountSheet`. Verify the intended form
  uses your resource's schema. Bump `extension_version` when changing the schema and
  refresh the host's cached extensions query during development.

## Serializers for the `meta` fallback

For a resource without extension support, such as `Availability`, keep fallback flags in
namespaced `meta`. Map the input explicitly when using a DRF serializer.

```python
class TeleAvailabilitySerializer(serializers.ModelSerializer):
    teleconsultation_enabled = serializers.BooleanField(write_only=True)

    class Meta:
        model = Availability
        fields = ["teleconsultation_enabled"]

    def update(self, instance, validated_data):
        if "teleconsultation_enabled" in validated_data:
            enabled = validated_data["teleconsultation_enabled"]
            instance.meta.setdefault("care_connect", {})["enabled"] = enabled
            instance.save(update_fields=["meta"])
        return instance
```

Use this serializer only for updates on an authorized instance. A regular field would
try to read a nonexistent model attribute. Use a separate read field with
`source="meta.care_connect.enabled"`, `read_only=True` and `default=False` if needed.

## Viewsets and querysets

Scope both list and detail lookups to the caller. A facility UUID alone cannot authorize
access to all its bookings. Check permissions on the relevant scheduling resource and
filter to the authorized records before applying optional filters. See the
[staff queryset example](../care-auth-contexts/SKILL.md#staff-queryset-scoping)
and the [OTP viewset](../care-auth-contexts/SKILL.md#backend-otp-viewsets).

## Signals

```python
# signals.py
from django.db.models.signals import post_save
from django.dispatch import receiver

@receiver(post_save, sender=TokenBooking)
def create_session_for_booking(sender, instance, created, **kwargs):
    if not created or not is_enabled(instance):
        return
    TeleSession.objects.create(booking=instance)
```

This is how you hook core behaviour with zero core edits.

## Celery tasks and beat

Define tasks inside your plugin. Register periodic schedules from your own module — do not edit
core's beat config:

```python
from celery import current_app

@current_app.on_after_finalize.connect
def setup_periodic_tasks(sender, **kwargs):
    sender.add_periodic_task(60.0, sweep_reminders.s(), name="care_connect: sweep reminders")
```

Put this in a module that is guaranteed to be imported — `care_<name>/tasks/__init__.py`, imported
from `AppConfig.ready()` alongside `signals`. A schedule defined in a module nobody imports never
registers, and fails silently.

## Installing during development

Follow bootstrap Phase 6.1. Keep the plugin in its independent repository at
`$WORKSPACE/care/care_connect`, locally excluded from core Git tracking and mounted at
`/plugins/care_connect` in both containers. The external `.agent/plugin.compose.yaml` supplies:

- An empty `build.args.ADDITIONAL_PLUGS` so the image build skips the runtime-only mount.
- Runtime `ADDITIONAL_PLUGS` JSON for registration in both backend and Celery.
- `PYTHONPATH: /plugins/care_connect` in **both** service environments. The core bind mount
  exposes the outer repository at `/app/care_connect`. Without the import path, Python can
  load that directory as a namespace package before setuptools' editable finder runs.
- Entrypoints that run `python -m pip install -e /plugins/care_connect`, then execute the
  unmodified `scripts/start-dev.sh` or `scripts/celery-dev.sh` respectively.

```bash
source "$WORKSPACE/care-scaffold.env"
"$WORKSPACE/.agent/compose.sh" up -d --wait --build
```

The wrapper loads saved plugin paths and the external override. Each container installs the
plugin into its own virtualenv layer on every start, so recreation does not lose registration or
the editable install. The unmodified core Dockerfile still installs its built-in plugins during
the image build. Do not copy plugin source into core or mount over core configuration files.

Celery watches `/app`. If it misses a plugin source change, restart the worker explicitly.

```bash
"$WORKSPACE/.agent/compose.sh" restart celery
```

Restart backend as well if autoreload did not pick up a change. A metadata/dependency change
requires restarting both containers to rerun their editable installs.

### Diagnosing a stale install

Run from the containers' default `/app` working directory. A healthy container or successful
import with `__file__ == None` does not establish that the plugin loaded.

```bash
for service in backend celery; do
  "$WORKSPACE/.agent/compose.sh" exec -T -w /app "$service" python -c '
import care_connect
assert care_connect.__file__ == "/plugins/care_connect/care_connect/__init__.py", care_connect.__file__
' || exit 1
  "$WORKSPACE/.agent/compose.sh" exec -T "$service" python -I -m pip show care_connect || exit 1
done
"$WORKSPACE/.agent/compose.sh" exec backend python manage.py test care_connect.tests --settings=config.settings.test
```

The editable project location must point to `/plugins/care_connect` in both containers.
Verify `compose.sh config` includes the mount, environment and installing entrypoint for both.
Do not use `install_plugins.py` as an editable-install shortcut: it performs a regular install.
Use `compose.sh down` to stop only this stack; never add `-v` without approval.

## Checklist before you call the backend done

- [ ] `curl` proves every endpoint works, with a real token, as each relevant role.
- [ ] `makemigrations --check --dry-run` is clean.
- [ ] No import of your plugin anywhere in `care/`.
- [ ] Both core checkouts have no tracked changes; all registration is external.
- [ ] Secrets come from `configs`/env, and no real key is committed.
- [ ] Plugin has its own Git root under `care/`, is locally excluded from core, and is mounted at
  `/plugins/<plugin>` in both services.
- [ ] Both services recreated through `.agent/compose.sh up -d --wait` after external registration changes.
