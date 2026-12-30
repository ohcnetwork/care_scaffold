---
name: care-frontend-plugin
description: Build the React side of a CARE plugin. Covers Vite Module Federation, shared providers, manifest routes, REACT_ENABLED_APPS, window globals, the API client, translations, scoped Tailwind styles and preview checks. Use when creating or modifying a care_<name>_fe plugin.
---

# CARE Frontend Plugin (Module Federation)

Keep frontend changes in the independent `$WORKSPACE/care_<name>_fe` repository. Check the
current host in `$WORKSPACE/care_fe` read-only before choosing integration points. This guide
uses care_fe `b88e9ff9` as a reference.

## How CARE loads a remote

1. `src/PluginEngine.tsx` requests `GET /api/v1/plug_config/`. It merges the response with
   `REACT_ENABLED_APPS` from `care.config.ts` through `src/Utils/plugConfig.ts`. Build-time
   configuration wins on conflicting fields and is read-only in the UI.
2. The host sets an ESM federation remote for each configured slug, requests `./manifest`
   and unwraps the default export. Plugin metadata is available in the host's `CareAppsContext`
   and through `window.__CARE_PLUGIN_RUNTIME__.meta[slug]`.
3. `PLUGIN_Component` looks up `manifest.components[__name]` and supplies the slot props plus
   `__meta`. The router attaches pages from `manifest.routes` under the staff layout.

A failed manifest load can leave a missing plugin without a visible error. Check the browser
console for “There was an error enabling the app” and inspect the manifest and lazy chunks.

## Build and preview

Use the generated `vite.config.ts`. Its federation configuration looks like this for a plugin
named `connect`.

```ts
federation({
  name: "care_connect",
  filename: "remoteEntry.js",
  exposes: { "./manifest": "./src/manifest.tsx" },
  shared: ["react", "react-dom", "react-i18next", "@tanstack/react-query", "@tanstack/react-router"],
})
```

- Compare `shared` and dependency versions against the host's `vite.config.mts` and `package.json`.
  Sharing React, React DOM, React i18next, React Query and TanStack Router lets hooks and links
  use the same providers as the host. A separate React Query instance causes “No QueryClient set”.
  The host also shares `sonner` and `decimal.js` for plugins using those packages.
- Current CARE uses `@tanstack/react-router` for navigation. Older plugins may use `raviger`.
  Use `Link` from the shared router, as in the template's `FacilityHomeActions`.
- Keep `target: "esnext"` for top-level await. With `modulePreload: false` the browser imports
  lazy chunks from the remote without making extra preload requests to the host's `/assets/`.
- `npm run dev` starts one watch build and serves `dist` after its first successful build.
  Initial build errors and occupied ports fail startup. Fix later build errors and hard-reload
  CARE after a successful rebuild. HMR does not cross the federation boundary.
- Standalone preview runs `src/main.tsx` with its own query client, English translations and
  API fallback. It has a separate browser origin and cannot read the host's staff credentials.
  Check the authenticated page inside CARE. Keep provider setup out of the remote manifest.

## Enable the plugin

The generator uses the workspace's saved `PLUGIN_PORT` for the first remote and chooses a
different free port for subsequent plugins. The numeric port in each generated `vite.config.ts`
is authoritative. Keep `strictPort: true` and use a distinct port for every plugin.

After bootstrap, put the remote in `$WORKSPACE/.agent/frontend.env` with the generated port.
Preserve any existing entries in a comma-separated list.

```text
REACT_ENABLED_APPS=ohcnetwork/care_connect_fe@localhost:<PLUGIN_PORT>/assets/remoteEntry.js
```

`src/Utils/careApps.ts` uses the repository name as the slug (`care_connect_fe`). A host
containing `localhost` uses HTTP. Other hosts use HTTPS. Supply the host and path without
a scheme. A leading slash denotes a same-origin path. Omitting the entire `@…` part uses
the repository's GitHub Pages URL.

Start or restart only this workspace's host with `"$WORKSPACE/.agent/frontend.sh"`. Leave
core's environment files and `care_fe/apps/` untouched. Report missing host capabilities
through the scaffold feedback workflow.

## Manifest and routes

