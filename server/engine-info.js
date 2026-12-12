/* Engine fingerprint and lock status. The study uses one locked engine version (PRD Addendum B):
 * the SHA-256 of shared/engine.js (line endings normalised) must match shared/engine.lock.json. */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const E = require('../shared/engine.js');

const ENGINE_FILE = path.join(__dirname, '..', 'shared', 'engine.js');
const LOCK_FILE = path.join(__dirname, '..', 'shared', 'engine.lock.json');

function engineHash(file) {
  const src = fs.readFileSync(file || ENGINE_FILE, 'utf8').replace(/\r\n/g, '\n');
  return crypto.createHash('sha256').update(src).digest('hex');
}
function readLock() { try { return JSON.parse(fs.readFileSync(LOCK_FILE, 'utf8')); } catch (e) { return null; } }

function engineInfo() {
  const hash = engineHash();
  const lock = readLock();
  const locked = !!(lock && lock.sha256 === hash && lock.version === E.ENGINE_VERSION);
  return { version: E.ENGINE_VERSION, hash, short: hash.slice(0, 12), locked, lockVersion: lock ? lock.version : null, lockedAt: lock ? lock.lockedAt : null };
}

module.exports = { engineHash, readLock, engineInfo, ENGINE_FILE, LOCK_FILE };
