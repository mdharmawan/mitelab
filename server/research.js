/* Research mode (PRD Addendum B): consent, pseudonymous ids, surveys, interaction log and the research export.
 *
 *   RES-1  consent is separate from play; saying no never blocks the game
 *   RES-2  research_id is random; only research_identity links it to an email, and the export never reads emails
 *   RES-3  surveys are validated against public/content/surveys.js; item ids are the same in both languages
 *   RES-4  client and server interaction events, batched
 *   RES-6  research export as a ZIP of CSV files with stable English keys and a data dictionary
 *   RES-7  only consenting players' rows; team-level rows only for teams where every member agreed
 *   RES-9  switching consent to no deletes the player's research data
 *   RES-10 instructors never see who consented (nothing here is sent to staff views)
 */
'use strict';
const crypto = require('crypto');
const zlib = require('zlib');
const { engineFor } = require('./engine-info.js');
const SURVEYS = require('../public/content/surveys.js');
const KEYS = require('./survey-keys.js');
const { TABLES, UI_EVENTS, SERVER_EVENTS, dictionaryRows, tableCols } = require('./research-schema.js');

class ResearchError extends Error { constructor(code) { super(code); this.code = code; } }
const fail = (code) => { throw new ResearchError(code); };
const GROUPS = ['student', 'practitioner', 'umkm', 'other'];

// ---------- survey content lookups ----------
function instrumentsFor(phase) {
  return SURVEYS.instruments.filter((ins) => ins.phase === phase || (ins.phase === 'both' && (phase === 'pre' || phase === 'post')));
}
function findItem(phase, itemId) {
  for (const ins of instrumentsFor(phase)) for (const it of ins.items) if (it.id === itemId) return { ins, it };
  return null;
}
function itemType(ins, it) { return it.type || ins.type || 'choice'; }
function cleanValue(ins, it, raw) {
  const type = itemType(ins, it);
  if (raw == null || raw === '') return null;
  const x = Number(raw);
  if (!isFinite(x)) return undefined;
  if (type === 'likert7') return Number.isInteger(x) && x >= 1 && x <= 7 ? x : undefined;
  if (type === 'choice') return Number.isInteger(x) && x >= 0 && x < (it.options.en || []).length ? x : undefined;
  if (type === 'number') return x >= (it.min != null ? it.min : -1e12) && x <= (it.max != null ? it.max : 1e12) ? Math.round(x * 100) / 100 : undefined;
  return undefined;
}

// ---------- CSV and ZIP ----------
function csvCell(v) {
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') v = JSON.stringify(v);
  const s = String(v);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
const toCSV = (rows) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xFFFFFFFF; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
// Minimal ZIP writer (deflate), enough for a handful of CSV files
function zip(files) {
  const parts = [], central = [];
  let offset = 0;
  const d = new Date(), dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data, 'utf8');
    const comp = zlib.deflateRawSync(data);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8);
    local.writeUInt16LE(dosTime, 10); local.writeUInt16LE(dosDate, 12); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
    parts.push(local, name, comp);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8); cen.writeUInt16LE(8, 10);
    cen.writeUInt16LE(dosTime, 12); cen.writeUInt16LE(dosDate, 14); cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(comp.length, 20);
    cen.writeUInt32LE(data.length, 24); cen.writeUInt16LE(name.length, 28); cen.writeUInt32LE(offset, 42);
    central.push(cen, name);
    offset += 30 + name.length + comp.length;
  }
  const cenSize = central.reduce((s, b) => s + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cenSize, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat(parts.concat(central, [end]));
}

const iso = (t) => (t == null ? null : new Date(t).toISOString());
const cellKeyIn = (E) => (i) => (i == null ? '' : E.VERTICALS[E.cellV(i)].id + '_' + E.CATEGORIES[E.cellC(i)].id);

class Research {
  constructor(store, game, opts) {
    this.store = store;
    this.game = game;
    this.researchers = (opts.researchers || []).map((e) => e.toLowerCase());
    this.engine = opts.engine;                                   // main edition
    this.engines = Object.assign({ main: opts.engine }, opts.engines || {});
    this.secret = opts.secret || 'dev-secret';
    this.cache = new Map();   // sessionId|email -> { researchId, consent, consentVersion, progress }
    this.queue = [];
    this.flushTimer = null;
  }
  isResearcher(email) { return !!email && this.researchers.includes(String(email).toLowerCase()); }
  enabled(s) { return !!(s && s.kind !== 'practice' && s.settings && s.settings.research && s.settings.research.on); }
  key(s, email) { return s.id + '|' + email; }

