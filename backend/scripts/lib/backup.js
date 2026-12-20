/**
 * Timestamped, verified mongodump backups.
 *
 * - The connection string is handed to mongodump through a 0600 temp config file,
 *   never on the command line (visible in `ps`) and never logged.
 * - Archives live in a 0700 directory outside the repo by default.
 * - Any failure throws; callers must stop the reset when that happens.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { redact } = require('./reset-core');

function defaultBackupDir() {
  return process.env.BACKUP_DIR || path.join(os.homedir(), '.career-master-backups');
}

function timestamp(d = new Date()) {
  return d.toISOString().replace(/[:.]/g, '-');
}

function ensureProtectedDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);
}

function sha256(file) {
  const h = crypto.createHash('sha256');
  h.update(fs.readFileSync(file));
  return h.digest('hex');
}

/**
 * @param {{uri:string, dbName:string, dir?:string, binary?:string, restoreBinary?:string}} opts
 * @returns {{file:string, bytes:number, sha256:string, dbName:string}}
 */
function createBackup({ uri, dbName, dir = defaultBackupDir(), binary = 'mongodump', restoreBinary = 'mongorestore' }) {
  ensureProtectedDir(dir);
  const file = path.join(dir, `${dbName}-${timestamp()}.archive.gz`);
  const cfgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-dump-'));
  const cfg = path.join(cfgDir, 'dump.yml');
  try {
    // YAML single-quoted scalar; escape embedded quotes.
    fs.writeFileSync(cfg, `uri: '${uri.replace(/'/g, "''")}'\n`, { mode: 0o600 });
    const dump = spawnSync(binary, [`--config=${cfg}`, `--archive=${file}`, '--gzip'], {
      encoding: 'utf8'
    });
    if (dump.error) throw new Error(`mongodump could not be started: ${dump.error.message}`);
    if (dump.status !== 0) {
      throw new Error(`mongodump failed (exit ${dump.status}): ${redact(dump.stderr || '', uri).slice(-800)}`);
    }
  } catch (err) {
    fs.rmSync(file, { force: true });
    throw new Error(redact(err.message, uri));
  } finally {
    fs.rmSync(cfgDir, { recursive: true, force: true });
  }

  return verifyBackup({ file, dbName, restoreBinary });
}

/** Verify the archive exists, is non-empty, and is readable by mongorestore. */
function verifyBackup({ file, dbName, restoreBinary = 'mongorestore' }) {
  if (!fs.existsSync(file)) throw new Error(`Backup verification failed: ${file} does not exist.`);
  const bytes = fs.statSync(file).size;
  if (bytes <= 0) {
    throw new Error(`Backup verification failed: ${file} is empty.`);
  }
  fs.chmodSync(file, 0o600);

  // --dryRun parses the whole archive without writing anything.
  const chk = spawnSync(
    restoreBinary,
    [`--archive=${file}`, '--gzip', '--dryRun', `--nsInclude=${dbName}.*`],
    { encoding: 'utf8' }
  );
  if (chk.error || chk.status !== 0) {
    throw new Error(
      `Backup verification failed: archive is not readable by mongorestore (${(chk.stderr || chk.error?.message || '').slice(-400)})`
    );
  }
  const digest = sha256(file);
  fs.writeFileSync(`${file}.sha256`, `${digest}  ${path.basename(file)}\n`, { mode: 0o600 });
  return { file, bytes, sha256: digest, dbName };
}

function restoreInstructions(file, dbName) {
  return [
    'To restore this backup (into the SAME database, replacing current data):',
    `  mongorestore --uri="$RESET_MONGODB_URI" --archive="${file}" --gzip --drop --nsInclude="${dbName}.*"`,
    'To rehearse on staging first (rename namespace):',
    `  mongorestore --uri="$STAGING_MONGODB_URI" --archive="${file}" --gzip --drop --nsFrom="${dbName}.*" --nsTo="<staging_db>.*"`,
    `Integrity: shasum -a 256 -c "${file}.sha256"`
  ].join('\n');
}

module.exports = { createBackup, verifyBackup, restoreInstructions, defaultBackupDir };
