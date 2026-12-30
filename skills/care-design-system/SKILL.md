---
name: care-design-system
description: Match care_fe's CareUI components, semantic theme, typography, icons and Base UI primitives in a federated plugin. Covers Tailwind v4 scoping, portal targets and checking styles in the host. Use whenever building or styling plugin UI.
---

# CARE Design System for Plugins

A federated plugin compiles its own CSS but renders in the host document. Its elements inherit
fonts and CSS variables from CARE. Its stylesheet can also change the surrounding application.
Use the generated `Page` wrapper and scope styles to the plugin.

## Check the host first

The following describes care_fe `b88e9ff9`. Inspect these files in the current checkout before
adapting a component.

| File in care_fe | What to check |
| --- | --- |
| `components.json` | shadcn style `base-vega`, base color `neutral`, CSS variables enabled, Lucide and the `@careui` registry |
| `src/style/index.css` | Tailwind v4, Figtree Variable and Geist Mono Variable |
| `src/style/careui.css` | Semantic variables, dark mode, color scales and radii |
| `src/components/ui/button.tsx` | Base UI primitive, responsive sizing, variants and focus styles |
| `src/lib/utils.ts` | `cn(...inputs)` merges classes with `twMerge(clsx(inputs))` |

Older CARE plugins may hard-code the previous green and gray palette or import Radix
components. Check the current token names and primitive APIs when reusing one.

## Tailwind theme and scoping

Start with the generated `src/style/index.css`. Keep theme mappings inline so utilities resolve
variables on the element where they are used. For example, extend the template with a card
token pair when introducing cards.

```css
@theme inline {
  --color-card: var(--card, #fff);
  --color-card-foreground: var(--card-foreground, #0a0a0a);
}
```

Use `bg-card text-card-foreground` together. The fallback values support standalone preview.
The same pattern works for `--primary` / `--primary-foreground`, `--background` / `--foreground`,
`--muted` / `--muted-foreground`, `--border` and `--ring`. Check the plugin has mappings for
every semantic utility it uses. A variable defined in the host alone cannot generate a missing
utility in the plugin build.

- Inherit host fonts, color scheme and `--radius`. Avoid adding global `:root`, `.dark`,
  `body` or universal rules and avoid shipping a second global preflight reset.
- Keep `@tailwind utilities` nested under the generated container class. Prefix any custom
  selectors with the same class. Use plugin-specific names for global CSS identifiers such
  as keyframes.
- Wrap every route, slot, widget and override's new UI in the plugin's `Page`. It uses
  `display: contents` so the wrapper does not introduce an extra layout box. Place utilities
  on its children. Keep the original host component outside that scope in a wrapper override.

```tsx
import type { PropsWithChildren } from "react";
import Page from "@/components/Page";

export default function PluginPanel({ children }: PropsWithChildren) {
  return (
    <Page>
      <section className="rounded-md border border-border bg-background p-4 text-foreground">
        {children}
      </section>
    </Page>
  );
}
```

## Portals

Dialogs, popovers, menus and tooltips often portal into `document.body`, outside the plugin
container. The template's `Page` provides a ref to the scope. Pass it to the portal from a
descendant of `Page`. For example, use this inside a Base UI `Dialog.Root`.

```tsx
import { Dialog } from "@base-ui/react/dialog";
import type { PropsWithChildren } from "react";
import { useContainerRef } from "@/hooks/useContainerRef";

export function ScopedDialogPortal({ children }: PropsWithChildren) {
  const container = useContainerRef();
  return <Dialog.Portal container={container}>{children}</Dialog.Portal>;
}
```

For a copied dialog component, change the portal inside its content implementation to forward
the container. Include a title and accessible close action. Test focus return, Escape handling,
scrolling and clipping in the host. If an ancestor clips the overlay, a body portal containing
its own scoped wrapper may be more appropriate.

## Add or adapt components

Work in the **plugin frontend repository**. Use the plugin's `components.json` and inspect the
diff after adding a component with the shadcn CLI. Review new dependencies, imported styles,
semantic token mappings and portal placement. For a manual copy, inspect host files read-only,
copy only the necessary pieces and rewrite aliases to plugin-owned paths. Avoid core's
`clone-component` command which targets `care_fe/apps/`.

The template button implements a subset of host variants using `@base-ui/react/button`,
`class-variance-authority` and the plugin's `cn` helper. CARE's `default` and `primary` actions
use `bg-primary text-primary-foreground`. Preserve keyboard focus, disabled states, icon
alignment and responsive touch target sizes. Use `lucide-react` and label icon-only buttons.
Check supported props before copying a call site that uses the host's compatibility helpers.

## Verify the federated build

- Load the plugin in CARE and verify the remote's stylesheet request and computed styles.
  With `cssCodeSplit: false`, the federation entry can link the combined CSS when loading
  the manifest. Inspect any third-party CSS bundled into that file for unscoped selectors.
- Compare a host component beside the plugin in light and dark mode at desktop and mobile
  widths. Verify fonts, text contrast, spacing and keyboard focus.
- Check each portal while open and after closing. Confirm unrelated host pages and controls
  look the same with the plugin enabled and disabled.
