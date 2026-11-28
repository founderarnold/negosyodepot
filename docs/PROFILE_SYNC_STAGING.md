# User-controlled FLAME PH profile sync

## Safety boundary

NegosyoDepot reads only the six approved FLAME PH projections: display name, verified email claim, membership status, membership tier, chapter, and organization identity. The stable FLAME PH subject—not email—is the person key. A stable organization ID—not a name—is the organization key. FLAME PH-owned values are read-only in NegosyoDepot and no fulfillment/application/operations field is overwritten.

The live provider is intentionally unavailable until FLAME PH exposes the approved server-side profile interface and the Prompt 3 SSO gate passes. Local or isolated preview environments may use the clearly labeled synthetic provider. Direct browser access to another Supabase project and permanent cross-project service keys are prohibited.

## Server contract

- `GET /api/profile-sync` requires a valid NegosyoDepot session and stable identity link. It returns source/current/proposed values, allowed visibility choices, purpose, consent version, source version, and last privacy-safe run result.
- `POST /api/profile-sync` accepts `action: sync` with explicit consent, the exact consent version, 16–100 character idempotency key, and selected field/visibility/current-version tuples.
- `POST /api/profile-sync` with `action: withdraw` revokes future sync and unpublishes eligible projections. It retains required audit and business records.
- Responses never claim success unless `confirmed: true` follows committed database operations. Duplicate idempotency keys return the original run metadata. A stale destination version creates a conflict and is not overwritten.

Errors include `sign_in_or_identity_link_required` (401), `invalid_origin` (403), `consent_version_changed` (409), `explicit_consent_required` (428), `profile_sync_disabled` (503), and `flame_profile_interface_not_approved` (503).

## Environment names

No secret values belong in source control. Staging uses `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SSO_SECRET_NEGOSYODEPOT`, `PROFILE_SYNC_ENABLED`, `PROFILE_SYNC_PROVIDER`, and `PROFILE_SYNC_ALLOW_SYNTHETIC`. The last variable is allowed only in isolated synthetic staging.

## User states and retention

The screen covers loading, no authorized fields, partial conflict, server error, authorization expiry, offline, successful confirmation, repeat sync, consent withdrawal, and unpublishing. Raw source values are not stored in audit events. Sync runs retain field names, versions, counts, status, retry metadata, and correlation IDs for accountability.

## Verification

Run `npm run test:profile-sync`, `npm run test:profile-sync-api-local`, and `npm run test:db-local`. These cover field/scope validation, consent timing, responsive accessibility, no premature success, offline/authorization states, server authorization, idempotency, conflict protection, withdrawal, RLS isolation, and duplicate-event rejection.
