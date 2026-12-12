/* Engine fingerprint and lock status. Each study uses one locked engine version (PRD Addendum B):
 * the SHA-256 of the engine file (line endings normalised) must match its lock file.
 * Two editions, each with its own engine, version and lock:
 *   main  shared/engine.js        + shared/engine.lock.json        (Chasm & Curve, MITE Mesh)
 *   umkm  shared/engine-umkm.js   + shared/engine-umkm.lock.json   (UMKM Edition, MITE Rasa; PRD Addendum A) */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SHARED = path.join(__dirname, '..', 'shared');
const EDITIONS = {
  main: { file: path.join(SHARED, 'engine.js'), lock: path.join(SHARED, 'engine.lock.json') },
  umkm: { file: path.join(SHARED, 'engine-umkm.js'), lock: path.join(SHARED, 'engine-umkm.lock.json') },
};
const ENGINES = { main: require('../shared/engine.js'), umkm: require('../shared/engine-umkm.js') };
const ENGINE_FILE = EDITIONS.main.file;
const LOCK_FILE = EDITIONS.main.lock;

const editionOf = (e) => (EDITIONS[e] ? e : 'main');
function engineFor(edition) { return ENGINES[editionOf(edition)]; }

function engineHash(file) {
  const src = fs.readFileSync(file || ENGINE_FILE, 'utf8').replace(/\r\n/g, '\n');
  return crypto.createHash('sha256').update(src).digest('hex');
}
function readLock(file) { try { return JSON.parse(fs.readFileSync(file || LOCK_FILE, 'utf8')); } catch (e) { return null; } }

function engineInfo(edition) {
  const ed = editionOf(edition);
  const E = ENGINES[ed];
  const hash = engineHash(EDITIONS[ed].file);
  const lock = readLock(EDITIONS[ed].lock);
  const locked = !!(lock && lock.sha256 === hash && lock.version === E.ENGINE_VERSION);
  return { edition: ed, version: E.ENGINE_VERSION, hash, short: hash.slice(0, 12), locked,
    lockVersion: lock ? lock.version : null, lockedAt: lock ? lock.lockedAt : null };
}

module.exports = { engineHash, readLock, engineInfo, engineFor, editionOf, EDITIONS, ENGINES, ENGINE_FILE, LOCK_FILE };