  // ----- status per player -----
  async load(s, email) {
    if (!this.enabled(s)) return null;
    const k = this.key(s, email);
    if (this.cache.has(k)) return this.cache.get(k);
    const st = { researchId: null, consent: null, consentVersion: null, progress: {} };
    const rid = await this.store.researchIdentity(s.id, email);
    if (rid) {
      const p = await this.store.researchGetParticipant(rid);
      st.researchId = rid;
      if (p) { st.consent = p.consent; st.consentVersion = p.consent_version; st.progress = p.progress || {}; }
    }
    this.cache.set(k, st);
    return st;
  }
  // What a player's client needs (never sent to instructors or assistants)
  viewFor(s, email) {
    if (!this.enabled(s)) return null;
    const st = this.cache.get(this.key(s, email)) || { consent: null, progress: {} };
    const r = s.settings.research;
    return { on: true, consent: st.consent, consentVersion: SURVEYS.consent.version, surveyStatus: SURVEYS.status,
      expectRounds: r.expectRounds || [], progress: st.consent ? st.progress : {} };
  }

  async consent(s, email, yes, lang) {
    if (!this.enabled(s)) fail('research_off');
    if (this.game.roleIn(s, email) !== 'player') fail('not_allowed');
    const st = await this.load(s, email);
    if (!st.researchId) st.researchId = await this.store.researchCreateIdentity('r_' + crypto.randomBytes(8).toString('base64url'), s.id, email);
    yes = !!yes;
    if (!yes && st.consent === true) await this.store.researchDeleteData(st.researchId); // withdrawal deletes research data (RES-9)
    await this.store.researchSetConsent(st.researchId, s.id, yes, SURVEYS.consent.version, lang === 'id' ? 'id' : 'en');
    st.consent = yes; st.consentVersion = SURVEYS.consent.version;
    if (!yes) st.progress = {};
    if (yes) this.serverEvent(s, email, 'survey_open', { consent: true });
    return st;
  }

  // answers: { item_id: value }; skipped: true marks the whole step as skipped
  async answer(s, email, { phase, round, answers, skipped, lang }) {
    if (!this.enabled(s)) fail('research_off');
    const st = await this.load(s, email);
    if (!st || st.consent !== true) fail('no_consent');
    if (!['pre', 'round', 'post'].includes(phase)) fail('bad_answer');
    lang = lang === 'id' ? 'id' : 'en';
    let r = null;
    if (phase === 'round') {
      r = Math.round(+round);
      if (!(s.settings.research.expectRounds || []).includes(r)) fail('bad_answer');
    }
    const prog = Object.assign({ rounds: {} }, st.progress || {});
    prog.rounds = Object.assign({}, prog.rounds || {});
    const already = phase === 'round' ? prog.rounds[r] : prog[phase];
    if (already) return st; // answering twice is a no-op
    const rows = [];
    if (!skipped) {
      for (const [itemId, raw] of Object.entries(answers || {})) {
        const hit = findItem(phase, itemId);
        if (!hit) fail('bad_answer');
        const v = cleanValue(hit.ins, hit.it, raw);
        if (v === undefined) fail('bad_answer');
        if (v === null) continue; // left blank: no row
        rows.push({ research_id: st.researchId, session_id: s.id, instrument: hit.ins.id, item_id: itemId, phase, round: r, value: String(v),
          lang, survey_version: SURVEYS.version, survey_status: SURVEYS.status });
      }
    }
    await this.store.researchAddSurvey(rows);
    if (phase === 'round') prog.rounds[r] = skipped ? 'skipped' : 'done'; else prog[phase] = skipped ? 'skipped' : 'done';
    st.progress = prog;
    await this.store.researchSetProgress(st.researchId, prog);
    if (skipped) this.serverEvent(s, email, 'survey_skip', { phase, round: r });
    return st;
  }

