# Career Master production MongoDB reset runbook

## Approved scope

- Database: MongoDB / MongoDB Atlas.
- Keep all existing users whose roles array contains \`super_admin\`.
- Delete every other user.
- Preserve all documents in: \`subjects\`, \`topics\`, \`cheatsheets\`, \`quiz_sets\`, \`quizzes\`, \`domains\`, and \`categories\`.
- Preserve system configuration collections: \`roles\` and \`settings\`.
- Empty every other collection discovered in the target database.

Before deleting non-admin users, the script retargets preserved course authorship references to the first retained super-admin: \`subjects.createdBy\`, \`topics.createdBy\`, \`cheatsheets.createdBy\`, \`quiz_sets.assignedBy\`, and \`quizzes.createdBy\`. These fields connect course content to user records; deleting their owners without remapping would break references.

The script does not create a super-admin. It stops if no \`super_admin\` account exists. Verify the intended admin account and login before execution.

## Safety controls

The script is dry-run by default. It does not write unless all conditions are met:

- \`NODE_ENV=production\`
- \`ALLOW_PRODUCTION_RESET=CAREER_MASTER_RESET\`
- \`CONFIRM_DATABASE_NAME\` exactly equals the database name in \`MONGODB_URI\`
- command includes \`--execute\`

It rejects local MongoDB hosts. It audits collection counts, retained super-admins, and key course relationships. Before the first database write, it runs \`mongodump\` and checks that the archive exists and is non-empty. Only then does it remap author references and delete data.

## Preparation

1. Put the production application into maintenance mode and stop API instances, cron jobs, and background workers so no writes race the reset.
2. Confirm the exact Atlas cluster and database name. Verify database user permissions.
3. Confirm at least one intended production \`super_admin\` exists and can sign in.
4. Install MongoDB Database Tools and ensure \`mongodump\` is available on PATH.
5. Choose a protected backup destination with sufficient free space. The archive contains personal data; encrypt it and restrict access.
6. Set \`MONGODB_URI\` and \`NODE_ENV=production\` in the backend environment. Never commit secrets.
7. Run the audit and inspect every collection count, super-admin email, and orphan count.

## Audit only

From the \`backend/\` directory:

\`\`\`bash
node scripts/production-reset.js
\`\`\`

This is a read-only dry run.

## Execute the approved reset

Use a secure terminal/secret store. Set the exact database name from the URI:

\`\`\`bash
export NODE_ENV=production
export CONFIRM_DATABASE_NAME="your_exact_database_name"
export ALLOW_PRODUCTION_RESET=CAREER_MASTER_RESET
node scripts/production-reset.js --execute
\`\`\`

The default archive location is the OS temporary directory under \`career-master-backups/\`. For a protected persistent volume, set \`BACKUP_DIR\` before execution.

## Rollback

Prefer restoring to a separate recovery database and validating it first:

\`\`\`bash
mongorestore --uri="$RECOVERY_MONGODB_URI" --archive="/protected/path/backup.archive.gz" --gzip
\`\`\`

Do not restore over production until the incident owner approves. If an in-place restore is required, stop every writer and explicitly review the MongoDB Database Tools \`--drop\` behavior and target database before running it.

## Post-reset checklist

- All seven course collections have exactly the same document counts as before reset.
- Every topic points to an existing subject.
- Every cheatsheet points to an existing topic.
- Every quiz set points to an existing topic and quiz.
- Course author references now point to the retained super-admin.
- At least one super-admin remains.
- \`roles\` and \`settings\` remain present.
- Every non-course operational collection is empty.
- Retained super-admin can log in.
- Admin can list/open/edit course subjects, topics, cheatsheets, quizzes, and quiz sets.
- New student signup works and has no legacy progress.
- Enrollment, topic progress, attempts, certificates, announcements, batches, institutions, and other operational records are empty.
- API health endpoint and frontend production build succeed.
- Test email, OAuth, uploads, and role-protected routes separately.

## Caveats

- \`server.js\` runs default-role initialization on startup; verify permissions after deployment.
- Production startup enables the quiz-attempt retention job. It should have no old records to clean after reset, but verify reporting expectations before re-enabling traffic.
- This codebase uses MongoDB/Mongoose. This work keeps MongoDB and does not migrate to another database engine.
- This reset is not a multi-collection transaction. Maintenance mode and a verified full backup are mandatory.
- The script has not been executed against the live production database in this session.
