const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const mongoose = require('mongoose');

const { run } = require('../scripts/production-reset');
const core = require('../scripts/lib/reset-core');
const backup = require('../scripts/lib/backup');

// Throwaway DB on a local MongoDB only. Never point this at real data.
const BASE = process.env.MONGO_TEST_URL || 'mongodb://127.0.0.1:27017';
const DB_NAME = `cm_test_reset_${process.pid}_${Date.now()}`;
const URI = `${BASE}/${DB_NAME}`;
const { ObjectId } = mongoose.Types;

let conn;
let db;

const ids = {
  admin1: new ObjectId(),
  admin2: new ObjectId(), // multi-role super admin
  teacher: new ObjectId(), // content_admin who authored course content (will be deleted)
  student: new ObjectId(),
  subject: new ObjectId(),
  topic: new ObjectId(),
  subTopic: new ObjectId(),
  quiz: new ObjectId(),
  quizSet: new ObjectId(),
  sheet: new ObjectId()
};

const COURSE = core.COURSE_COLLECTIONS.concat(core.SYSTEM_COLLECTIONS);

async function seed() {
  await db.dropDatabase();
  await db.collection('users').insertMany([
    { _id: ids.admin1, email: 'a1@x.com', roles: ['super_admin'], status: 'active', createdAt: new Date(1) },
    { _id: ids.admin2, email: 'a2@x.com', roles: ['student', 'super_admin'], status: 'active', createdAt: new Date(2) },
    { _id: ids.teacher, email: 't@x.com', roles: ['content_admin'], status: 'active', createdAt: new Date(3) },
    { _id: ids.student, email: 's@x.com', roles: ['student'], status: 'active', createdAt: new Date(4) }
  ]);
  await db.collection('subjects').insertOne({
    _id: ids.subject, title: 'Java', description: 'd', thumbnail: 'https://img/x.png', isActive: true,
    domain: 'TECH', category: 'Prog', batches: ['B1'], createdBy: ids.teacher
  });
  await db.collection('topics').insertMany([
    { _id: ids.topic, subjectId: ids.subject, title: 'Basics', order: 1, parentTopicId: null, prerequisites: [], createdBy: ids.teacher },
    { _id: ids.subTopic, subjectId: ids.subject, title: 'Vars', order: 2, parentTopicId: ids.topic, prerequisites: [ids.topic], createdBy: ids.admin1 }
  ]);
  await db.collection('quizzes').insertOne({
    _id: ids.quiz, title: 'Q1', batches: ['B1'], createdBy: ids.student,
    questions: [{ questionText: 'q?', imageUrl: 'https://img/q.png', options: [{ text: 'a', isCorrect: true }] }]
  });
  await db.collection('quiz_sets').insertOne({ _id: ids.quizSet, topicId: ids.topic, quizId: ids.quiz, assignedBy: ids.teacher });
  await db.collection('cheatsheets').insertOne({
    _id: ids.sheet, topicId: ids.topic, content: '<p>hi</p>', createdBy: ids.teacher, updatedBy: ids.student
  });
  await db.collection('domains').insertOne({ name: 'TECH' });
  await db.collection('categories').insertOne({ name: 'Prog' });
  await db.collection('batches').insertOne({ code: 'B1', name: 'Batch 1' });
  await db.collection('roles').insertOne({ name: 'super_admin', permissions: ['x'] });
  await db.collection('settings').insertOne({ profileCompletionEnforced: true });
  for (const n of core.OPERATIONAL_COLLECTIONS) {
    await db.collection(n).insertMany([{ userId: ids.student, n: 1 }, { userId: ids.teacher, n: 2 }]);
  }
  await db.collection('mystery_new_collection').insertOne({ keep: true });
}

const snapshot = async () => {
  const out = {};
  for (const n of COURSE) out[n] = await db.collection(n).find({}).sort({ _id: 1 }).toArray();
  return out;
};

const quietRun = async (argv, deps, env = { RESET_MONGODB_URI: URI }) => {
  const lines = [];
  const code = await run({ argv, env, log: (m) => lines.push(String(m)), deps });
  return { code, out: lines.join('\n') };
};

const okBackup = () => ({ file: '/fake/backup.archive.gz', bytes: 10, sha256: 'a'.repeat(64), dbName: DB_NAME });
const EXEC = ['--target', 'staging', '--allow-local', '--execute', '--confirm-db', DB_NAME];

