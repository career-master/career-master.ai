/**
 * Clear learning content from the current Mongo DB, keep courses (subjects) and catalog.
 *
 * CLEARS: quizzes, quiz_sets, topics, cheatsheets, attempts, summaries,
 *         topic_progress, subject_certificates, subject_join_requests
 *
 * KEEPS:  subjects, domains, categories, users, institutions, batches,
 *         roles, settings, announcements, enrollments, sessions, otp_logs
 *
 * Run from backend/:
 *   node scripts/clear-content-keep-courses.js
 *   node scripts/clear-content-keep-courses.js --yes
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');

const CONTENT_COLLECTIONS = [
  'quizzes',
  'quiz_sets',
  'topics',
  'cheatsheets',
  'quiz_attempts',
  'quiz_attempt_summaries',
  'topic_progress',
  'subject_certificates',
  'subject_join_requests'
];

const KEEP_COLLECTIONS_HINT = [
  'subjects',
  'domains',
  'categories',
  'users',
  'institutions',
  'batches',
  'roles',
  'settings',
  'announcements'
];

async function main() {
  const uri = process.env.MONGO_URI || process.env.MONGODB_URI;
  if (!uri) {
    console.error('Set MONGO_URI or MONGODB_URI in backend/.env');
    process.exit(1);
  }

  const dbNameMatch = uri.match(/\.net\/([^?]+)/);
  const dbName = dbNameMatch ? dbNameMatch[1] : '(unknown)';
  const autoYes = process.argv.includes('--yes');

  console.log(`Database: ${dbName}`);
  console.log('Will CLEAR content collections:', CONTENT_COLLECTIONS.join(', '));
  console.log('Will KEEP (examples):', KEEP_COLLECTIONS_HINT.join(', '));

  if (!autoYes) {
    console.log('\nRe-run with --yes to execute.');
    process.exit(0);
  }

  await mongoose.connect(uri);
  const db = mongoose.connection.db;

  console.log('\nBefore:');
  for (const name of CONTENT_COLLECTIONS) {
    try {
      const n = await db.collection(name).countDocuments();
      console.log(`  ${name}: ${n}`);
    } catch {
      console.log(`  ${name}: (missing)`);
    }
  }

  let subjectsBefore = 0;
  try {
    subjectsBefore = await db.collection('subjects').countDocuments();
  } catch {
    /* ignore */
  }
  console.log(`  subjects (kept): ${subjectsBefore}`);

  console.log('\nClearing…');
  for (const name of CONTENT_COLLECTIONS) {
    try {
      const result = await db.collection(name).deleteMany({});
      console.log(`  cleared ${name}: deleted ${result.deletedCount}`);
    } catch (err) {
      console.log(`  skip ${name}: ${err.message}`);
    }
  }

  const subjectsAfter = await db.collection('subjects').countDocuments();
  console.log(`\nsubjects after: ${subjectsAfter} (unchanged expected)`);

  console.log('\nAfter content counts:');
  for (const name of CONTENT_COLLECTIONS) {
    const n = await db.collection(name).countDocuments();
    console.log(`  ${name}: ${n}`);
  }

  await mongoose.disconnect();
  console.log('\nDone. Courses/subjects kept; content emptied.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
