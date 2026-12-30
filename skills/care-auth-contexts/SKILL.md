---
name: care-auth-contexts
description: Choose CARE staff JWT or patient OTP credentials, match each to a plugin route, and scope backend permissions and querysets. Use when a plugin works in the patient portal or handles private records.
---

# CARE Auth Contexts

| | Staff | Patient portal |
| --- | --- | --- |
| Login | Username and password, optional MFA | Phone number and OTP |
| Token in local storage | `care_access_token` (raw JWT string) | `care_patient_token` (JSON object with a `token` string) |
| JWT type | Standard access token | `patient_login` |
| Route area | Signed-in `_app` | `_patient` and shared routes such as `/patient/home` |
| Identity | A `User` with roles and permissions | A phone number that may correspond to several patients |
| Access | Check the relevant resource and action | Scope private data to the authenticated number |

For external services, token brokering and webhooks, see `care-third-party-services`.

## Choose the session in the UI

The host sets `window.AuthUserContext` in `care_fe/src/index.tsx`. The shared provider in
`src/Providers/AuthUserProvider.tsx` wraps staff, patient and signed-out routes. It exposes
`user`, `isUserLoading`, `signOut`, `patientLogin` and `patientToken`, among other fields.
In a component rendered by the host, read it with `React.useContext(window.AuthUserContext)`.
The standalone preview does not supply this provider.

- Wait for staff lookup to finish. A resolved staff `user` takes precedence over a patient
  token. A stored value alone does not prove a session is active. The host checks patient
  token expiry in `src/Utils/patientToken.ts` and applies route guards in `src/lib/router/auth.ts`.
- `GlobalMount` is present even during loading and on public pages. Gate staff-only UI **and
  queries** on a resolved staff user. Enforce access on the server independently.
- Manifest `routes` are attached to the staff layout. For patient UI, use
  [PatientPortalHomeSections or PatientPortalAppointmentActions](../care-extension-points/SKILL.md#patient-portal-and-appointments).
  Use the selected record from the slot and OTP-scoped responses. A patient login does not
  provide a staff `User`.
- Give private queries distinct keys by plugin, session type, account or selected patient,
  and relevant filters. Clear private results on identity changes. Keep bearer tokens out
  of query keys, URLs and logs.

## Match routes to credentials

The generated plugin has a staff `/config/` endpoint. For a feature with two audiences, add
a separate `otp/` route for each operation available to patients. For example, register these
viewsets on the plugin's router in `urls.py` under `/api/care_connect/`.

```python
router.register("sessions", TeleSessionViewSet, basename="tele-session")
router.register("otp/sessions", OTPTeleSessionViewSet, basename="otp-tele-session")
```

The template's `request` helper in `src/utils/api.ts` reads the matching credential at request
time. Use explicit endpoints so the caller chooses the intended scope even when both keys
are present. The following methods assume both session viewsets have been implemented.

```ts
const sessions = {
  forStaff: (booking: string, facility: string) =>
    request("/sessions/", "GET", undefined, { booking, facility }),
  forPatient: (booking: string) =>
    request("/otp/sessions/", "GET", undefined, { booking }),
};
```

Send `Authorization: Bearer <token>` only to the configured CARE API. Never substitute the
other session's token on a missing credential, 401 or 403. The `facility` parameter here is
part of this example's **staff sessions** API. Check each endpoint's own contract. For
instance, core's OTP `get_slots_for_day` accepts a facility to find public slots.

## Backend OTP viewsets

Follow `care/emr/api/otp_viewsets/slot.py` inside the backend checkout. The two classes in
`config/patient_otp_authentication.py` validate the token and require an alternative login with
a phone number. Always restrict the base queryset using `request.user.phone_number` before
applying optional filters. DRF uses that queryset for both list and detail lookups.

This example assumes a plugin `TeleSession` model with a foreign key to `TokenBooking`,
an external UUID and soft deletion, and a patient-safe serializer with an explicit field list.

```python
from django_filters import FilterSet, UUIDFilter
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework import mixins
from rest_framework.viewsets import GenericViewSet

from config.patient_otp_authentication import (
    JWTTokenPatientAuthentication,
    OTPAuthenticatedPermission,
)
from care_connect.models import TeleSession
from care_connect.serializers import OTPTeleSessionSerializer


class OTPSessionFilters(FilterSet):
    booking = UUIDFilter(field_name="booking__external_id")


class OTPTeleSessionViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, GenericViewSet):
    authentication_classes = [JWTTokenPatientAuthentication]
    permission_classes = [OTPAuthenticatedPermission]
    serializer_class = OTPTeleSessionSerializer
    lookup_field = "external_id"
    filter_backends = [DjangoFilterBackend]
    filterset_class = OTPSessionFilters

    def get_queryset(self):
        return TeleSession.objects.filter(
            booking__patient__phone_number=self.request.user.phone_number,
            booking__patient__deleted=False,
            booking__deleted=False,
            deleted=False,
        )
```

A booking UUID can only narrow that scope. Use `self.get_object()` for detail actions and
check each operation separately, including join windows and participant eligibility. Expose
only the fields required for the patient flow. Keep administrative actions on staff endpoints.

## Staff queryset scoping

Use the host's staff authentication and permission defaults. A facility UUID supplied by the
caller is a filter, never an authorization grant. In this example only participants can list
their own sessions without a facility. A facility-scoped lookup requires a booking UUID and
access to its specific scheduling resource, as in CARE's `TokenBookingViewSet.authorize_retrieve`.

```python
from rest_framework.exceptions import PermissionDenied, ValidationError

from care.emr.models.scheduling import TokenBooking
from care.security.authorization import AuthorizationController
from care.utils.shortcuts import get_object_or_404


# Inside TeleSessionViewSet
def get_queryset(self):
    qs = TeleSession.objects.filter(
        deleted=False, booking__deleted=False, booking__patient__deleted=False
    )
    user = self.request.user
    facility_id = self.request.query_params.get("facility")
    if not facility_id:
        return qs.filter(participants__user=user).distinct()
    booking_id = self.request.query_params.get("booking")
    if not booking_id:
        raise ValidationError({"booking": "Required for facility lookups."})
    booking = get_object_or_404(
        TokenBooking,
        external_id=booking_id,
        token_slot__resource__facility__external_id=facility_id,
        patient__deleted=False,
    )
    if not AuthorizationController.call("can_list_booking", booking.token_slot.resource, user):
        raise PermissionDenied()
    return qs.filter(booking=booking)
```

This illustrates a booking-level read policy. Apply stricter plugin permissions for private
content. Authorize writes, invitations and room entry separately. For broader lists, inspect
`authorize_booking_list` in `care/emr/api/viewsets/scheduling/booking.py` to preserve the
organization and resource filters.

## Verification

- Test signed-out, staff, OTP, expired-session and both-keys-present cases. Switch accounts
  and verify that previous records disappear.
- Use two patient profiles sharing one phone and another profile on a different number.
  Confirm the third profile's records are inaccessible via list, detail and action URLs.
- Test staff access with a permitted resource, an unauthorized resource and a mismatched
  facility. Verify that a denied permission never widens the queryset.
- For patient booking, use a discoverable facility, practitioner and valid public schedule.
  `get_slots_for_day` filters on `schedule__is_public=True`. After booking, check the
  appointment detail at `/patient/visits/<appointmentId>` with and without an encounter.
