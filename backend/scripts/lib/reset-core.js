/**
 * Core logic for the production reset (pure functions + functions that take a
 * native MongoDB `db` handle, so they can be unit-tested against a throwaway DB).
 *
 * Nothing in this file runs on import and nothing in the application imports it.
 */

const SUPER_ADMIN_ROLE = 'super_admin';

/** Course content: must be byte-for-byte untouched (except author refs, see AUTHOR_REFS). */
const COURSE_COLLECTIONS = [
  'subjects',
  'topics',
  'cheatsheets',
  'quiz_sets',
  'quizzes',
  'domains',
  'categories',
  'batches' // referenced by code from subjects.batches / quizzes.batches
];

/** System configuration the app needs to function. */
const SYSTEM_COLLECTIONS = ['roles', 'settings'];

/** Operational / student data to empty completely. */
const OPERATIONAL_COLLECTIONS = [
  'enrollments',
  'subject_join_requests',
  'batch_join_requests',
  'topic_progress',
  'quiz_attempts',
  'quiz_attempt_summaries',
  'sessions',
  'otp_logs',
  'subject_certificates',
  'announcements',
  'institutions'
];

/** `users` is special: only non-super-admins are removed. */
const USERS_COLLECTION = 'users';

/**
 * User-reference fields inside course documents. These are remapped to a retained
 * super-admin when they point at a user that is going to be deleted.
 */
const AUTHOR_REFS = [
  { collection: 'subjects', field: 'createdBy' },
  { collection: 'topics', field: 'createdBy' },
  { collection: 'quizzes', field: 'createdBy' },
  { collection: 'cheatsheets', field: 'createdBy' },
  { collection: 'cheatsheets', field: 'updatedBy' },
  { collection: 'quiz_sets', field: 'assignedBy' }
];

/** Structural references between course documents (for orphan detection). */
const COURSE_RELATIONS = [
  { from: 'topics', field: 'subjectId', to: 'subjects' },
  { from: 'topics', field: 'parentTopicId', to: 'topics' },
  { from: 'topics', field: 'prerequisites', to: 'topics', array: true },
  { from: 'cheatsheets', field: 'topicId', to: 'topics' },
  { from: 'quiz_sets', field: 'topicId', to: 'topics' },
  { from: 'quiz_sets', field: 'quizId', to: 'quizzes' }
];

const KNOWN_COLLECTIONS = new Set([
  ...COURSE_COLLECTIONS,
  ...SYSTEM_COLLECTIONS,
  ...OPERATIONAL_COLLECTIONS,
  USERS_COLLECTION
]);

/** Names/patterns that suggest a non-production database. */
const NON_PROD_DB_PATTERN = /(^|[-_.])(dev|development|test|testing|staging|stage|local|sandbox|qa)([-_.]|$)/i;
const LOCAL_HOST_PATTERN = /(^|@|\/\/)(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:|\/|,|$)/i;

