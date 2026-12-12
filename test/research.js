/* Research mode end to end (PRD Addendum B, RES-1 to RES-4, RES-6, RES-7, plus RES-9 and RES-10):
 * consent, pseudonymous ids, surveys, interaction log, export contents and the team-consent rule.
 * Uses the JSON file store in a temporary folder. */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const assert = require('assert');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mite-research-'));
process.env.DATA_DIR = dir;
delete process.env.DATABASE_URL;
const makeStore = require('../server/store.js');
const { Game } = require('../server/game.js');
const { Research } = require('../server/research.js');
const { engineInfo } = require('../server/engine-info.js');
const { TABLES } = require('../server/research-schema.js');
const SURVEYS = require('../public/content/surveys.js');
const E = require('../shared/engine.js');

// Read a ZIP produced by research.zip (deflate entries) into { name: text }
function unzip(buf) {
  const out = {};
  let i = 0;
  while (buf.readUInt32LE(i) === 0x04034b50) {
    const comp = buf.readUInt32LE(i + 18), nlen = buf.readUInt16LE(i + 26), xlen = buf.readUInt16LE(i + 28);
    const name = buf.slice(i + 30, i + 30 + nlen).toString('utf8');
    const data = buf.slice(i + 30 + nlen + xlen, i + 30 + nlen + xlen + comp);
    out[name] = zlib.inflateRawSync(data).toString('utf8').replace(/^﻿/, '');
    i += 30 + nlen + xlen + comp;
  }
  return out;
}
function parseCSV(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let k = 0; k < text.length; k++) {
    const c = text[k];
    if (q) { if (c === '"') { if (text[k + 1] === '"') { cell += '"'; k++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\r') { /* skip */ }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
const table = (files, name) => { const r = parseCSV(files[name + '.csv']); const h = r[0]; return r.slice(1).map((x) => Object.fromEntries(h.map((k, i) => [k, x[i]]))); };

async function main() {
  const store = makeStore();
  await store.init();
  const ENGINE = engineInfo();
  assert.ok(ENGINE.locked, 'engine must be locked for research mode');
  const game = new Game(store, { superAdmins: ['prof@x.edu'], engine: ENGINE });
  const research = new Research(store, game, { researchers: ['arief@x.edu'], engine: ENGINE, secret: 'test' });
  game.isResearcher = (e) => research.isResearcher(e);
  game.onResearchEvent = (s, e, n, p) => research.serverEvent(s, e, n, p);
  game.decorateView = (s, e, v) => { if (v.role === 'player') v.research = research.viewFor(s, e); };

  const prof = { email: 'prof@x.edu', name: 'Prof' };
  const P = ['ana', 'budi', 'citra', 'dewi', 'eko'].map((n) => ({ email: n + '@student.x.edu', name: n }));

  // An unlocked engine refuses research mode
  const gUnlocked = new Game(store, { superAdmins: ['prof@x.edu'], engine: Object.assign({}, ENGINE, { locked: false }) });
  await assert.rejects(gUnlocked.createSession(prof, { name: 'x', mode: 'multi', settings: { research: { on: true } } }), /engine_unlocked/);

  // Two teams: team 1 all consent (ana, budi); team 2 mixed (citra yes, dewi no); eko joins and never answers
  const s = await game.createSession(prof, { name: 'MBA test', mode: 'multi', settings: { teamCount: 2, rounds: 8, seed: 5, research: { on: true, group: 'student', cohort: 'Pilot 2027-1' } } });
  assert.strictEqual(s.engine.version, E.ENGINE_VERSION);
  assert.strictEqual(s.engine.hash, ENGINE.hash);
  assert.deepStrictEqual(s.settings.research.expectRounds, [1, 4, 7]);
  for (const p of P) await game.join(p, s.code);
  game.moveToTeam(s, P[0].email, s.teams[0].id); game.moveToTeam(s, P[1].email, s.teams[0].id);
  game.moveToTeam(s, P[2].email, s.teams[1].id); game.moveToTeam(s, P[3].email, s.teams[1].id);
  for (const p of P) await research.load(s, p.email);

  // RES-1: consent is asked, and saying no does not block anything
  assert.strictEqual(game.viewFor(s, P[0].email).research.consent, null);
  await research.consent(s, P[0].email, true, 'en');
  await research.consent(s, P[1].email, true, 'id');
  await research.consent(s, P[2].email, true, 'en');
  await research.consent(s, P[3].email, false, 'en');
  assert.strictEqual(game.viewFor(s, P[3].email).research.consent, false);
  await assert.rejects(research.consent(s, prof.email, true, 'en'), /not_allowed/);

  // RES-10: staff views carry no research status
  const sv = game.viewFor(s, prof.email);
  assert.ok(!('research' in sv), 'staff view must not include research status');
  assert.ok(!JSON.stringify(sv).includes('"consent"'), 'staff view must not mention consent');
  assert.ok(sv.engine && sv.engine.version === E.ENGINE_VERSION && sv.engine.matchesCurrent);

  // RES-3: surveys validate against the content file
  const pre = {};
  for (const ins of SURVEYS.instruments.filter((x) => x.phase === 'pre' || x.phase === 'both')) for (const it of ins.items) {
    const type = it.type || ins.type || 'choice';
    pre[it.id] = type === 'likert7' ? 5 : type === 'number' ? 4 : 1;
  }
  pre.quiz_3 = 2; // correct
  await research.answer(s, P[0].email, { phase: 'pre', answers: pre, lang: 'en' });
  await research.answer(s, P[1].email, { phase: 'pre', answers: { pie_1: 7, profile_group: 0 }, lang: 'id' });
  await research.answer(s, P[2].email, { phase: 'pre', skipped: true });
  await assert.rejects(research.answer(s, P[3].email, { phase: 'pre', answers: { pie_1: 3 } }), /no_consent/);
  await assert.rejects(research.answer(s, P[1].email, { phase: 'post', answers: { pie_1: 9 } }), /bad_answer/);
  await assert.rejects(research.answer(s, P[1].email, { phase: 'post', answers: { not_an_item: 1 } }), /bad_answer/);
  await assert.rejects(research.answer(s, P[1].email, { phase: 'round', round: 2, answers: { expect_sites: 100 } }), /bad_answer/);
  const v0 = game.viewFor(s, P[0].email).research;
  assert.strictEqual(v0.progress.pre, 'done');

  // Play the game; consenting players produce server events, the non-consenting one does not
  game.startGame(s, prof.email);
  const strat = (g) => { const d = E.blankDecision(); d.primary = E.cellIdx(0, 1); d.ads = 150; d.sales = 150; d.rdCompat = 100; d.price = 6000; d.capacityAdd = 200; return d; };
  for (let r = 1; r <= 8; r++) {
    if (r === 1 || r === 4 || r === 7) await research.answer(s, P[0].email, { phase: 'round', round: r, answers: { expect_sites: 1000 * r, expect_risk: 2 }, lang: 'en' });
    s.teams.forEach((t, i) => {
      const cap = t.captain, d = strat();
      for (const k of ['primary', 'ads', 'sales', 'rdCompat', 'price', 'capacityAdd']) game.setDraft(s, cap, k === 'primary' ? 'targets' : k, k === 'primary' ? [d.primary] : d[k]);
      game.setDraft(s, i === 0 ? P[1].email : P[3].email, 'ads', 160);
    });
    s.teams.forEach((t) => { if (!t.submitted) game.submit(s, t.captain, true); });
    if (s.phase === 'results') game.nextRound(s, prof.email);
  }
  assert.strictEqual(s.status, 'finished');
  game.setReflection(s, P[0].email, 0, 'We focused on buildings.');
  game.setReflection(s, P[2].email, 0, 'Team two reflection.');
  await research.answer(s, P[0].email, { phase: 'post', answers: { quiz_1: 2, react_learn_1: 6 }, lang: 'en' });

  // RES-4: client events, filtered to the allowlist and to consenting players
  research.logClient(s, P[0].email, [{ e: 'screen', p: { name: 'decide:mkt' }, t: Date.now() }, { e: 'evil', p: {} }, { e: 'lang', p: { to: 'id' }, t: Date.now() }]);
  research.logClient(s, P[3].email, [{ e: 'screen', p: { name: 'decide:mkt' }, t: Date.now() }]);
  await research.flush();

  // Instructors cannot delete a research session; researchers can list and export it
  await assert.rejects(game.deleteSession(s, prof.email), /research_locked/);
  const list = await research.listSessions();
  assert.strictEqual(list.length, 1);
  assert.strictEqual(list[0].consented, 3);
  assert.strictEqual(list[0].declined, 1);
  assert.ok(list[0].engineMatches);

  // RES-6 / RES-7: the export
  const files = unzip(await research.exportZip());
  const names = Object.keys(files).sort();
  assert.deepStrictEqual(names, ['README.txt', 'data_dictionary.csv'].concat(TABLES.map((t) => t.name + '.csv')).sort());
  const all = Object.values(files).join('\n');
  for (const p of P.concat([prof])) assert.ok(!all.includes(p.email), 'export must never contain an email: ' + p.email);
  for (const t of TABLES) {
    const rows = parseCSV(files[t.name + '.csv']);
    assert.deepStrictEqual(rows[0], t.columns.map((c) => c[0]), 'header of ' + t.name);
    rows.slice(1).forEach((r, k) => assert.strictEqual(r.length, rows[0].length, `${t.name} row ${k + 1} has ${r.length} cells, header has ${rows[0].length}`));
  }
  const dict = parseCSV(files['data_dictionary.csv']);
  assert.strictEqual(dict.length - 1, TABLES.reduce((n, t) => n + t.columns.length, 0));

  const sessions = table(files, 'sessions');
  assert.strictEqual(sessions.length, 1);
  assert.strictEqual(sessions[0].engine_version, E.ENGINE_VERSION);
  assert.strictEqual(sessions[0].engine_hash, ENGINE.hash);
  assert.strictEqual(sessions[0].engine_matches_current, 'true');
  assert.strictEqual(sessions[0].cohort, 'Pilot 2027-1');
  assert.strictEqual(sessions[0].consented, '3');

  const parts = table(files, 'participants');
  assert.strictEqual(parts.length, 3, 'only the three consenting players');
  assert.ok(parts.every((p) => /^r_/.test(p.research_id)));
  const teams = table(files, 'teams');
  assert.strictEqual(teams.length, 2);
  const t1 = teams.find((t) => t.team_id === s.teams[0].id), t2 = teams.find((t) => t.team_id === s.teams[1].id);
  assert.strictEqual(t1.all_consented, 'true');
  assert.strictEqual(t2.all_consented, 'false');
  assert.strictEqual(t2.member_research_ids.split('|').length, 1);

  const dec = table(files, 'round_decisions'), out = table(files, 'round_outcomes');
  assert.strictEqual(dec.length, 8, 'decisions only for the all-consenting team');
  assert.ok(dec.every((r) => r.team_id === s.teams[0].id));
  assert.strictEqual(out.length, 8);
  assert.ok(dec.every((r) => r.opened_at && r.submitted_at && +r.time_to_submit_s >= 0 && +r.draft_edits >= 7), 'timing and draft counts recorded');
  assert.ok(dec.every((r) => r.submitted_by === t1.captain_research_id));
  assert.strictEqual(dec[0].primary_cell, 'bld_ea');
  assert.ok(+out[7].active > 0 && out[7].adopters_bld_ea !== '');
  const refl = table(files, 'reflections');
  assert.strictEqual(refl.length, 1);
  assert.strictEqual(refl[0].text, 'We focused on buildings.');

  const surv = table(files, 'survey_responses');
  const rids = new Set(parts.map((p) => p.research_id));
  assert.ok(surv.every((r) => rids.has(r.research_id)));
  const q3 = surv.find((r) => r.item_id === 'quiz_3' && r.phase === 'pre');
  assert.strictEqual(q3.correct, 'true');
  assert.strictEqual(surv.filter((r) => r.phase === 'round').length, 6);
  assert.ok(surv.find((r) => r.item_id === 'pie_3').reverse === 'true');
  assert.ok(surv.every((r) => r.survey_status === SURVEYS.status));

  const ev = table(files, 'ui_events');
  assert.ok(ev.every((r) => rids.has(r.research_id)), 'only consenting players in the interaction log');
  assert.ok(ev.some((r) => r.event === 'draft_edit' && r.source === 'server'));
  assert.ok(ev.some((r) => r.event === 'screen' && r.source === 'client'));
  assert.ok(!ev.some((r) => r.event === 'evil'));
  assert.ok(ev.filter((r) => r.event === 'draft_edit').every((r) => r.round !== ''));

  // RES-9: withdrawing deletes the player's research data
  const ridAna = parts.find((p) => p.lang === 'en' && table(files, 'survey_responses').some((x) => x.research_id === p.research_id && x.item_id === 'quiz_3')).research_id;
  await research.consent(s, P[0].email, false, 'en');
  const files2 = unzip(await research.exportZip([s.id]));
  assert.ok(!files2['survey_responses.csv'].includes(ridAna));
  assert.ok(!files2['ui_events.csv'].includes(ridAna));
  assert.strictEqual(table(files2, 'participants').length, 2);
  assert.strictEqual(table(files2, 'round_decisions').length, 0, 'team 1 is no longer all-consenting');

  // Deleting a player's data removes their research identity too
  await research.deleteForEmail(P[1].email);
  assert.strictEqual(await store.researchIdentity(s.id, P[1].email), null);

  await game.flushAll();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('research mode: consent, surveys, interaction log, export and team-consent rule all pass');
}
main().catch((e) => { console.error(e); fs.rmSync(dir, { recursive: true, force: true }); process.exit(1); });