  // ----- interaction log -----
  context(s, email) {
    let round = null;
    try {
      const i = this.game.teamOf(s, email);
      if (i >= 0 && s.status !== 'lobby') round = Math.min(this.game.teamState(s, i).round, s.settings.rounds);
    } catch (e) { /* no market yet */ }
    return { run_id: this.game.run(s).id, round };
  }
  logClient(s, email, events, clockOffset) {
    const st = this.cache.get(this.key(s, email));
    if (!st || st.consent !== true || !Array.isArray(events)) return 0;
    const ctx = this.context(s, email);
    let n = 0;
    for (const ev of events.slice(0, 200)) {
      if (!ev || !UI_EVENTS.includes(ev.e)) continue;
      let payload = ev.p && typeof ev.p === 'object' ? ev.p : {};
      if (JSON.stringify(payload).length > 600) payload = { truncated: true };
      const t = +ev.t;
      const at = isFinite(t) && Math.abs(t - Date.now()) < 864e5 ? new Date(t) : new Date();
      this.queue.push({ research_id: st.researchId, session_id: s.id, run_id: ctx.run_id, round: ctx.round, event: ev.e, payload, at_client: at, source: 'client' });
      n++;
    }
    this.scheduleFlush();
    return n;
  }
  serverEvent(s, email, name, payload) {
    if (!this.enabled(s) || !SERVER_EVENTS.concat(['survey_open', 'survey_skip']).includes(name)) return;
    const st = this.cache.get(this.key(s, email));
    if (!st || st.consent !== true) return;
    const ctx = this.context(s, email);
    this.queue.push({ research_id: st.researchId, session_id: s.id, run_id: ctx.run_id, round: ctx.round, event: name, payload: payload || {}, at_client: new Date(), source: 'server' });
    this.scheduleFlush();
  }
  scheduleFlush() { if (!this.flushTimer) this.flushTimer = setTimeout(() => { this.flushTimer = null; this.flush().catch((e) => console.error('research flush failed', e.message)); }, 1500); }
  async flush() { const rows = this.queue.splice(0); if (rows.length) await this.store.researchAddEvents(rows); }

  async deleteForEmail(email) {
    for (const k of Array.from(this.cache.keys())) if (k.endsWith('|' + email)) this.cache.delete(k);
    await this.store.researchDeleteForEmail(email);
  }

  // ----- researcher views -----
  async listSessions() {
    const out = [];
    for (const doc of await this.store.listResearchSessions()) {
      const s = this.game.sessions.get(doc.id) || doc;
      const parts = await this.store.researchParticipants(s.id);
      const yes = parts.filter((p) => p.consent === true);
      out.push({ id: s.id, name: s.name, ownerName: s.ownerName, createdAt: s.createdAt, updatedAt: s.updatedAt, status: s.status, mode: s.mode,
        group: s.settings.research.group, cohort: s.settings.research.cohort, players: Object.keys(s.players || {}).length, teams: s.teams.length,
        consented: yes.length, declined: parts.filter((p) => p.consent === false).length,
        preDone: yes.filter((p) => (p.progress || {}).pre === 'done').length, postDone: yes.filter((p) => (p.progress || {}).post === 'done').length,
        edition: s.settings.edition || 'main',
        engine: s.engine || null, engineMatches: !!(s.engine && s.engine.hash === (this.engines[s.settings.edition === 'umkm' ? 'umkm' : 'main'] || this.engine).hash) });
    }
    return out;
  }

