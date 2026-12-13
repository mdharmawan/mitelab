/* UMKM Edition end to end (PRD Addendum A) through the real game server: settings, the session's engine record,
 * single-player quarters with hiring, the viral moment and the large order, the five-box canvas, the CSV export,
 * and the research export with sessions.edition = umkm. The main edition must be unaffected.
 * Uses the JSON file store in a temporary folder. */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const assert = require('assert');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mite-umkm-'));
process.env.DATA_DIR = dir;
delete process.env.DATABASE_URL;
const makeStore = require('../server/store.js');
const { Game, cleanSettings } = require('../server/game.js');
const { Research } = require('../server/research.js');
const { engineInfo } = require('../server/engine-info.js');
const { TABLES } = require('../server/research-schema.js');
const { buildCSV, COLS } = require('../server/export.js');
const U = require('../shared/engine-umkm.js');
const E = require('../shared/engine.js');

function unzip(buf) {
  const out = {};
  let i = 0;
  while (buf.readUInt32LE(i) === 0x04034b50) {
    const comp = buf.readUInt32LE(i + 18), nlen = buf.readUInt16LE(i + 26), xlen = buf.readUInt16LE(i + 28);
    const name = buf.slice(i + 30, i + 30 + nlen).toString('utf8');
    out[name] = zlib.inflateRawSync(buf.slice(i + 30 + nlen + xlen, i + 30 + nlen + xlen + comp)).toString('utf8').replace(/^﻿/, '');
    i += 30 + nlen + xlen + comp;
  }
  return out;
}
const rowsOf = (csv) => csv.split('\r\n').filter(Boolean).map((l) => l.split(','));

