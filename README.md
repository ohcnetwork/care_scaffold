# care_scaffold

**Everything an AI coding agent needs to build a CARE plugin from scratch — in one prompt.**

## What type of CARE plugin are we building?

The agent asks this [first question](bootstrap.prompt.md#plugin-type) unless you already gave the type.

| Plugin type | What it does | Examples |
| --- | --- | --- |
| **Questionnaire Plugins** | Give clinicians new ways to capture data in a questionnaire. | Dental charts, vision prescriptions |
| **Workspaces & Widgets** | Visualise clinical data in self-contained components within a patient’s encounter. | A vitals widget |
| **Integration Plugins** | Connect CARE to external systems and services. | WhatsApp, TeleICU |

If your idea spans types, start with the main workflow. For example, a questionnaire plugin
can capture blood pressure readings and a widget can show the trend over time.

The agent saves your choice in `.agent/plugin-brief.md` and then determines whether the plugin
needs a Django backend, a federated React frontend, or both. All three types use existing CARE
interfaces without changing core.

## Quick start

Clone the scaffold; its checkout is also the default development workspace:

```bash
git clone https://github.com/ohcnetwork/care_scaffold.git
cd care_scaffold
```

Open an agent (Copilot / Claude Code / Codex) in this checkout and give it:

```
Read and execute ./bootstrap.prompt.md
```

The agent clones `care` + `care_fe` into this checkout, allocates available ports, brings up
isolated Docker services, and creates independent plugin repositories inside it. It registers
the plugin through external configuration and verifies it end to end without editing core.
No separate parent or sibling workspace is required.

### Repository layout

```text
care_scaffold/
├── scripts/, templates/, skills/   # tracked reusable scaffold tooling
├── care/                          # independent, ignored backend checkout
│   └── care_<name>/               # independent backend plugin repository
├── care_fe/                       # independent, ignored frontend checkout
├── care_<name>_fe/                # independent, ignored frontend plugin repository
├── care-scaffold.env              # ignored local configuration
└── .agent/                        # ignored generated files and verification artifacts
```

Core and plugin repositories have their own Git roots and histories; they are never scaffold
submodules or scaffold commits. Root-anchored `/care/` and `/care_*/` ignore rules keep them out
of scaffold status. The generator also adds `/care_<name>/` to the backend checkout's local
`.git/info/exclude`, keeping the nested plugin out of core commits without editing core files.
Run Git commands and source searches in the intended repository: each plugin's source remains
trackable inside its own Git root, with its own ignores for secrets, dependencies and build output.

Generated skill copies in `/.github/skills/` are ignored too. Source `skills/` and `templates/`
remain tracked scaffold content. Bootstrap clones missing core directories and fast-forwards
existing ones to the latest `origin/develop`, so plugins are always built against the latest core.
A checkout that is on another branch or has local changes is left untouched and reported. Record
the resulting revisions in `.agent/`. Never edit core tracked files as part of plugin work.

When running the generator directly, [choose the plugin type](bootstrap.prompt.md#plugin-type)
and record the brief first. After cloning core and configuring ports, run

```bash
./scripts/new-plugin.sh --name example --title "Care Example"
```

The generator initializes separate Git repositories at `care/care_example` and `care_example_fe`
without creating commits or remotes. Reruns preserve existing plugin repositories and create only
missing sides. Existing directories without their own Git root are rejected instead of being
silently adopted. For a single-sided plugin pass `--backend-only` or `--frontend-only`.
Frontend-only generation can run without a backend checkout. Select another workspace with
`--out /path/to/workspace`. The default is the scaffold checkout, even when invoked elsewhere.

Scaffold blockers and incorrect guidance must be reported on
[ohcnetwork/care_scaffold](https://github.com/ohcnetwork/care_scaffold/issues); a reusable fix may
follow in a linked scaffold PR. Follow the [feedback policy](AGENTS.md#scaffold-feedback).

### Workspace isolation

Use Python 3.9+ for the scaffold scripts, Node.js 24 with npm for the frontend and Docker
Compose 2.24.4 or newer for the local stack. The backend image supplies Python 3.13.

To choose ports on first setup, copy
[`care-scaffold.env.example`](care-scaffold.env.example) to your workspace as `care-scaffold.env`
and edit it before running the helper. Explicit port values win; leave any blank or omit them
for automatic allocation. This file is the only source for core paths and ports.

Before starting services:

```bash
python3 scripts/configure-workspace.py
source ./care-scaffold.env
```

The helper defaults to this scaffold checkout; `--workspace /path/to/workspace` is an optional
override. It validates explicit ports, fills blanks, and saves eight distinct host ports (API,
host frontend, plugin, PostgreSQL, Redis, MinIO API/console, debugger), plus workspace-specific
Compose identity and paths. It creates configuration only; the bootstrap initializes and starts the
stack. Reruns preserve saved assignments, including while this workspace is running. To change
a port, stop this workspace, edit this file, rerun the helper, source it again, and update the
external frontend environment and plugin registration/configuration to match.

Before a cold start, add `--check-ports` to check the saved ports without changing files. On
first configuration an occupied explicit port is rejected. No check reserves ports until
startup: Docker and Vite fail on a later conflict instead of changing ports or adopting services.

An existing `.agent/stack.env` is migrated to `care-scaffold.env` with its values preserved.
The old file is removed only after a successful write. If both files exist, the helper refuses
to proceed until you resolve the duplicate configuration.

Use `./.agent/compose.sh` for all backend operations, including `config`,
`up -d --build --wait`, and `exec backend python manage.py migrate`. Core `make` commands omit
the workspace override. Plugin mounts and registration go in `.agent/plugin.compose.yaml`, which
the wrapper loads when present. Follow [bootstrap Phase 6](bootstrap.prompt.md#61-backend)
to set the bind mount, editable install and `PYTHONPATH` for both Django and Celery.
Start the host frontend with `REACT_CARE_API_URL` and `REACT_ENABLED_APPS` supplied through its process environment, and explicit
`--host 127.0.0.1 --port "$CARE_FE_PORT" --strictPort` arguments.
The generator reads `care-scaffold.env` from the selected workspace root. The first plugin uses its
saved port; additional plugins receive another available port. Explicit CLI options take precedence.

## What's in here

| Path | Purpose |
| --- | --- |
| [`bootstrap.prompt.md`](bootstrap.prompt.md) | The single entrypoint prompt. Sets up core + scaffolds a plugin. |
| [`AGENTS.md`](AGENTS.md) | Orientation for any agent that opens this repo directly. |
| [`skills/`](skills/) | Nine `SKILL.md` files — the actual plugin-building knowledge. |
| [`templates/backend/`](templates/backend/) | Runnable Django plugin skeleton (`__PLUGIN_SNAKE__`). |
| [`templates/frontend/`](templates/frontend/) | Runnable federated Vite plugin skeleton (`__PLUGIN_FE__`). |
| [`scripts/new-plugin.sh`](scripts/new-plugin.sh) | Materializes both templates as independent Git repositories. |
| [`care-scaffold.env.example`](care-scaffold.env.example) | Optional starting configuration; blank ports are allocated automatically. |
| [`scripts/configure-workspace.py`](scripts/configure-workspace.py) | Validates and saves workspace ports and generates isolated Compose configuration. |
| [`reference/`](reference/) | Worked example: the LiveKit teleconsultation plugin, start to finish. |

## Check the scaffold

```bash
python3 scripts/test-configure-workspace.py
python3 scripts/test-new-plugin.py
```

These use temporary directories and loopback sockets, without starting CARE, modifying existing
services, or installing npm packages. They check independent plugin Git roots, safe reruns, local
core exclusion, scaffold ignores, and trackable scaffold sources alongside port/Compose behavior.
The generator check needs Node.js. The Compose merge check uses the Docker CLI and exercises
the documented plugin override, including import resolution from the nested repository.

After updating care_fe, run `python3 scripts/check-frontend-contract.py` to compare the
catalog with the host's declared slots, literal render sites and federation dependencies.
It reads the local `care_fe/` checkout by default and accepts a checkout path as an argument.

To test the generated frontend with real Vite builds and a small federated host, install
[Playwright for Python](https://playwright.dev/python/docs/intro) and Chromium, then run

```bash
python3 scripts/test-frontend.py
```

This test installs the generated plugin's npm dependencies in a temporary workspace. It checks
standalone error recovery, host navigation and query sharing, then changes the source and loads
the rebuilt manifest again. The API is mocked. For the full CARE stack, use the
[verification guide](skills/care-plugin-verification/SKILL.md).

## The prime directive

> **Zero core changes.**
> A plugin owns its own models, migrations, API surface, UI and i18n keys.
> Do not edit tracked core files in `care` or `care_fe`, even to add a generic extension point. Report missing
> capabilities as scaffold blockers and keep working within existing plugin interfaces.

Read [`skills/care-plugin-architecture/SKILL.md`](skills/care-plugin-architecture/SKILL.md) first;
it links out to the rest.