describe('production-reset', () => {
  before(async () => {
    conn = await mongoose.createConnection(URI).asPromise();
    db = conn.db;
  });
  after(async () => {
    await db.dropDatabase();
    await conn.close();
  });
  beforeEach(seed);

  it('is a dry run by default and changes nothing', async () => {
    const before = await snapshot();
    const usersBefore = await db.collection('users').countDocuments();
    let backupCalled = false;
    const { code, out } = await quietRun(['--target', 'staging', '--allow-local'], {
      createBackup: () => { backupCalled = true; return okBackup(); }
    });
    assert.equal(code, 0);
    assert.match(out, /DRY RUN/);
    assert.match(out, /PRESERVED – course content/);
    assert.match(out, /SCHEDULED FOR DELETION/);
    assert.match(out, /2 super-admin\(s\) remain, 2 other user\(s\) will be DELETED/);
    assert.match(out, /mystery_new_collection/); // unclassified is reported
    assert.equal(backupCalled, false);
    assert.deepEqual(await snapshot(), before);
    assert.equal(await db.collection('users').countDocuments(), usersBefore);
    assert.equal(await db.collection('enrollments').countDocuments(), 2);
  });

  it('refuses --execute without the exact --confirm-db', async () => {
    const argv = ['--target', 'staging', '--allow-local', '--execute', '--confirm-db', 'wrong'];
    const { code } = await quietRun(argv, { createBackup: okBackup });
    assert.equal(code, 3);
    assert.equal(await db.collection('users').countDocuments(), 4);
  });

  it('refuses a production target that is local or dev/test-named', async () => {
    const r1 = await quietRun(['--target', 'production', '--execute', '--confirm-db', DB_NAME], { createBackup: okBackup });
    assert.equal(r1.code, 1);
    assert.match(r1.out, /local host/);
    assert.throws(
      () => core.assertSafeTarget({ uri: 'mongodb+srv://u:p@c.mongodb.net/careermaster_staging', target: 'production' }),
      /staging/
    );
    assert.throws(
      () => core.assertSafeTarget({ uri: 'mongodb+srv://u:p@c.mongodb.net/', target: 'production' }),
      /database name/
    );
    assert.doesNotThrow(() =>
      core.assertSafeTarget({ uri: 'mongodb+srv://u:p@c.mongodb.net/careermaster?x=1', target: 'production' })
    );
    assert.equal(await db.collection('users').countDocuments(), 4);
  });

  it('requires RESET_MONGODB_URI and ignores MONGODB_URI', async () => {
    const { code, out } = await quietRun(['--target', 'staging'], {}, { MONGODB_URI: URI });
    assert.equal(code, 1);
    assert.match(out, /RESET_MONGODB_URI/);
  });

  it('stops without deleting anything when the backup fails', async () => {
    const before = await snapshot();
    const { code, out } = await quietRun(EXEC, {
      createBackup: () => { throw new Error('mongodump failed (exit 1) for mongodb://u:secretpw@h/db'); }
    });
    assert.equal(code, 4);
    assert.match(out, /BACKUP FAILED/);
    assert.doesNotMatch(out, /secretpw/);
    assert.deepEqual(await snapshot(), before);
    assert.equal(await db.collection('users').countDocuments(), 4);
    assert.equal(await db.collection('sessions').countDocuments(), 2);
  });

  it('executes: keeps super-admins and course content, remaps authors, clears operational data', async () => {
    const before = await snapshot();
    const { code, out } = await quietRun(EXEC, { createBackup: okBackup });
    assert.equal(code, 0, out);
    assert.match(out, /validation passed/);

    // super-admins preserved (including the multi-role one), everyone else gone
    const users = await db.collection('users').find({}).sort({ _id: 1 }).toArray();
    assert.deepEqual(users.map((u) => u.email).sort(), ['a1@x.com', 'a2@x.com']);

    // operational collections empty
    for (const n of core.OPERATIONAL_COLLECTIONS) assert.equal(await db.collection(n).countDocuments(), 0, n);

    // unclassified collections untouched
    assert.equal(await db.collection('mystery_new_collection').countDocuments(), 1);

    // course content identical except author refs
    const after = await snapshot();
    const authorFields = new Set(core.AUTHOR_REFS.map((r) => `${r.collection}.${r.field}`));
    for (const n of COURSE) {
      assert.equal(after[n].length, before[n].length, `${n} count`);
      after[n].forEach((doc, i) => {
        const b = { ...before[n][i] };
        const a = { ...doc };
        for (const f of Object.keys(b)) if (authorFields.has(`${n}.${f}`)) { delete b[f]; delete a[f]; }
        assert.deepEqual(a, b, `${n} content changed`);
      });
    }

    // authors: deleted users -> first (oldest) super-admin; retained authors untouched
    assert.equal(String(after.subjects[0].createdBy), String(ids.admin1));
    const sub = after.topics.find((t) => String(t._id) === String(ids.subTopic));
    assert.equal(String(sub.createdBy), String(ids.admin1));
    assert.equal(String(after.quiz_sets[0].assignedBy), String(ids.admin1));
    assert.equal(String(after.cheatsheets[0].updatedBy), String(ids.admin1));
    assert.equal(String(after.quizzes[0].createdBy), String(ids.admin1));

    // relationships valid
    assert.deepEqual(await core.detectOrphans(db, [ids.admin1, ids.admin2]), []);
  });

  it('honours --remap-to', async () => {
    const { code } = await quietRun([...EXEC, '--remap-to', 'A2@x.com'], { createBackup: okBackup });
    assert.equal(code, 0);
    assert.equal(String((await db.collection('subjects').findOne({})).createdBy), String(ids.admin2));
  });

  it('never proceeds when no active super-admin exists', async () => {
    await db.collection('users').deleteMany({ roles: 'super_admin' });
    const { code, out } = await quietRun(EXEC, { createBackup: okBackup });
    assert.equal(code, 2);
    assert.match(out, /No super-admin/);
    assert.equal(await db.collection('users').countDocuments(), 2);
    assert.equal(await db.collection('enrollments').countDocuments(), 2);

    await seed();
    await db.collection('users').updateMany({ roles: 'super_admin' }, { $set: { status: 'banned' } });
    const r2 = await quietRun(EXEC, { createBackup: okBackup });
    assert.equal(r2.code, 2);
    assert.equal(await db.collection('users').countDocuments(), 4);
  });

  it('detects orphaned course references', async () => {
    await db.collection('cheatsheets').updateOne({}, { $set: { topicId: new ObjectId() } });
    const orphans = await core.detectOrphans(db, [ids.admin1, ids.admin2]);
    assert.ok(orphans.some((o) => o.collection === 'cheatsheets' && o.field === 'topicId'));
    const { out } = await quietRun(['--target', 'staging', '--allow-local']);
    assert.match(out, /cheatsheets\.topicId -> topics: 1/);
  });

  it('post-reset validation flags lost content and leftover data', async () => {
    const plan = await core.buildPlan(db);
    const before = { courseCounts: core.courseCounts(plan.inventory), superAdminCount: 2 };
    await db.collection('topics').deleteOne({ _id: ids.subTopic });
    const res = await core.validateAfterReset(db, before);
    assert.equal(res.ok, false);
    assert.ok(res.failures.some((f) => /topics: count changed/.test(f)));
    assert.ok(res.failures.some((f) => /enrollments: expected empty/.test(f)));
    assert.ok(res.failures.some((f) => /non-super-admin users remain/.test(f)));
  });

  it('blocks execute on pre-existing structural orphans unless allowed, and does not count them as new', async () => {
    await db.collection('cheatsheets').updateOne({}, { $set: { topicId: new ObjectId() } });
    const r1 = await quietRun(EXEC, { createBackup: okBackup });
    assert.equal(r1.code, 7);
    assert.equal(await db.collection('users').countDocuments(), 4);

    const r2 = await quietRun([...EXEC, '--allow-existing-orphans'], { createBackup: okBackup });
    assert.equal(r2.code, 0, r2.out);
    assert.equal(await db.collection('users').countDocuments(), 2);
  });

  it('redacts credentials', () => {
    const msg = core.redact('failed mongodb+srv://bob:hunter2@c.net/db and hunter2', 'mongodb+srv://bob:hunter2@c.net/db');
    assert.doesNotMatch(msg, /hunter2/);
  });
});