async function main() {
  const store = makeStore();
  await store.init();
  const ENGINE = engineInfo('main'), ENGINE_UMKM = engineInfo('umkm');
  const ENGINES = { main: ENGINE, umkm: ENGINE_UMKM };
  // The research test covers an unlocked engine; here the UMKM engine may be unlocked during development
  const game = new Game(store, { superAdmins: ['prof@x.edu'], engine: ENGINE, engines: ENGINES, allowUnlockedEngine: !ENGINE_UMKM.locked });
  const research = new Research(store, game, { researchers: ['arief@x.edu'], engine: ENGINE, engines: ENGINES, secret: 'test' });
  game.isResearcher = (e) => research.isResearcher(e);
  game.onResearchEvent = (s, e, n, p) => research.serverEvent(s, e, n, p);
  game.decorateView = (s, e, v) => { if (v.role === 'player') v.research = research.viewFor(s, e); };

  // Settings: edition passes through, Hard is not offered, UMKM events kept, main settings unchanged
  const st = cleanSettings({ edition: 'umkm', preset: 'hard', rounds: 8, startCashM: 150, viral: { on: true, round: 3 }, largeOrder: { on: true, round: 5 } }, 'class');
  assert.strictEqual(st.edition, 'umkm');
  assert.strictEqual(st.preset, 'standard', 'Hard is not offered in the UMKM Edition');
  assert.deepStrictEqual([st.viral.round, st.largeOrder.round], [3, 5]);
  assert.deepStrictEqual(st.regulation, { on: false, round: 4 });
  const sm = cleanSettings({ preset: 'hard' }, 'class');
  assert.strictEqual(sm.edition, 'main'); assert.strictEqual(sm.preset, 'hard'); assert.ok(!('viral' in sm));

  const prof = { email: 'prof@x.edu', name: 'Prof' };
  const A = { email: 'ana@mba.x.edu', name: 'Ana' }, B = { email: 'budi@mba.x.edu', name: 'Budi' };
  const s = await game.createSession(prof, { name: 'MBA UMKM pilot', mode: 'single', settings: { edition: 'umkm', teamCount: 2, rounds: 8, seed: 11,
    research: { on: true, group: 'student', cohort: 'MBA pilot UMKM' } } });
  assert.strictEqual(s.engine.edition, 'umkm');
  assert.strictEqual(s.engine.version, U.ENGINE_VERSION);
  assert.strictEqual(s.engine.hash, ENGINE_UMKM.hash);
  for (const p of [A, B]) await game.join(p, s.code);
  game.moveToTeam(s, A.email, s.teams[0].id); game.moveToTeam(s, B.email, s.teams[1].id);
  for (const p of [A, B]) { await research.load(s, p.email); research.consent(s, p.email, true, 'en'); }
  game.startGame(s, prof.email);

  // Ana plays a beachhead in culinary B2B and asks for a deposit; Budi accepts the large order outright
  const plays = [{ who: A, order: 'deposit', viral: 'rush' }, { who: B, order: 'accept', viral: 'ride' }];
  const seen = new Set();
  for (let q = 1; q <= 8; q++) {
    for (const [i, pl] of plays.entries()) {
      const v = game.viewFor(s, pl.who.email);
      const team = v.myTeam;
      assert.strictEqual(team.phase, 'deciding');
      assert.strictEqual(team.state.staff != null, true, 'UMKM team state carries staff');
      for (const ev of team.events) { seen.add(ev.type); game.setDraft(s, pl.who.email, 'responses.' + ev.type, ev.type === 'large_order' ? pl.order : ev.type === 'viral' ? pl.viral : ev.responses[0].id); }
      const set = (k, x) => game.setDraft(s, pl.who.email, k, x);
      set('targets', [U.cellIdx(1, 1)]); set('price', 26000);
      set('ads', 3000); set('rdRel', 4000); set('rdCompat', 3000);
      if (q >= 2) { set('refs', 3000); set('hire', q === 2 ? 1 : 0); }
      if (q >= 3) set('tp', 6000);
      set('capacityAdd', q >= 3 ? 2000 : 0);
      const g = game.teamState(s, i);
      const b = U.budget(g, game.finalDecision(s, i, g));
      if (!b.ok) { set('ads', 0); set('tp', 0); set('capacityAdd', 0); set('rdCompat', 0); }
      game.submit(s, pl.who.email, true);
      const after = game.viewFor(s, pl.who.email).myTeam;
      if (q < 8) { assert.strictEqual(after.phase, 'results'); game.nextRound(s, pl.who.email); }
      else assert.strictEqual(after.phase, 'finished');
    }
  }
  assert.ok(seen.has('viral') && seen.has('large_order'), 'viral moment and large order fired: ' + Array.from(seen).join(','));
  assert.strictEqual(s.status, 'finished');

  const va = game.viewFor(s, A.email).myTeam, vb = game.viewFor(s, B.email).myTeam;
  const la = va.history[va.history.length - 1];
  assert.ok(la.health != null && la.score != null, 'UMKM records carry health and score');
  assert.ok(Math.abs(va.score - la.score) < 1e-12, 'team score is reach × health');
  assert.ok(va.history.some((h) => h.staffNext >= 1), 'hiring took effect');
  assert.strictEqual(va.reflection.length, 5, 'five-box canvas');
  game.setReflection(s, A.email, 4, 'Get BPOM first.');
  assert.strictEqual(s.teams[0].reflection[4], 'Get BPOM first.');

  // CSV export: UMKM labels, rupiah, five reflections, edition column
  const csv = buildCSV(game, s, 'id');
  const rows = rowsOf(csv);
  assert.deepStrictEqual(rows[0], COLS);
  assert.ok(rows[1].includes('Harga (Rp/kemasan)') && rows[1].includes('Kuartal'), 'Indonesian UMKM labels');
  assert.ok(!rows[1].join('|').includes('US$'), 'no dollar labels in a UMKM export');
  const ed = COLS.indexOf('edition'), r5 = COLS.indexOf('reflection_5');
  assert.ok(rows.slice(2).every((r) => r[ed] === 'umkm'));
  assert.ok(rows.slice(2).some((r) => r[r5] === 'Get BPOM first.'));

  // Research export: every table's rows match its schema; edition and money unit recorded; UMKM columns filled
  await research.flush();
  const files = unzip(await research.exportZip());
  for (const T of TABLES) {
    const r = files[T.name + '.csv'].split('\r\n').filter(Boolean);
    const n = T.columns.length;
    // quoted fields can hold commas; count with a small parser
    for (const line of r) {
      let c = 1, q = false;
      for (const ch of line) { if (ch === '"') q = !q; else if (ch === ',' && !q) c++; }
      assert.strictEqual(c, n, `${T.name}: ${c} fields, schema has ${n}`);
    }
  }
  const hdr = (name) => files[name + '.csv'].split('\r\n')[0].split(',');
  const sess = files['sessions.csv'].split('\r\n')[1].split(',');
  assert.strictEqual(sess[hdr('sessions').indexOf('edition')], 'umkm');
  assert.strictEqual(sess[hdr('sessions').indexOf('money_unit')], 'IDR_thousand');
  const out = files['round_outcomes.csv'].split('\r\n').filter(Boolean).slice(1).map((l) => l.split(','));
  const oh = hdr('round_outcomes');
  assert.strictEqual(out.length, 16, '2 teams × 8 quarters');
  assert.ok(out.every((r) => r[oh.indexOf('health')] !== '' && r[oh.indexOf('owner_hours_available')] !== ''), 'UMKM outcome columns filled');
  assert.ok(oh.includes('adopters_v2_ea') && oh.includes('wp_v3'));
  const dec = files['round_decisions.csv'].split('\r\n').filter(Boolean).slice(1).map((l) => l.split(','));
  const dh = hdr('round_decisions');
  assert.ok(dec.some((r) => r[dh.indexOf('primary_cell')] === 'b2b_ea'), 'UMKM cell names in decisions');
  assert.ok(dec.some((r) => r[dh.indexOf('hire')] === '1'));
  const evs = files['event_responses.csv'];
  assert.ok(/large_order,deposit/.test(evs) && /large_order,accept/.test(evs) && /viral,rush/.test(evs));
  assert.ok(files['README.txt'].includes('UMKM Edition'));

  // Switching a lobby session's edition updates the engine record
  const s2 = await game.createSession(prof, { name: 'switch', mode: 'single', settings: { teamCount: 1 } });
  assert.strictEqual(s2.engine.edition, 'main');
  game.updateSettings(s2, prof.email, { edition: 'umkm', teamCount: 1 });
  assert.strictEqual(s2.engine.edition, 'umkm'); assert.strictEqual(s2.engine.version, U.ENGINE_VERSION);

  // UMKM practice run
  const pr = await game.createPractice(A, 'id', 'umkm');
  assert.strictEqual(pr.settings.edition, 'umkm'); assert.strictEqual(pr.settings.rounds, 12);
  assert.strictEqual(game.viewFor(pr, A.email).myTeam.P.startCash, U.BASE.startCash);
  // and the main practice run: 12 years, main engine
  const pm = await game.createPractice(B, 'en');
  assert.strictEqual(pm.settings.edition, 'main'); assert.strictEqual(pm.settings.rounds, 12); assert.strictEqual(game.viewFor(pm, B.email).myTeam.P.startCash, E.BASE.startCash);

  await new Promise((r) => setTimeout(r, 400));
  for (const id of game.saveTimers.keys()) clearTimeout(game.saveTimers.get(id));
  console.log(`UMKM Edition end to end: settings, engine record, 8 quarters with events and hiring, canvas, CSV and research export all pass${ENGINE_UMKM.locked ? '' : ' (UMKM engine not locked yet)'}`);
}

main().then(() => { fs.rmSync(dir, { recursive: true, force: true }); process.exit(0); },
  (e) => { console.error(e); fs.rmSync(dir, { recursive: true, force: true }); process.exit(1); });
