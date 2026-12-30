---
name: care-extension-points
description: The catalog of care_fe plugin extension points (SupportedPluginComponents), where each one renders in the host, how to choose one, the component-override mechanism, and how to report unsupported UI requirements without changing core. Use when deciding where plugin UI attaches or when the available host surfaces do not fit.
---

# CARE Frontend Extension Points

An extension point is a named slot in `care_fe` where any plugin can inject a component.
When core renders `<PLUGIN_Component __name="X" {...props} />`, each loaded plugin declaring
`components.X` in its manifest renders inside its own error boundary. The host also passes
`__meta` from the plugin configuration.

**Use existing extension points only.** The `care` and `care_fe` checkouts are read-only during
plugin development. A missing hook is a scaffold blocker, not permission to edit core.

## Catalog

Snapshot checked against care_fe `b88e9ff9`. Paths below are relative to `care_fe/src/`.
For each integration, verify both the type in `pluginTypes.ts` (`SupportedPluginComponents`)
and its render sites in your checkout. For example, from the workspace root run

```bash
git -C care_fe grep -n 'PatientPortalAppointmentActions' -- src/pluginTypes.ts
git -C care_fe grep -n '__name="PatientPortalAppointmentActions"' -- src
```

### Patient portal and appointments

| Name | Props | Renders in |
| --- | --- | --- |
| `PatientPortalHomeSections` | `patient: PublicPatientRead` | `pages/Patient/index.tsx`, after a patient is selected |
| `PatientPortalAppointmentActions` | `appointment: PublicAppointment` | `pages/Patient/appointment.tsx`, at `/patient/visits/<appointmentId>` |

The staff appointment quick-actions component is not a plugin slot. Do not infer a slot
from the name of a local component. Check the host's actual render site and props.

### Patient

| Name | Props | Renders in |
| --- | --- | --- |
| `PatientHomeActions` | `patient: PatientRead`, `facilityId?`, `className?` | `components/Patient/PatientProfile.tsx` |
| `PatientHomeQuickActions` | same as above | `pages/Patient/PatientHome.tsx` |
| `PatientInfoCardActions` | `facilityId`, `patient`, `className?` | `pages/Patient/PatientHome.tsx` |
| `PatientSearchActions` | `facilityId`, `className?` | `components/Patient/PatientIndex.tsx` |
| `PatientRegistrationForm` | `form: UseFormReturn`, `facilityId?`, `patientId?`, `submitForm?` | `components/Patient/PatientRegistration.tsx` |
| `PatientDetailsTabDemographyGeneralInfo` | `facilityId`, `patientId`, `patientData` | `components/Patient/PatientDetailsTab/Demography.tsx` |

### Encounter

| Name | Props | Renders in |
| --- | --- | --- |
| `EncounterActions` | `encounter: EncounterRead`, `className?` | `components/Encounter/EncounterCommandDialog.tsx`, `pages/Encounters/tabs/overview/summary-panel-actions.tab.tsx` |
| `EncounterOverviewTop` | `encounter`, `patientId`, `encounterId` | `pages/Encounters/tabs/overview.tsx`, `components/Workspace/WorkspaceWidget.tsx` |
| `PatientInfoCardQuickActions` | `encounter`, `className?` | `pages/Encounters/EncounterShow.tsx` |
| `PatientInfoCardMarkAsComplete` | `encounter` | `pages/Encounters/MarkEncounterAsCompletedDialog.tsx` |
| `NoteMessageInput` | `message`, `setMessage` | `components/Notes/NoteThreadConversation.tsx` |

### Facility, orders, billing, labs

| Name | Props | Renders in |
| --- | --- | --- |
| `FacilityHomeActions` | `facility: FacilityRead`, `className?` | `components/Facility/FacilityHomeActions.tsx` |
| `SupplyDeliveryFormActions` | `facilityId`, `deliveryOrderId`, `form` | `.../externalSupply/deliveryOrder/AddSupplyDeliveryForm.tsx` |
| `DeliveryOrderActions` | `facilityId`, `locationId` | `.../externalSupply/deliveryOrder/DeliveryOrderList.tsx` |
| `InvoiceRecordPaymentOptions` | `facilityId`, `invoice: InvoiceRead` | `pages/Facility/billing/invoice/InvoiceShow.tsx` |
| `ServiceRequestAction` | `serviceRequestId` | `.../serviceRequests/components/DiagnosticReportItem.tsx`, `CreateDiagnosticReportForm.tsx` |
| `DiagnosticReportOverride` | observation definitions + change handlers | `.../serviceRequests/components/DiagnosticReportItem.tsx` |

### Global / misc

| Name | Props | Renders in |
| --- | --- | --- |
| `GlobalMount` | no props | `routes/__root.tsx`, including public and loading states |
| `Scribe` | `actions`, `invoke` | `components/QuestionnaireV2/fill/FillPageBody.tsx` |
| `UserProfileSections` | `user`, `isOwnProfile`, `className?` | `components/Users/UserSummary.tsx` |
| `DoctorConnectButtons` | `user: UserReadMinimal` | Declared in types only. No render site found in this snapshot |

### Other manifest surfaces