describe('backup', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-backup-test-'));
  const name = `${DB_NAME}_bk`;
  after(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('creates a verified, protected, non-empty archive', async (t) => {
    const probe = require('child_process').spawnSync('mongodump', ['--version']);
    if (probe.error) return t.skip('mongodump not installed');
    const c = await mongoose.createConnection(`${BASE}/${name}`).asPromise();
    await c.db.collection('x').insertOne({ a: 1 });
    try {
      const b = backup.createBackup({ uri: `${BASE}/${name}`, dbName: name, dir });
      assert.ok(b.bytes > 0);
      assert.ok(fs.existsSync(b.file));
      assert.equal(fs.statSync(dir).mode & 0o077, 0, 'dir is private');
      assert.equal(fs.statSync(b.file).mode & 0o077, 0, 'file is private');
      assert.match(fs.readFileSync(`${b.file}.sha256`, 'utf8'), /^[0-9a-f]{64} /);
      assert.match(backup.restoreInstructions(b.file, name), /mongorestore/);
    } finally {
      await c.db.dropDatabase();
      await c.close();
    }
  });

  it('throws (and leaves no archive) when mongodump fails, without leaking the URI', () => {
    assert.throws(
      () => backup.createBackup({ uri: 'mongodb://u:topsecret@127.0.0.1:1/db', dbName: 'db', dir, binary: 'false' }),
      (e) => !/topsecret/.test(e.message)
    );
    assert.throws(
      () => backup.createBackup({ uri: 'mongodb://127.0.0.1:1/db', dbName: 'db', dir, binary: 'definitely-not-a-binary' }),
      /could not be started/
    );
    assert.deepEqual(fs.readdirSync(dir).filter((f) => f.startsWith('db-')), []);
  });

  it('rejects an empty archive', () => {
    const f = path.join(dir, 'empty.archive.gz');
    fs.writeFileSync(f, '');
    assert.throws(() => backup.verifyBackup({ file: f, dbName: 'db' }), /empty/);
  });
});
