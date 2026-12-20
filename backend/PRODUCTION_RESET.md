# Production reset runbook

Script: `backend/scripts/production-reset.js` (libs in `scripts/lib/`). It is never imported by the
app and never runs at server start.

## What is kept / removed

| Kept untouched | Removed |
|---|---|
| `subjects topics cheatsheets quiz_sets quizzes domains categories batches` (course content) | `enrollments subject_join_requests batch_join_requests topic_progress quiz_attempts quiz_attempt_summaries sessions otp_logs subject_certificates announcements institutions` |
| `roles settings` (system config) | every `users` document whose `roles` does not include `super_admin` |
| `users` with `super_admin` role | |
| any collection not listed above (reported as UNCLASSIFIED, never touched) | |

Course author fields (`subjects/topics/quizzes/cheatsheets.createdBy`, `cheatsheets.updatedBy`,
`quiz_sets.assignedBy`) that point at a user being deleted are re-pointed to the oldest active
super-admin (or `--remap-to <email>`). Nothing else in a course document is modified.
All retained super-admins' sessions are cleared, so they must log in again.

## Safety guards

* Dry-run is the default; nothing is written without `--execute`.
* URI comes only from `RESET_MONGODB_URI` (`MONGODB_URI` is ignored on purpose).
* `--target production` refuses localhost URIs and DB names containing dev/test/staging/local/qa.
* `--execute` also needs `--confirm-db <exact db name>`.
* Refuses to run if there is no *active* super-admin, or if course data already has broken
  references (override with `--allow-existing-orphans` after reviewing).
* A `mongodump` archive is created and verified (exists, non-empty, readable by
  `mongorestore --dryRun`, sha256 recorded) **before** any write. Backup failure = abort, nothing deleted.
* Backups go to `~/.career-master-backups` (dir 0700, files 0600) or `$BACKUP_DIR`/`--backup-dir`.
  The URI is passed to `mongodump` through a 0600 temp config file, never argv or logs.
* After the reset the script re-validates: course counts unchanged, operational collections empty,
  super-admins intact, only super-admins left, no new orphans. Failure = non-zero exit + restore hint.

## Procedure

```bash
cd backend

# 1. Rehearse on a restored staging copy first
mongorestore --uri="$STAGING_URI_BASE" --archive=<prod-backup> --gzip --nsFrom='<prod_db>.*' --nsTo='<staging_db>.*'
RESET_MONGODB_URI="$STAGING_URI" node scripts/production-reset.js --target staging
RESET_MONGODB_URI="$STAGING_URI" node scripts/production-reset.js --target staging --execute --confirm-db <staging_db>

# 2. Production: dry run, read the plan, then execute
export RESET_MONGODB_URI='mongodb+srv://…/<prod_db>?…'   # do not paste into shared logs
node scripts/production-reset.js --target production
node scripts/production-reset.js --target production --execute --confirm-db <prod_db>

# Backup only
node scripts/production-reset.js --target production --backup-only
```

Exit codes: 0 ok · 1 error/unsafe target · 2 blocked (no active super-admin) · 3 bad confirm ·
4 backup failed · 5 reset failed midway · 6 post-validation failed · 7 pre-existing orphans.

## Restore

```bash
mongorestore --uri="$RESET_MONGODB_URI" --archive=<file>.archive.gz --gzip --drop --nsInclude="<db>.*"
shasum -a 256 -c <file>.archive.gz.sha256     # integrity check first
```

## Production environment (server refuses to boot otherwise)

`NODE_ENV=production`, `MONGODB_URI` (non-local, no fallback), `JWT_ACCESS_SECRET` and
`JWT_REFRESH_SECRET` (≥32 chars, different, not placeholders — `openssl rand -hex 48`), and
`RESEND_API_KEY` or `SMTP_USER`+`SMTP_PASS`. A failed Mongo connection exits the process.
