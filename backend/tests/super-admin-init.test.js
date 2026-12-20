const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { ensureSuperAdmin } = require('../src/user/super-admin.init');
const User = require('../src/user/users.model');

const DB = `cm_test_superadmin_${process.pid}_${Date.now()}`;
const quiet = { log() {}, warn() {} };
const env = { SUPER_ADMIN_EMAIL: 'Root@Example.com', SUPER_ADMIN_PASSWORD: 'a-long-test-password' };

describe('ensureSuperAdmin', () => {
  before(() => mongoose.connect(`${process.env.MONGO_TEST_URL || 'mongodb://127.0.0.1:27017'}/${DB}`));
  after(async () => { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });

  it('skips without credentials and creates nothing', async () => {
    assert.equal(await ensureSuperAdmin({ env: {}, log: quiet }), 'skipped');
    assert.equal(await User.countDocuments(), 0);
  });
  it('creates once, is idempotent, and does not touch other data', async () => {
    await mongoose.connection.collection('subjects').insertOne({ title: 'keep' });
    assert.equal(await ensureSuperAdmin({ env, log: quiet }), 'created');
    assert.equal(await ensureSuperAdmin({ env, log: quiet }), 'exists');
    assert.equal(await User.countDocuments({ roles: 'super_admin' }), 1);
    const u = await User.findOne({ email: 'root@example.com' }).select('+passwordHash');
    assert.match(u.passwordHash, /^\$2[aby]\$/);
    assert.equal(await mongoose.connection.collection('subjects').countDocuments(), 1);
  });
  it('does not promote an existing non-admin with the same email', async () => {
    await User.deleteMany({});
    await User.collection.insertOne({ name: 'Stu', email: 'root@example.com', roles: ['student'], passwordHash: 'x' });
    assert.equal(await ensureSuperAdmin({ env, log: quiet }), 'skipped');
    assert.deepEqual((await User.findOne({ email: 'root@example.com' })).roles, ['student']);
  });
});
