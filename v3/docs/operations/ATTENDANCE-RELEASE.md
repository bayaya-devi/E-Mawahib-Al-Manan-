# Attendance register release

## Scope and data

Teacher: `/teacher/attendance`. Student: `/student/absences`.
Administration: existing student file, `Voir les absences` dialog.
No new administration destination, counters, notifications or justification workflow.

`course_sessions.starts_at/ends_at` remain the official planning. The nullable
`attendance_starts_at/attendance_ends_at` store actual teacher-entered hours.
`attendance_records` is the single record source. Existing manually saved records
remain readable using their original session hours, without a historical backfill.

The `save_class_attendance` RPC validates the complete active roster atomically,
serializes requests on the class, matches an unambiguous official session, rejects
shifted ambiguity and overlapping registers, and fixes actual hours at first save.
The database clock in Africa/Casablanca controls the current day and edit window.
Server-projected local dates/hours prevent browser tzdata disagreements; actual
timestamps control the frontend expiry timer. There is no network call per toggle.
The retired `teacher_save_attendance` writer is no longer executable by clients.
Existing guided-session, pedagogy and historical report readers remain in place.

Students read only their own absences. Administration reads authorized histories
without mutation rights. New validated registers never trigger attendance
notifications. Other existing notification mechanisms are unchanged.

## Production gate

1. Use only official project `mdgofogpghlwesaduxrq` for release operations.
2. Run lint, TypeScript, unit/SQL, security and browser checks on the candidate.
3. Run `.github/workflows/isolated-auth-validation.yml` with local Supabase on
   the CI runner. Only fictional data may enter this workflow or its artifacts.
4. Create and verify the protected local backup below. Never send real backup
   data to the public repository, Actions artifacts or a public Preview.
5. Check production migration history, rehearse the exact migration hash locally,
   then apply `202612160001_attendance_register.sql` in its transaction.
6. Verify migration history, RPC grants, RLS, unchanged historical fingerprints,
   and absence of temporary export roles. Integrate the tested release branch.
7. Deploy through the existing Vercel project; verify `/api/version` SHA and
   deployment ID, authenticated read-only pages, public routes and cache headers.

## Local recovery procedure

Dedicated root: `E:\DARALQURAN-SecureBackups\<UTC timestamp>` outside Git.
Retain earlier encrypted archives. Never overwrite them.

```powershell
./scripts/prepare-local-production-backup.ps1 -BackupRoot <new-directory> -SupabaseCli <authorized-cli> -PostgresBin <postgres-bin>
./scripts/create-local-encrypted-backup.ps1 -BackupRoot <new-directory> -KeyDirectory <protected-key-directory>
./scripts/restore-local-production-backup.ps1 -BackupRoot <new-directory> -KeyDirectory <protected-key-directory> -PostgresBin <postgres-bin> -Port 55438 -VerifyMigration ./supabase/migrations/202612160001_attendance_register.sql
```

The preparation script restricts Windows ACLs, exports four schemas
(`public`, `private`, `auth`, `storage`), their data and sequence values, and
downloads real Storage objects. Temporary read-only export roles are revoked in
`finally`. Interrupted table exports can be retried with `-ResumeDataExport`;
all table files are refreshed rather than trusting a partial old manifest.

Archives use AES-256-CBC/PBKDF2 plus a separately keyed HMAC-SHA256 checked before
decryption. Encryption and integrity keys remain separately DPAPI-protected for
the authorized Windows account. Do not disclose keys or copy them to GitHub.

Restoration starts a loopback-only local PostgreSQL instance, restores schema and
rows, checks foreign-key relationships, restores sequence state, and rehearses
the migration. A `restore-verification.json` receipt records the migration SHA256,
verification time and aggregate counts. Historical profile, session, attendance
and financial fingerprints must remain identical through the migration.

Coverage limits: a logical export is not PITR or a physical PostgreSQL snapshot.
Management API table exports are sequential; concurrent production changes can
require a new export if restored relationships fail. Project-level Auth/OAuth,
SMTP, external secrets, edge-function deployment settings and Vercel settings
must be recovered from their separately secured configurations. The restored
Auth tables do not by themselves prove a complete hosted Supabase recovery.
The private Storage object manifest must be checked, including when it is empty.
Local-only backups retain a single-computer risk. Remote backup setup is outside
this attendance delivery and is not claimed operational.

## Rollback

Keep the preceding Vercel production deployment available. If a critical
frontend regression appears, restore its alias with Vercel's existing rollback
mechanism. Do not drop the additive columns or remove attendance histories.
Do not automatically regrant the retired writer: that would reopen the old
validation bypass. A database recovery is a separately controlled incident
operation against an isolated target first, never an automatic production reset.

## Evidence

CI uses production Next.js builds and real isolated Supabase Auth. It captures
the teacher draft/selected/saved/expired states, student history and both ADMIN
dialogs at 320/1920 px in light/dark. It tests actual expiry and server refusal,
read-only administration and the absence of notification events.
The CI baseline performance comparison uses the prior released SHA
`02dc6527a438f1bf7f4c4a398e1b82643c0853f7`, the same fictional database and
loopback CSP instrumentation for both builds. JSON attachments distinguish
desktop from a 360px/4G/CPU-4x laboratory scenario. They are not field Web Vitals.