/** Parse db name and host info out of a Mongo URI without ever returning credentials. */
function parseMongoUri(uri) {
  if (typeof uri !== 'string' || !/^mongodb(\+srv)?:\/\//.test(uri)) {
    throw new Error('Mongo URI must start with mongodb:// or mongodb+srv://');
  }
  const rest = uri.replace(/^mongodb(\+srv)?:\/\//, '');
  const atIdx = rest.lastIndexOf('@', rest.indexOf('/') === -1 ? rest.length : rest.indexOf('/'));
  const hostAndPath = atIdx === -1 ? rest : rest.slice(atIdx + 1);
  const slash = hostAndPath.indexOf('/');
  const hosts = slash === -1 ? hostAndPath : hostAndPath.slice(0, slash);
  const pathAndQuery = slash === -1 ? '' : hostAndPath.slice(slash + 1);
  const dbName = decodeURIComponent(pathAndQuery.split('?')[0] || '');
  return { hosts, dbName, isLocal: LOCAL_HOST_PATTERN.test(`//${hosts}`) };
}

/** Replace the password in any URI-looking text so logs never contain credentials. */
function redact(text, uri) {
  let out = String(text);
  if (uri) {
    out = out.split(uri).join('<redacted-uri>');
    const m = uri.match(/^mongodb(?:\+srv)?:\/\/([^:/@]+):([^@]+)@/);
    if (m) out = out.split(m[2]).join('****');
  }
  return out.replace(/(mongodb(?:\+srv)?:\/\/[^:/@\s]+:)[^@\s]+@/g, '$1****@');
}

/**
 * Decide whether the target database may be reset. Throws with a clear reason.
 * @param {{uri:string, target:'production'|'staging', confirmDb?:string, allowLocal?:boolean}} opts
 */
function assertSafeTarget({ uri, target, confirmDb, allowLocal }) {
  if (target !== 'production' && target !== 'staging') {
    throw new Error('--target must be "production" or "staging"');
  }
  const { dbName, isLocal } = parseMongoUri(uri);
  if (!dbName) throw new Error('The Mongo URI must include a database name (…/<dbname>?…).');

  if (target === 'production') {
    if (isLocal) {
      throw new Error('Refusing: target=production but the URI points at a local host.');
    }
    if (NON_PROD_DB_PATTERN.test(dbName)) {
      throw new Error(
        `Refusing: target=production but database "${dbName}" looks like a dev/test/staging database.`
      );
    }
  } else if (isLocal && !allowLocal) {
    throw new Error('Refusing local host unless --allow-local is passed.');
  }
  return { dbName, confirmed: confirmDb === dbName };
}

/** Inspect every collection and classify it. */
async function inspectDatabase(db) {
  const infos = await db.listCollections({}, { nameOnly: true }).toArray();
  const names = infos
    .filter((c) => c.type !== 'view' && !c.name.startsWith('system.'))
    .map((c) => c.name)
    .sort();

  const counts = {};
  for (const n of names) counts[n] = await db.collection(n).countDocuments();

  const present = (list) => list.filter((n) => names.includes(n));
  return {
    counts,
    names,
    course: present(COURSE_COLLECTIONS),
    system: present(SYSTEM_COLLECTIONS),
    operational: present(OPERATIONAL_COLLECTIONS),
    unclassified: names.filter((n) => !KNOWN_COLLECTIONS.has(n))
  };
}

/** Current super-admins (all, plus how many can actually log in). */
async function findSuperAdmins(db) {
  const admins = await db
    .collection(USERS_COLLECTION)
    .find({ roles: SUPER_ADMIN_ROLE }, { projection: { email: 1, status: 1, roles: 1, createdAt: 1 } })
    .sort({ createdAt: 1, _id: 1 })
    .toArray();
  const active = admins.filter((a) => (a.status || 'active') === 'active');
  return { admins, active };
}

/** Pick which retained admin inherits orphaned author references. */
function pickRemapTarget(superAdmins, remapToEmail) {
  if (remapToEmail) {
    const hit = superAdmins.active.find(
      (a) => String(a.email).toLowerCase() === String(remapToEmail).toLowerCase()
    );
    if (!hit) throw new Error(`--remap-to "${remapToEmail}" is not an active super-admin.`);
    return hit;
  }
  return superAdmins.active[0];
}

/** Count author references that point to users who will be deleted (or to nobody). */
async function countAuthorRefsToRemap(db, retainedIds) {
  const result = [];
  for (const { collection, field } of AUTHOR_REFS) {
    const exists = (await db.listCollections({ name: collection }).toArray()).length > 0;
    if (!exists) continue;
    const n = await db
      .collection(collection)
      .countDocuments({ [field]: { $exists: true, $ne: null, $nin: retainedIds } });
    result.push({ collection, field, count: n });
  }
  return result;
}

/** Detect course documents whose structural/author references dangle. */
async function detectOrphans(db, retainedIds) {
  const orphans = [];
  const idSets = {};
  const idsOf = async (name) => {
    if (!idSets[name]) {
      const docs = await db.collection(name).find({}, { projection: { _id: 1 } }).toArray();
      idSets[name] = new Set(docs.map((d) => String(d._id)));
    }
    return idSets[name];
  };

  for (const rel of COURSE_RELATIONS) {
    const targets = await idsOf(rel.to);
    const docs = await db
      .collection(rel.from)
      .find({ [rel.field]: { $exists: true, $ne: null } }, { projection: { [rel.field]: 1 } })
      .toArray();
    let missing = 0;
    for (const d of docs) {
      const vals = rel.array ? d[rel.field] || [] : [d[rel.field]];
      if (vals.some((v) => !targets.has(String(v)))) missing++;
    }
    if (missing) orphans.push({ kind: 'structural', collection: rel.from, field: rel.field, references: rel.to, count: missing });
  }

  const retained = retainedIds.map(String);
  for (const { collection, field } of AUTHOR_REFS) {
    const docs = await db
      .collection(collection)
      .find({ [field]: { $exists: true, $ne: null } }, { projection: { [field]: 1 } })
      .toArray();
    const missing = docs.filter((d) => !retained.includes(String(d[field]))).length;
    if (missing) orphans.push({ kind: 'author', collection, field, references: 'users(retained)', count: missing });
  }
  return orphans;
}

/** Everything the dry-run prints, and the execute path re-uses. */
async function buildPlan(db, { remapToEmail } = {}) {
  const inventory = await inspectDatabase(db);
  const superAdmins = await findSuperAdmins(db);
  const retainedIds = superAdmins.admins.map((a) => a._id);
  const totalUsers = inventory.counts[USERS_COLLECTION] || 0;
  const problems = [];
  if (superAdmins.admins.length === 0) problems.push('No super-admin exists: refusing to reset.');
  else if (superAdmins.active.length === 0) {
    problems.push('Super-admins exist but none has status "active": nobody could log in afterwards.');
  }
  let remapTarget = null;
  if (superAdmins.active.length) {
    try {
      remapTarget = pickRemapTarget(superAdmins, remapToEmail);
    } catch (e) {
      problems.push(e.message);
    }
  }
  const authorRefsToRemap = await countAuthorRefsToRemap(db, retainedIds);
  const orphansBefore = await detectOrphans(db, retainedIds);
  return {
    inventory,
    superAdmins,
    retainedIds,
    usersToDelete: totalUsers - superAdmins.admins.length,
    remapTarget,
    authorRefsToRemap,
    orphansBefore,
    problems
  };
}

/** Course collection counts, used for before/after comparison. */
function structuralOrphanMap(orphans) {
  const m = {};
  for (const o of orphans) if (o.kind === 'structural') m[`${o.collection}.${o.field}`] = o.count;
  return m;
}

function courseCounts(inventory) {
  const out = {};
  for (const n of [...COURSE_COLLECTIONS, ...SYSTEM_COLLECTIONS]) out[n] = inventory.counts[n] || 0;
  return out;
}

/**
 * Perform the deletions. Order matters: author refs are remapped first so a crash
 * mid-way never leaves course documents pointing at a deleted user.
 * Caller is responsible for the backup and confirmation guards.
 */
async function executeReset(db, plan, log = () => {}) {
  if (plan.problems.length) throw new Error(`Plan has blocking problems: ${plan.problems.join('; ')}`);
  if (!plan.remapTarget) throw new Error('No remap target super-admin available.');
  const retainedIds = plan.retainedIds;
  const stats = { remapped: [], cleared: [], usersDeleted: 0 };

  for (const ref of plan.authorRefsToRemap) {
    if (!ref.count) continue;
    const r = await db
      .collection(ref.collection)
      .updateMany(
        { [ref.field]: { $exists: true, $ne: null, $nin: retainedIds } },
        { $set: { [ref.field]: plan.remapTarget._id } }
      );
    stats.remapped.push({ ...ref, modified: r.modifiedCount });
    log(`remapped ${ref.collection}.${ref.field}: ${r.modifiedCount}`);
  }

  for (const name of plan.inventory.operational) {
    const r = await db.collection(name).deleteMany({});
    stats.cleared.push({ collection: name, deleted: r.deletedCount });
    log(`cleared ${name}: ${r.deletedCount}`);
  }

  // Delete by exclusion of super_admin. Re-check right before deleting.
  const stillAdmins = await db.collection(USERS_COLLECTION).countDocuments({ roles: SUPER_ADMIN_ROLE });
  if (stillAdmins < 1) throw new Error('Aborting user deletion: no super-admin present.');
  const del = await db.collection(USERS_COLLECTION).deleteMany({ roles: { $ne: SUPER_ADMIN_ROLE } });
  stats.usersDeleted = del.deletedCount;
  log(`deleted users: ${del.deletedCount}`);
  return stats;
}

/** Post-reset validation. Returns { ok, failures[] }. */
async function validateAfterReset(db, before) {
  const failures = [];
  const inv = await inspectDatabase(db);

  const after = courseCounts(inv);
  for (const [n, c] of Object.entries(before.courseCounts)) {
    if (after[n] !== c) failures.push(`${n}: count changed ${c} -> ${after[n]}`);
  }
  for (const n of inv.operational) {
    if (inv.counts[n] !== 0) failures.push(`${n}: expected empty, has ${inv.counts[n]}`);
  }
  const admins = await findSuperAdmins(db);
  if (admins.admins.length !== before.superAdminCount) {
    failures.push(`super-admins: ${before.superAdminCount} -> ${admins.admins.length}`);
  }
  if (admins.active.length < 1) failures.push('no active super-admin remains');
  const nonAdmins = await db.collection(USERS_COLLECTION).countDocuments({ roles: { $ne: SUPER_ADMIN_ROLE } });
  if (nonAdmins) failures.push(`${nonAdmins} non-super-admin users remain`);

  const orphans = await detectOrphans(db, admins.admins.map((a) => a._id));
  // Author refs must all be valid now; structural orphans must not exceed what existed before.
  const prior = before.structuralOrphans || {};
  for (const o of orphans) {
    const was = o.kind === 'structural' ? prior[`${o.collection}.${o.field}`] || 0 : 0;
    if (o.count > was) failures.push(`orphan: ${o.collection}.${o.field} -> ${o.references} (${o.count}, was ${was})`);
  }
  return { ok: failures.length === 0, failures, counts: inv.counts };
}

module.exports = {
  SUPER_ADMIN_ROLE,
  COURSE_COLLECTIONS,
  SYSTEM_COLLECTIONS,
  OPERATIONAL_COLLECTIONS,
  USERS_COLLECTION,
  AUTHOR_REFS,
  COURSE_RELATIONS,
  parseMongoUri,
  redact,
  assertSafeTarget,
  inspectDatabase,
  findSuperAdmins,
  buildPlan,
  courseCounts,
  structuralOrphanMap,
  executeReset,
  validateAfterReset,
  detectOrphans
};
