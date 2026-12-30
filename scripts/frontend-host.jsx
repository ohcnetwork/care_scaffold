// Small, separate host build for scripts/test-frontend.py. Share only the
// modules the real CARE host supplies, across an actual origin boundary.
import React, { Suspense } from "react";
import * as dom from "react-dom";
import { createRoot } from "react-dom/client";
import * as query from "@tanstack/react-query";
import * as router from "@tanstack/react-router";
import * as intl from "react-i18next";
import i18n from "i18next";

const remote = import.meta.env.VITE_REMOTE;
window.CARE_API_URL = location.origin;
const en = await (await fetch(remote + "/locale/en.json")).json();
await i18n.use(intl.initReactI18next).init({
  lng: "en",
  resources: { en: { translation: en } },
});

const { init, get } = await import(/* @vite-ignore */ remote + "/assets/remoteEntry.js");
const share = (value) => ({ "1.0.0": { get: async () => () => value } });
init({
  react: share(React),
  "react-dom": share(dom),
  "react-i18next": share(intl),
  "@tanstack/react-router": share(router),
  "@tanstack/react-query": share(query),
});

const manifest = (await get("./manifest"))();
const Action = manifest.components.FacilityHomeActions;
const root = router.createRootRoute();
const home = router.createRoute({
  getParentRoute: () => root,
  path: "/",
  component: () => <Action facility={{ id: "example" }} />,
});
const route = router.createRoute({
  getParentRoute: () => root,
  path: "/check",
  component: () => manifest.routes["/check"]({}),
});
const appRouter = router.createRouter({ routeTree: root.addChildren([home, route]) });
window.client = new query.QueryClient();
createRoot(document.getElementById("root")).render(
  <query.QueryClientProvider client={window.client}>
    <Suspense fallback="Loading">
      <router.RouterProvider router={appRouter} />
    </Suspense>
  </query.QueryClientProvider>,
);