  // ----- export (RES-6, RES-7) -----
  async exportTables(sessionIds) {
    await this.flush();
    const T = {}; TABLES.forEach((t) => { T[t.name] = [tableCols(t.name)]; });
    const docs = (await this.store.listResearchSessions()).filter((d) => !sessionIds || sessionIds.includes(d.id));
    for (const doc of docs) {
      const s = this.game.sessions.get(doc.id) || doc;
      const parts = (await this.store.researchParticipants(s.id)).filter((p) => p.consent === true);
      const consenting = new Map(parts.map((p) => [p.research_id, p]));
      const ridOf = new Map();
      for (const x of await this.store.researchIdentitiesFor(s.id)) if (consenting.has(x.research_id)) ridOf.set(x.email, x.research_id);
      const rid = (email) => (email && ridOf.get(email)) || '';
      const st = s.settings, R = st.research;
      const E = engineFor(st.edition), umkm = E.EDITION === 'umkm';
      const cur = this.engines[umkm ? 'umkm' : 'main'] || this.engine;
      // sessions
      const teamMode = s.teams.some((t) => t.members.length > 1) ? 'team' : 'individual';
      T.sessions.push([s.id, iso(s.createdAt), umkm ? 'umkm' : 'main', umkm ? 'IDR_thousand' : 'USD_thousand', R.group, R.cohort, crypto.createHash('sha256').update(this.secret + '|' + s.owner).digest('hex').slice(0, 10),
        s.mode, teamMode, s.teams.length, Object.keys(s.players).length, parts.length, st.rounds, st.preset, st.seed, st.randomness, st.failures, st.hints, st.unlocks, st.timerMin,
        st.competitor.on ? `${st.competitor.round}:${E.VERTICALS[st.competitor.vertical].id}` : 'off', st.regulation.on ? String(st.regulation.round) : 'off',
        st.funding.mode === 'boom' || st.funding.mode === 'winter' ? `${st.funding.mode}:${st.funding.round}` : st.funding.mode,
        E.buildParams(st).startCash, (st.marketK || [0, 0, 0]).map((x, v) => x || E.VERTICALS[v].m / 1000).join('|'),
        E.buildParams(st).p0, E.buildParams(st).q0, st.lang, (R.expectRounds || []).join('|'),
        s.engine ? s.engine.version : 'unknown', s.engine ? s.engine.hash : '', cur.hash, !!(s.engine && s.engine.hash === cur.hash),
        SURVEYS.version, SURVEYS.status, s.status]);
      // participants
      for (const p of parts) {
        const email = Array.from(ridOf.entries()).find((e) => e[1] === p.research_id);
        const pl = email ? s.players[email[0]] : null;
        const team = pl && pl.teamId ? s.teams.find((t) => t.id === pl.teamId) : null;
        T.participants.push([p.research_id, s.id, team ? team.id : '', !!(team && email && team.captain === email[0]), p.consent_version, iso(p.consent_at), p.lang,
          (p.progress || {}).pre === 'done', (p.progress || {}).post === 'done']);
      }
      // teams
      const allOk = new Set();
      for (const t of s.teams) {
        const ids = t.members.map(rid).filter(Boolean);
        const all = t.members.length > 0 && ids.length === t.members.length;
        if (all) allOk.add(t.id);
        T.teams.push([s.id, t.id, t.n, t.members.length, ids.length, all, ids.join('|'), rid(t.captain)]);
      }
      // survey answers of consenting players
      for (const a of await this.store.researchSurvey(s.id)) {
        if (!consenting.has(a.research_id)) continue;
        const hit = findItem(a.phase, a.item_id);
        const correct = a.instrument === 'quiz' && KEYS[a.item_id] != null ? +a.value === KEYS[a.item_id] : null;
        T.survey_responses.push([a.research_id, s.id, a.instrument, a.item_id, a.phase, a.round, a.value, !!(hit && hit.it.reverse), correct, a.lang, a.survey_version, a.survey_status, iso(a.answered_at)]);
      }
      // interaction log of consenting players
      for (const ev of await this.store.researchEvents(s.id)) {
        if (!consenting.has(ev.research_id)) continue;
        T.ui_events.push([ev.research_id, s.id, ev.run_id, ev.round, ev.event, ev.payload, iso(ev.at_client), iso(ev.at_server), ev.source]);
      }
      // decisions, outcomes and events: rebuilt by replay; only teams where every member agreed
      if (s.status !== 'lobby') this.exportRuns(s, allOk, rid, T);
      for (const t of s.teams) if (allOk.has(t.id)) (t.reflection || []).forEach((txt, k) => { if (txt) T.reflections.push([s.id, t.id, k + 1, txt]); });
    }
    return T;
  }

