const User = require('./users.model');
const CryptoUtil = require('../utils/crypto');

/**
 * Ensure a default Super Admin exists. Safe to run on every restart:
 *  - if ANY super_admin already exists -> does nothing (no duplicate, no overwrite)
 *  - otherwise creates one atomically from SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASSWORD (env only)
 *  - never touches other collections or existing users; never logs the password
 *
 * @returns {Promise<'exists'|'created'|'skipped'>}
 */
async function ensureSuperAdmin({ env = process.env, log = console } = {}) {
  const existing = await User.exists({ roles: 'super_admin' });
  if (existing) {
    log.log('🔐 Super Admin already present – nothing to do');
    return 'exists';
  }

  const email = (env.SUPER_ADMIN_EMAIL || '').trim().toLowerCase();
  const password = env.SUPER_ADMIN_PASSWORD || '';
  if (!email || password.length < 12) {
    log.warn(
      '⚠️  No Super Admin in database and SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASSWORD (min 12 chars) are not set; skipping creation.'
    );
    return 'skipped';
  }

  const passwordHash = await CryptoUtil.hashPassword(password);
  // Upsert on email with $setOnInsert so concurrent starts cannot create duplicates
  // and an existing account with this email is never modified.
  const res = await User.collection.updateOne(
    { email },
    {
      $setOnInsert: {
        name: env.SUPER_ADMIN_NAME || 'Super Admin',
        email,
        passwordHash,
        roles: ['super_admin'],
        status: 'active',
        verification: { emailVerified: true },
        createdAt: new Date(),
        updatedAt: new Date()
      }
    },
    { upsert: true }
  );
  if (res.upsertedCount) {
    log.log(`🔐 Super Admin created (${email})`);
    return 'created';
  }
  log.warn(`⚠️  An account with ${email} exists but is not a super_admin; not modified.`);
  return 'skipped';
}

module.exports = { ensureSuperAdmin };
