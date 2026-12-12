/* Each study runs on one locked engine version (PRD Addendum B). This test fails when an engine file changes
 * without a new version and a new lock. Both editions are checked: shared/engine.js (main) and
 * shared/engine-umkm.js (UMKM Edition, PRD Addendum A).
 *
 *   node test/engine-lock.js                    check both
 *   node test/engine-lock.js --update [umkm]    write a new lock for one edition (default main), only after bumping
 *                                               its ENGINE_VERSION and rerunning node test/calibrate.js [--umkm];
 *                                               never between cohorts of one study
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { engineHash, readLock, EDITIONS, ENGINES } = require('../server/engine-info.js');

const rel = (f) => path.relative(path.join(__dirname, '..'), f);

if (process.argv.includes('--update')) {
  const ed = process.argv.includes('umkm') ? 'umkm' : 'main';
  const E = ENGINES[ed], files = EDITIONS[ed];
  const hash = engineHash(files.file), lock = readLock(files.lock);
  if (lock && lock.sha256 && lock.version === E.ENGINE_VERSION && lock.sha256 !== hash) {
    console.error(`${rel(files.file)} changed but ENGINE_VERSION is still ${E.ENGINE_VERSION}. Bump the version first, then update the lock.`);
    process.exit(1);
  }
  const next = Object.assign({}, lock || {}, { version: E.ENGINE_VERSION, sha256: hash, lockedAt: new Date().toISOString().slice(0, 10) });
  fs.writeFileSync(files.lock, JSON.stringify(next, null, 2) + '\n');
  console.log(`Locked ${ed} engine ${E.ENGINE_VERSION} · ${hash.slice(0, 12)}`);
  process.exit(0);
}

let bad = 0;
for (const ed of Object.keys(EDITIONS)) {
  const E = ENGINES[ed], files = EDITIONS[ed];
  const hash = engineHash(files.file), lock = readLock(files.lock);
  const upd = `node test/engine-lock.js --update${ed === 'main' ? '' : ' ' + ed}`;
  if (!lock) { console.error(`No ${rel(files.lock)}. Run: ${upd}`); bad++; continue; }
  if (lock.version !== E.ENGINE_VERSION) { console.error(`${ed}: ENGINE_VERSION ${E.ENGINE_VERSION} does not match the lock (${lock.version}).`); bad++; continue; }
  if (lock.sha256 !== hash) {
    console.error(`${rel(files.file)} changed after engine ${lock.version} was locked (${lock.sha256.slice(0, 12)} → ${hash.slice(0, 12)}).`);
    console.error('A study must use one engine version. If this change is intended for a new study: bump ENGINE_VERSION,');
    console.error(`run node test/calibrate.js${ed === 'main' ? '' : ' --' + ed}, then ${upd}. Otherwise revert the change.`);
    bad++; continue;
  }
  console.log(`engine lock (${ed}): ${lock.version} · ${hash.slice(0, 12)} · locked ${lock.lockedAt}`);
}
process.exit(bad ? 1 : 0);
