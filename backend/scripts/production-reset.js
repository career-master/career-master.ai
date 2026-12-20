#!/usr/bin/env node
'use strict';
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const mongoose = require('mongoose');

const COURSE = ['subjects', 'topics', 'cheatsheets', 'quiz_sets', 'quizzes', 'domains', 'categories'];
const SYSTEM = new Set(['roles', 'settings', 'batches']);
const AUTHOR_FIELDS = [
  ['subjects', 'createdBy'], ['topics', 'createdBy'],
  ['cheatsheets', 'createdBy'], ['quiz_sets', 'assignedBy'],
  ['quizzes', 'createdBy'],
];
const ADMIN_ROLE = 'super_admin';

function dbNameFromUri(uri) {
  const url = new URL(uri);
  return decodeURIComponent(url.pathname.replace(/^\/+/, '').split('/')[0] || '');
}
function assertSafeTarget(uri, dbName) {
  if (process.env.NODE_ENV !== 'production') throw new Error('NODE_ENV must be production.');
  if (!/^mongodb(\+srv)?:\/\//i.test(uri || '')) throw new Error('A valid MONGODB_URI is required.');
  if (['localhost', '127.0.0.1', '::1'].includes(new URL(uri).hostname.toLowerCase())) {
    throw new Error('Refusing to reset a local MongoDB host.');
  }
  if (!dbName || process.env.CONFIRM_DATABASE_NAME !== dbName) {
    throw new Error('CONFIRM_DATABASE_NAME must exactly match the database name in MONGODB_URI.');
  }
  if (process.env.ALLOW_PRODUCTION_RESET !== 'CAREER_MASTER_RESET') {
    throw new Error('Set ALLOW_PRODUCTION_RESET=CAREER_MASTER_RESET to authorize the reset.');
  }
}
async function collectionCounts(db) {
  const names = (await db.listCollections({}, { nameOnly: true }).toArray())
    .map((x) => x.name).filter((x) => !x.startsWith('system.'));
  const counts = {};
  for (const name of names) counts[name] = await db.collection(name).countDocuments({});
  return counts;
}
async function orphanCounts(db) {
  const checks = [
    ['topics_without_subject', 'topics', 'subjectId', 'subjects'],
    ['cheatsheets_without_topic', 'cheatsheets', 'topicId', 'topics'],
    ['quiz_sets_without_topic', 'quiz_sets', 'topicId', 'topics'],
    ['quiz_sets_without_quiz', 'quiz_sets', 'quizId', 'quizzes'],
  ];
  const out = {};
  for (const [label, source, field, target] of checks) {
    const ids = await db.collection(target).distinct('_id');
    out[label] = await db.collection(source).countDocuments({ [field]: { $nin: ids } });
  }
  return out;
}
function createBackup(uri, dbName) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const root = process.env.BACKUP_DIR || path.join(os.tmpdir(), 'career-master-backups');
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const archive = path.join(root, dbName + '-' + stamp + '.archive.gz');
  execFileSync('mongodump', ['--uri', uri, '--archive', archive, '--gzip'], {
    stdio: 'inherit', windowsHide: true,
  });
  const stat = fs.statSync(archive);
  if (!stat.isFile() || stat.size < 1) throw new Error('Backup archive missing or empty; no database writes were made.');
  return { archivePath: archive, bytes: stat.size };
}
async function remapAuthors(db, adminId) {
  const remapped = {};
  for (const [collectionName, field] of AUTHOR_FIELDS) {
    const result = await db.collection(collectionName).updateMany(
      { [field]: { $ne: adminId } }, { $set: { [field]: adminId } },
    );
    remapped[collectionName + '.' + field] = result.modifiedCount;
  }
  return remapped;
}
async function main() {
  const execute = process.argv.includes('--execute');
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is required.');
  const dbName = dbNameFromUri(uri);
  if (execute) assertSafeTarget(uri, dbName);

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 30000, maxPoolSize: 2 });
  try {
    const db = mongoose.connection.db;
    const before = await collectionCounts(db);
    const admins = await db.collection('users').find(
      { roles: ADMIN_ROLE }, { projection: { _id: 1, email: 1 } },
    ).toArray();
    const coursesBefore = Object.fromEntries(COURSE.map((n) => [n, before[n] || 0]));
    const orphans = await orphanCounts(db);
    const report = {
      mode: execute ? 'EXECUTE' : 'DRY_RUN',
      database: dbName,
      collectionCounts: before,
      courseCountsToPreserve: coursesBefore,
      superAdminsToPreserve: admins.map((u) => ({ id: String(u._id), email: u.email })),
      courseRelationshipOrphans: orphans,
      nonCourseCollectionsToEmpty: Object.keys(before).filter(
        (n) => !COURSE.includes(n) && !SYSTEM.has(n) && n !== 'users',
      ),
    };
    console.log(JSON.stringify(report, null, 2));
    if (!execute) {
      console.log('Dry run only. No documents changed.');
      return;
    }
    if (admins.length === 0) throw new Error('No super_admin found. Create and verify one before reset.');
    if (Object.values(orphans).some((n) => n > 0)) {
      throw new Error('Course graph contains orphan references. Resolve these before reset.');
    }

    const backup = createBackup(uri, dbName);
    console.log('Verified backup: ' + backup.archivePath + ' (' + backup.bytes + ' bytes)');
    const authorRemaps = await remapAuthors(db, admins[0]._id);

    const deleted = {};
    for (const name of Object.keys(before)) {
      if (COURSE.includes(name) || SYSTEM.has(name) || name === 'users') continue;
      deleted[name] = (await db.collection(name).deleteMany({})).deletedCount;
    }
    const deletedUsers = (await db.collection('users').deleteMany({
      roles: { $nin: [ADMIN_ROLE] },
    })).deletedCount;

    const after = await collectionCounts(db);
    const coursesAfter = Object.fromEntries(COURSE.map((n) => [n, after[n] || 0]));
    const changed = COURSE.filter((n) => coursesBefore[n] !== coursesAfter[n]);
    const remainingAdmins = await db.collection('users').countDocuments({ roles: ADMIN_ROLE });
    const afterOrphans = await orphanCounts(db);
    console.log(JSON.stringify({
      backup, deletedNonCourseDocuments: deleted, deletedNonSuperAdminUsers: deletedUsers,
      remainingSuperAdmins: remainingAdmins, remappedCourseAuthors: authorRemaps,
      courseCountsBefore: coursesBefore, courseCountsAfter: coursesAfter,
      changedCourseCounts: changed, courseRelationshipOrphansAfter: afterOrphans,
    }, null, 2));
    if (changed.length || remainingAdmins < 1 || Object.values(afterOrphans).some((n) => n > 0)) {
      throw new Error('Post-reset validation failed. Stop deployment and restore from backup.');
    }
    console.log('Reset completed; course preservation checks passed.');
  } finally {
    await mongoose.disconnect();
  }
}
main().catch((error) => {
  console.error('Production reset stopped: ' + error.message);
  process.exitCode = 1;
});