The manifest runs on every host page load. Keep top-level imports small. Lazy-load every
route page and slot component. Place any required load-time registration here, with heavy
dependencies deferred until use (see `care-plugin-interop`).

```tsx
import { lazy } from "react";
import Page from "./components/Page";

const Session = lazy(() => import("./pages/Session"));

export default {
  plugin: "care_connect_fe",
  routes: {
    "/connect/session/:sessionId": ({ sessionId }: { sessionId: string }) => (
      <Page><Session sessionId={sessionId} /></Page>
    ),
  },
  components: {
    FacilityHomeActions: lazy(() => import("./components/FacilityHomeActions")),
  },
};
```

`src/lib/router/pluginRoutes.tsx` converts `:param` and trailing wildcard patterns to
TanStack paths. Core routes take precedence. Use a plugin-specific prefix. Manifest routes
are signed-in staff pages. For patient UI check the
[patient portal slots](../care-extension-points/SKILL.md#patient-portal-and-appointments).

Check the full `PluginManifest` in `care_fe/src/pluginTypes.ts`. Mirror just the fields you
need in your plugin. Avoid imports across the repository boundary.

| Key | Purpose |
| --- | --- |
| `plugin` | Plugin identifier |
| `routes` | Path patterns mapped to render functions |
| `components` | Lazy implementations of `SupportedPluginComponents` |
| `navItems`, `billingNavItems`, `userNavItems`, `adminNavItems`, `facilitySettingsNavItems` | Sidebar links with stable `id`, `name` and `url` |
| `hiddenNavItems` | Link IDs to hide. Routes and permissions remain unchanged. |
| `organizationTabs`, `encounterTabs`, `encounterFileTabs` | Additional tabs |
| `encounterWidgets` | Widgets with a component and configuration schema |
| `devices` | Device integrations |
| `overrides` | Conditional replacements for registered components |
| `registeredQuestionGroups` | Question groups for the form builder |
| `extends` | Legacy extension flags |

## Host globals and requests

The host sets these globals in `src/index.tsx` and `src/PluginEngine.tsx`. Declare what you
use in the plugin's own `src/vite-env.d.ts`.

| Global | Use |
| --- | --- |
| `window.CARE_API_URL` | Base for all CARE requests |
| `window.AuthUserContext` | Read staff, patient and signed-out state via `React.useContext` when rendered inside CARE |
| `window.__CORE_ENV__` | Host configuration |
| `window.__CARE_PLUGIN_RUNTIME__.meta` | Frozen metadata keyed by plugin slug once loaded |

Use the generated `src/utils/api.ts` for requests and the shared `@tanstack/react-query` for
caching. CARE's internal request helpers are private to the host. `API.config()` calls the staff
endpoint `/api/care_<name>/config/`. For an implemented patient endpoint, use an explicit
`/otp/` path relative to the plugin prefix. The client reads the matching credential on every
request. See [authentication and cache scoping](../care-auth-contexts/SKILL.md).

## Translations and CSS

- Serve translations from `public/locale/en.json` on the remote origin. `src/i18n.ts` requests
  `/locale/{language}.json` from an absolute remote's origin and registers each bundle when it
  arrives. Verify the locale URL separately when hosting behind a path prefix.
- The host adds plugin namespaces to `fallbackNS`. Use `useTranslation()` and
  `t("connect__join_call")`. Prefix every key with the plugin's short name and keep all
  translations in the plugin repository.
- With `cssCodeSplit: false`, the remote entry links the combined stylesheet on manifest load.
  Avoid global resets and inspect third-party styles for selectors affecting the host.
- Compile Tailwind utilities under the generated container and inherit CareUI variables.
  Wrap every route and slot in `Page`. See [the design system](../care-design-system/SKILL.md)
  for token mappings and portal targets.

## Verify

- [ ] `npm run typecheck` and `npm run build` pass in the generated repository.
- [ ] In CARE, the manifest, stylesheet, lazy components and locale load from the expected origin.
- [ ] Open the facility actions link and confirm client-side navigation and the config response.
- [ ] Rebuild after an edit, reload the host and verify the same route still works.
- [ ] Neither core checkout has tracked changes.