| Manifest key | What it gives you |
| --- | --- |
| `routes` | Staff pages under `_app`. Core paths take precedence in `lib/router/pluginRoutes.tsx` |
| `navItems` / `userNavItems` / `adminNavItems` / `billingNavItems` / `facilitySettingsNavItems` | Sidebar links |
| `hiddenNavItems` | Hides matching link IDs. Does not restrict access to the URLs |
| `organizationTabs` | Extra tabs on organization pages |
| `encounterTabs` / `encounterFileTabs` | Extra encounter tabs |
| `encounterWidgets` | Configurable workspace widgets. Supply `component` and `configSchema` |
| `registeredQuestionGroups` | Groups of child questions for the questionnaire registry |
| `devices` | Device icon, configuration form, page card and encounter overview |
| `overrides` | Conditionally replace a registered core component |

## Choosing

Start with the plugin type in the brief. Check these interfaces in the current host.

- **Questionnaire Plugins** use `manifest.registeredQuestionGroups`. Supply the group type
  with its full plugin slug (e.g. `care_dental_fe.chart`), subjects, child schema, builder
  and fill component. CARE manages the child answers. See `src/components/QuestionnaireV2/groups/registry.ts`.
- **Workspaces & Widgets** use `manifest.encounterWidgets`. Supply a local key such as `vitals`
  with a `component` and `configSchema`. The host prefixes the key with the plugin slug in
  `src/hooks/useCareAppEncounterWidgets.ts`.
- **Integration Plugins** can run entirely on the backend. For a user-facing action, choose
  the slot where the user needs it and verify the relevant [auth context](../care-auth-contexts/SKILL.md).

For additional UI, choose the closest fit.

1. **Does it need a dedicated staff page?** → `routes` + a nav item.
2. **Does it belong next to an existing object?** → find that object's page in the table above.
3. **Is it global/ambient?** → `GlobalMount`; explicitly gate session-specific UI.
4. **Does it need to *replace* core UI rather than sit beside it?** → `overrides`.
5. **None of the above?** → report the blocker below and defer the affected feature.

## Overrides

Prefer a slot when one exists. To wrap a component without a suitable slot, check that it
has a supported named PascalCase export in a TSX file. See `plugins/autoRegisterComponents.ts`
in the host checkout. A private function in a page cannot be targeted this way.

The host's `vite.config.mts` reads `REACT_MFE_REGISTERED_COMPONENTS` at build time. Pass the
comma-separated component keys in the **host process environment** alongside the settings
from bootstrap. An empty or unset list registers none. Preserve any keys required by other
plugins. Restart the host dev server or rebuild after changing it.

For example, `pages/Patient/appointment.tsx` exports `PatientAppointment`. Use
`REACT_MFE_REGISTERED_COMPONENTS=PatientAppointment` for a deployment that needs to wrap
the detail page. For an extra action on that page, use `PatientPortalAppointmentActions`
directly and skip the override.

```tsx
// src/manifest.tsx
import { lazy } from "react";

const overrides = [
  {
    component: "PatientAppointment",
    replacement: lazy(() => import("./components/AppointmentWrapper")),
    condition: {
      custom: ({ route }: { route?: string }) => !!route?.startsWith("/patient/visits/"),
    },
    priority: 10,
  },
];
// Include `overrides` in the default manifest export.
```

```tsx
// src/components/AppointmentWrapper.tsx
import type { ComponentType } from "react";

type Props = { appointmentId: string };

export default function AppointmentWrapper({
  __base: Base,
  ...props
}: Props & { __base: ComponentType<Props> }) {
  // Add plugin UI alongside Base and keep the original props intact.
  return <Base {...props} />;
}
```

`PluginEngine` registers overrides and cleans them up on unmount. The highest-priority
matching replacement receives the original component as `__base` from
`lib/override/register.ts`. Render it directly to avoid recursion. Test both a matching and
a non-matching route. Route conditions control presentation only.

## Implementing an existing extension point

Mirror the relevant host props locally in the plugin. For the appointment detail page,
register this component in the default manifest. Slots work independently of the override
allowlist.

```tsx
const components = {
  PatientPortalAppointmentActions: lazy(() => import("./components/PatientPortalAppointmentActions")),
};
```

A plugin that only needs the booking ID can type its props as
`{ appointment: { id: string } }`. The `GlobalMount` slot supplies no domain props and
renders outside the area-specific providers. Use the shared auth context to gate
session-specific behavior. See [auth contexts](../care-auth-contexts/SKILL.md).

## When no supported surface fits

1. Inspect the checked-out host's manifest contract, registered overrides, and relevant staff/patient
   render sites read-only. Record the checkout commit and the missing props or render location.
2. File an issue on [`ohcnetwork/care_scaffold`](https://github.com/ohcnetwork/care_scaffold/issues)
   with the intended plugin behavior, the inspected paths, reproduction evidence, and the supported
   alternatives considered. If issue creation is unavailable, preserve an issue draft and report
   the blocker.
3. Use an existing supported surface if it meets the requirement; otherwise defer the affected
   feature and continue independent plugin work. A scaffold PR may correct template guidance or
   setup, but must not include a core patch as part of plugin development.

Do not add an extension point, edit core types, patch a render site, or open a core PR from this
workflow. The read-only boundary applies even to generic changes and bug fixes.

## Sanity check

The plugin work must leave `care` and `care_fe` unchanged. Verify their status against the starting
state; do not revert pre-existing user changes. All new UI implementation belongs in the plugin's
own repository.
