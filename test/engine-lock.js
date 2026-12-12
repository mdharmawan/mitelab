/* The research study runs on one locked engine version (PRD Addendum B). This test fails when shared/engine.js
 * changes without a new version and a new lock.
 *
 *   node test/engine-lock.js            check
 *   node test/engine-lock.js --update   write a new lock (only after bumping ENGINE_VERSION and rerunning
 *                                        node test/calibrate.js; never between cohorts of one study)
 */
'use strict';
const fs = require('fs');
const E = require('../shared/engine.js');
const { engineHash, readLock, LOCK_FILE } = require('../server/engine-info.js');

const hash = engineHash();
const lock = readLock();

if (process.argv.includes('--update')) {
  if (lock && lock.sha256 && lock.version === E.ENGINE_VERSION && lock.sha256 !== hash) {
    console.error(`engine.js changed but ENGINE_VERSION is still ${E.ENGINE_VERSION}. Bump the version first, then update the lock.`);
    process.exit(1);
  }
  const next = Object.assign({}, lock || {}, { version: E.ENGINE_VERSION, sha256: hash, lockedAt: new Date().toISOString().slice(0, 10) });
  fs.writeFileSync(LOCK_FILE, JSON.stringify(next, null, 2) + '\n');
  console.log(`Locked engine ${E.ENGINE_VERSION} · ${hash.slice(0, 12)}`);
  process.exit(0);
}

if (!lock) { console.error('No shared/engine.lock.json. Run: node test/engine-lock.js --update'); process.exit(1); }
if (lock.version !== E.ENGINE_VERSION) { console.error(`ENGINE_VERSION ${E.ENGINE_VERSION} does not match the lock (${lock.version}).`); process.exit(1); }
if (lock.sha256 !== hash) {
  console.error(`shared/engine.js changed after engine ${lock.version} was locked (${lock.sha256.slice(0, 12)} → ${hash.slice(0, 12)}).`);
  console.error('The study must use one engine version. If this change is intended for a new study: bump ENGINE_VERSION,');
  console.error('run node test/calibrate.js, then node test/engine-lock.js --update. Otherwise revert the change.');
  process.exit(1);
}
console.log(`engine lock: ${lock.version} · ${hash.slice(0, 12)} · locked ${lock.lockedAt}`);
