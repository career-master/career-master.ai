#!/usr/bin/env node
/**
 * Career Master – production data reset.
 *
 * Keeps: all course content (subjects, topics, cheatsheets, quiz_sets, quizzes,
 *        domains, categories, batches), roles, settings, and super-admin users.
 * Wipes: student/operational data (see OPERATIONAL_COLLECTIONS) and non-super-admin users.
 *
 * DRY-RUN IS THE DEFAULT. Nothing is written unless ALL of these are given:
 *   --execute
 *   --confirm-db <exact database name>
 *   --target production|staging      (production refuses local hosts and dev/test/staging names)
 * A verified mongodump backup is taken first; if it fails, nothing is deleted.
 *
 * The connection string is read ONLY from RESET_MONGODB_URI (never MONGODB_URI, so a
 * stray dev .env cannot be targeted by accident). This script is never imported by the
 * application and never runs at server start.
 *
 *   RESET_MONGODB_URI=... node scripts/production-reset.js --target production
 *   RESET_MONGODB_URI=... node scripts/production-reset.js --target production --execute --confirm-db <name>
 *   RESET_MONGODB_URI=... node scripts/production-reset.js --target production --backup-only
 */
const { MongoClient } = require('mongoose').mongo;
const core = require('./lib/reset-core');
const backup = require('./lib/backup');

function parseArgs(argv) {
  const args = { target: 'production', execute: false, allowLocal: false, backupOnly: false, allowExistingOrphans: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => argv[++i];
    if (a === '--execute') args.execute = true;
    else if (a === '--allow-local') args.allowLocal = true;
    else if (a === '--backup-only') args.backupOnly = true;
    else if (a === '--allow-existing-orphans') args.allowExistingOrphans = true;
    else if (a === '--target') args.target = val();
    else if (a === '--confirm-db') args.confirmDb = val();
    else if (a === '--remap-to') args.remapTo = val();
    else if (a === '--backup-dir') args.backupDir = val();
    else throw new Error(`Unknown argument: ${a}`);
  }
  return args;
}

function printPlan(plan, dbName, log) {
  const { inventory: inv } = plan;
  const row = (n) => `    ${n.padEnd(28)} ${String(inv.counts[n]).padStart(8)}`;
  log(`\nDatabase: ${dbName}`);
  log('\nPRESERVED – course content (untouched):');
  inv.course.forEach((n) => log(row(n)));
  log('\nPRESERVED – system configuration:');
  inv.system.forEach((n) => log(row(n)));
  log('\nPRESERVED – users: super_admin accounts only:');
  plan.superAdmins.admins.forEach((a) => log(`    ${a.email} (${a.status || 'active'})`));
  log(`    -> ${plan.superAdmins.admins.length} super-admin(s) remain, ${plan.usersToDelete} other user(s) will be DELETED`);
  log('\nSCHEDULED FOR DELETION – operational/student data:');
  inv.operational.forEach((n) => log(row(n)));
  if (inv.unclassified.length) {
    log('\nUNCLASSIFIED collections (left untouched – review them manually):');
    inv.unclassified.forEach((n) => log(row(n)));
  }
  log('\nAuthor references to remap to retained super-admin' +
    (plan.remapTarget ? ` (${plan.remapTarget.email})` : '') + ':');
  plan.authorRefsToRemap.forEach((r) => log(`    ${r.collection}.${r.field}`.padEnd(32) + String(r.count).padStart(8)));
  log('\nOrphaned references (before reset; author refs to deleted users are fixed by the remap above):');
  if (!plan.orphansBefore.length) log('    none');
  plan.orphansBefore.forEach((o) =>
    log(`    ${o.collection}.${o.field} -> ${o.references}: ${o.count}`)
  );
}

/**
 * @returns {Promise<number>} exit code
 */
async function run({ argv = process.argv.slice(2), env = process.env, log = console.log, deps = {} } = {}) {
  const createBackup = deps.createBackup || backup.createBackup;
  let client;
  let uri;
  try {
    const args = parseArgs(argv);
    uri = env.RESET_MONGODB_URI;
    if (!uri) throw new Error('Set RESET_MONGODB_URI (production connection string). MONGODB_URI is deliberately ignored.');

    const { dbName, confirmed } = core.assertSafeTarget({
      uri,
      target: args.target,
      confirmDb: args.confirmDb,
      allowLocal: args.allowLocal
    });

    client = new MongoClient(uri, { serverSelectionTimeoutMS: 15000 });
    await client.connect();
    const db = client.db(dbName);
    const plan = await core.buildPlan(db, { remapToEmail: args.remapTo });
    printPlan(plan, dbName, log);

    if (plan.problems.length) {
      plan.problems.forEach((p) => log(`\nBLOCKED: ${p}`));
      return 2;
    }

    if (args.backupOnly) {
      const b = createBackup({ uri, dbName, dir: args.backupDir });
      log(`\nBackup OK: ${b.file} (${b.bytes} bytes)\n${backup.restoreInstructions(b.file, dbName)}`);
      return 0;
    }

    if (!args.execute) {
      log('\nDRY RUN – nothing was changed. Re-run with --execute --confirm-db ' + dbName + ' to apply.');
      return 0;
    }
    if (!confirmed) {
      log(`\nREFUSED: --confirm-db must exactly equal "${dbName}".`);
      return 3;
    }

    const structural = plan.orphansBefore.filter((o) => o.kind === 'structural');
    if (structural.length && !args.allowExistingOrphans) {
      log('\nREFUSED: course data already has broken references (listed above). Fix them, or pass --allow-existing-orphans to accept them as-is.');
      return 7;
    }

    // 1. Backup first. Any failure stops here, before a single write.
    let b;
    try {
      b = createBackup({ uri, dbName, dir: args.backupDir });
    } catch (e) {
      log(`\nBACKUP FAILED – reset aborted, nothing deleted.\n${core.redact(e.message, uri)}`);
      return 4;
    }
    log(`\nBackup verified: ${b.file} (${b.bytes} bytes, sha256 ${b.sha256.slice(0, 12)}…)`);

    // 2. Reset.
    const before = {
      courseCounts: core.courseCounts(plan.inventory),
      superAdminCount: plan.superAdmins.admins.length,
      structuralOrphans: core.structuralOrphanMap(plan.orphansBefore)
    };
    let stats;
    try {
      stats = await core.executeReset(db, plan, (m) => log(`  ${m}`));
    } catch (e) {
      log(`\nRESET FAILED partway: ${core.redact(e.message, uri)}\nRestore with:\n${backup.restoreInstructions(b.file, dbName)}`);
      return 5;
    }

    // 3. Validate.
    const result = await core.validateAfterReset(db, before);
    if (!result.ok) {
      log('\nPOST-RESET VALIDATION FAILED:');
      result.failures.forEach((f) => log(`  - ${f}`));
      log(`Restore with:\n${backup.restoreInstructions(b.file, dbName)}`);
      return 6;
    }
    log(`\nDone. Deleted ${stats.usersDeleted} users; validation passed.\n${backup.restoreInstructions(b.file, dbName)}`);
    return 0;
  } catch (e) {
    log(`\nERROR: ${core.redact(e.message, uri)}`);
    return 1;
  } finally {
    if (client) await client.close();
  }
}

if (require.main === module) {
  run().then((code) => process.exit(code));
}

module.exports = { run, parseArgs };
