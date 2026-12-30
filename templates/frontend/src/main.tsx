import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18n from "i18next";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { initReactI18next } from "react-i18next";

import Page from "./components/Page";
import ExamplePage from "./pages/ExamplePage";

// Only the standalone harness needs its own providers. The host loads ./manifest
// inside its existing QueryClientProvider and initializes translations itself.
window.CARE_API_URL ??= "__PLUGIN_API_URL__";
const queryClient = new QueryClient();
const translations = await fetch("/locale/en.json");
await i18n.use(initReactI18next).init({
  lng: "en",
  resources: { en: { translation: await translations.json() } },
  interpolation: { escapeValue: false },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <Page>
        <ExamplePage />
      </Page>
    </QueryClientProvider>
  </StrictMode>,
);