  exportRuns(s, allOk, rid, T) {
    const scored = this.game.scoredRunIndex(s);
    const E = engineFor(s.settings.edition), umkm = E.EDITION === 'umkm', cellKey = cellKeyIn(E);
    const blank = (x) => (umkm ? x : null);
    s.runs.forEach((run, ri) => {
      const markets = s.mode === 'multi' ? [E.replay(s.settings, s.teams.length, run.rounds)]
        : s.teams.map((t, i) => E.replay(s.settings, 1, ((run.teamRounds || [])[i] || []).map((d) => [d])));
      s.teams.forEach((t, i) => {
        if (!allOk.has(t.id)) return;
        const g = s.mode === 'multi' ? markets[0].teams[i] : markets[i].teams[0];
        g.history.forEach((h) => {
          const base = [s.id, run.id, !!run.practice, ri === scored, t.id, h.round];
          const d = h.decision || {};
          const tm = s.mode === 'multi' ? ((run.timing || [])[h.round - 1] || [])[i] : (((run.teamTiming || [])[i] || [])[h.round - 1]);
          const timing = tm || {};
          if (!h.admin) {
            T.round_decisions.push(base.concat([cellKey(d.primary), (d.secondary || []).map(cellKey).join('|'), d.price, d.rdPerf, d.rdCompat, d.rdEase, d.rdRel, !!d.trial,
              d.ads, d.sales, d.refs, d.channels, d.qa, Math.round(d.capacityAdd || 0), blank(d.hire || 0), d.equity, d.debt, d.community, d.univ, d.tp, d.os,
              Object.keys(d.responses || {}).map((k) => k + ':' + d.responses[k]).join('|'),
              iso(timing.openedAt), iso(timing.submittedAt),
              timing.openedAt && timing.submittedAt ? Math.round((timing.submittedAt - timing.openedAt) / 100) / 10 : null,
              timing.edits != null ? timing.edits : null, rid(timing.submittedBy)]));
          }
          T.round_outcomes.push(base.concat([h.stage, Math.round(h.active), +h.adoption.toFixed(6),
            +(umkm ? h.score || 0 : h.adoption).toFixed(6), blank(h.health)]).concat(h.N.map((x) => Math.round(x))).concat([
            Math.round(h.newFromP || 0), Math.round(h.newFromQ || 0), Math.round(h.fromBacklog || 0), Math.round(h.demand || 0), Math.round(h.sold || 0), h.capacity,
            +(h.util || 0).toFixed(4), Math.round(h.lostDemand || 0), Math.round(h.churnedNow || 0), Math.round(h.compTaken || 0), Math.round(h.price || 0), Math.round(h.unitCost || 0),
            Math.round(h.revenue || 0), Math.round(h.cashEnd), Math.round(h.equity || 0), Math.round(h.debt || 0), +(h.ownership || 0).toFixed(4),
            ...h.wpV.map((x) => +x.toFixed(2)), +(h.risk || 0).toFixed(4), !!h.failed, h.chasmRound || null,
            blank(h.staffNext), blank(Math.round(h.receivablesNext || 0)), blank(h.hours ? Math.round(h.hours.needed) : null), blank(h.hours ? Math.round(h.hours.available) : null),
            blank(!!h.crunchNext), !!h.admin, !!h.trimmed]));
          (h.events || []).forEach((ev) => T.event_responses.push(base.concat([ev.type, ev.response, ev.cost || 0])));
        });
      });
    });
  }

  async exportZip(sessionIds) {
    const T = await this.exportTables(sessionIds);
    const files = [];
    const lockNote = (e, f) => (e.locked ? 'locked' : `NOT LOCKED (shared/${f}.js differs from shared/${f}.lock.json)`);
    const um = this.engines.umkm;
    files.push({ name: 'README.txt', data: [
      'Chasm & Curve research export (PRD Addendum B)',
      `Generated: ${new Date().toISOString()}`,
      `Engine (main edition): ${this.engine.version} · ${this.engine.hash} · ${lockNote(this.engine, 'engine')}`,
      ...(um ? [`Engine (UMKM Edition): ${um.version} · ${um.hash} · ${lockNote(um, 'engine-umkm')}`] : []),
      'Editions: sessions.edition says which engine a session used; money columns are in thousands of sessions.money_unit.',
      `Survey content: ${SURVEYS.version} (${SURVEYS.status})${SURVEYS.status === 'draft' ? ' · DRAFT: items are placeholders, not validated scales. Do not use them for hypothesis tests.' : ''}`,
      `Consent text: ${SURVEYS.consent.version}`,
      `Sessions: ${T.sessions.length - 1}`,
      '',
      'Only players who agreed to take part are included. Names and emails are never included.',
      'Team-level tables (round_decisions, round_outcomes, event_responses, reflections) include a team only when every member agreed (teams.all_consented).',
      'Outcomes are rebuilt by replaying decisions. Check sessions.engine_matches_current: false means this server runs a different engine from the one the players used.',
      'Column definitions: data_dictionary.csv. Encoding: UTF-8, comma-separated, ISO 8601 timestamps in UTC.',
      '',
    ].join('\r\n') });
    files.push({ name: 'data_dictionary.csv', data: '﻿' + toCSV(dictionaryRows()) });
    for (const t of TABLES) files.push({ name: t.name + '.csv', data: '﻿' + toCSV(T[t.name]) });
    return zip(files);
  }
}

module.exports = { Research, ResearchError, GROUPS, instrumentsFor, findItem, cleanValue, zip, crc32, toCSV };
