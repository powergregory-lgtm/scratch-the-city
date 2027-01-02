# Geography management — stage 036

The founder successfully ran the complete disposable PostgreSQL suite, including
the global-only geography regression, and applied
`supabase/migrations/202701010036_catalogue_geography_management.sql` after a fresh
private backup. The live postflight matched all 41 original table counts and
fingerprints, security/constraint/trigger metadata and prior routine fingerprint.
The new function body matched the deployed fingerprint
`19da71f1f35c0e778aa2892900d4cae8`. Its audit table has RLS, global-only reads
and no client writes. Do not rerun migration 036.

## App workflow

Administration → Manage geography (global administrators only).
- Add a verified country. Open a country to register a region or city.
- Regions are optional. An existing city may be assigned to, moved to another,
  or unmapped from a region in its current country.
- Confirm the exact change and a private reason. Regional authority changes
  immediately on the server; country and independent city grants remain intact.
- View the private audit history. Refresh catalogue data after writes and
  refresh geographic access on return to Administration.
- Existing IDs, city slugs, experiences, memories and achievement history are
  preserved. There is no geography deletion or cross-country relocation.
  Country/region naming corrections and city metadata editing are deferred
  pending a deliberate, audited design. There is no automatic geography
  inference or seeding. Created cities may be visible in the member catalogue
  before any experiences are published.

## Verification

Use `npx tsc --noEmit` and the usual Expo web launch. Test the global
administrator account, an ordinary member and a scoped administrator. Use real,
verified geography rather than creating disposable live countries or cities:
the first release deliberately does not support deletion. Test cancellation,
duplicate prevention, optional regions, assigning an existing city, changing its
region, global-only audit access and immediate regional authority on refreshing
the other account. Existing catalogue, list, memory and community flows should
be unchanged. The database regression ran successfully before deployment; the
app's full TypeScript check and manual live UI checklist remain to be completed.
