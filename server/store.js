/* Persistence. Postgres when DATABASE_URL is set (Render); JSON files otherwise (local testing).
 * Sessions are stored as one JSON document each; instructors and the audit log have their own tables.
 * Research data (PRD Addendum B) has its own tables. research_identity is the only place that links a
 * research_id to an email; the research export never reads it (RES-2). */
'use strict';
const fs = require('fs');
const path = require('path');

function pgStore(url) {
  const { Pool } = require('pg');
  const ssl = /localhost|127\.0\.0\.1/.test(url) ? false : { rejectUnauthorized: false };
  const pool = new Pool({ connectionString: url, ssl, max: 5 });
  return {
    kind: 'postgres',
    async init() {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS sessions (
          id TEXT PRIMARY KEY, code TEXT UNIQUE NOT NULL, owner TEXT NOT NULL,
          data JSONB NOT NULL, created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now());
        CREATE INDEX IF NOT EXISTS sessions_owner ON sessions(owner);
        CREATE TABLE IF NOT EXISTS instructors (
          email TEXT PRIMARY KEY, added_by TEXT, added_at TIMESTAMPTZ DEFAULT now());
        CREATE TABLE IF NOT EXISTS audit (
          id BIGSERIAL PRIMARY KEY, session_id TEXT, at TIMESTAMPTZ DEFAULT now(), actor TEXT, type TEXT, payload JSONB);
        CREATE INDEX IF NOT EXISTS audit_session ON audit(session_id, id);
        CREATE TABLE IF NOT EXISTS players (
          email TEXT PRIMARY KEY, name TEXT, lang TEXT, updated_at TIMESTAMPTZ DEFAULT now());
        CREATE TABLE IF NOT EXISTS research_identity (
          research_id TEXT PRIMARY KEY, session_id TEXT NOT NULL, email TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT now(),
          UNIQUE (session_id, email));
        CREATE INDEX IF NOT EXISTS research_identity_email ON research_identity(email);
        CREATE TABLE IF NOT EXISTS research_participants (
          research_id TEXT PRIMARY KEY, session_id TEXT NOT NULL, consent BOOLEAN, consent_version TEXT, consent_at TIMESTAMPTZ,
          lang TEXT, progress JSONB NOT NULL DEFAULT '{}'::jsonb);
        CREATE INDEX IF NOT EXISTS research_participants_session ON research_participants(session_id);
        CREATE TABLE IF NOT EXISTS research_survey (
          id BIGSERIAL PRIMARY KEY, research_id TEXT NOT NULL, session_id TEXT NOT NULL, instrument TEXT, item_id TEXT, phase TEXT,
          round INT, value TEXT, lang TEXT, survey_version TEXT, survey_status TEXT, answered_at TIMESTAMPTZ DEFAULT now());
        CREATE INDEX IF NOT EXISTS research_survey_session ON research_survey(session_id, id);
        CREATE INDEX IF NOT EXISTS research_survey_rid ON research_survey(research_id);
        CREATE TABLE IF NOT EXISTS research_events (
          id BIGSERIAL PRIMARY KEY, research_id TEXT NOT NULL, session_id TEXT NOT NULL, run_id INT, round INT, event TEXT,
          payload JSONB, at_client TIMESTAMPTZ, at_server TIMESTAMPTZ DEFAULT now(), source TEXT);
        CREATE INDEX IF NOT EXISTS research_events_session ON research_events(session_id, id);
        CREATE INDEX IF NOT EXISTS research_events_rid ON research_events(research_id);`);
    },
    async getSession(id) { const r = await pool.query('SELECT data FROM sessions WHERE id=$1', [id]); return r.rows[0] ? r.rows[0].data : null; },
    async getSessionByCode(code) { const r = await pool.query('SELECT data FROM sessions WHERE code=$1', [code]); return r.rows[0] ? r.rows[0].data : null; },
    async saveSession(s) {
      await pool.query(`INSERT INTO sessions (id, code, owner, data, updated_at) VALUES ($1,$2,$3,$4, now())
        ON CONFLICT (id) DO UPDATE SET data=EXCLUDED.data, updated_at=now()`, [s.id, s.code, s.owner, s]);
    },
    async deleteSession(id) { await pool.query('DELETE FROM sessions WHERE id=$1', [id]); await pool.query('DELETE FROM audit WHERE session_id=$1', [id]); },
    async listSessionsFor(email) {
      const r = await pool.query(`SELECT data FROM sessions WHERE owner=$1 OR data->'tas' ? $1 OR data->'players' ? $1 ORDER BY updated_at DESC LIMIT 200`, [email]);
      return r.rows.map((x) => x.data);
    },
    async listInstructors() { const r = await pool.query('SELECT email, added_by, added_at FROM instructors ORDER BY email'); return r.rows; },
    async addInstructor(email, by) { await pool.query('INSERT INTO instructors (email, added_by) VALUES ($1,$2) ON CONFLICT DO NOTHING', [email, by]); },
    async removeInstructor(email) { await pool.query('DELETE FROM instructors WHERE email=$1', [email]); },
    async audit(sessionId, actor, type, payload) { await pool.query('INSERT INTO audit (session_id, actor, type, payload) VALUES ($1,$2,$3,$4)', [sessionId, actor, type, payload || {}]); },
    async getAudit(sessionId) { const r = await pool.query('SELECT at, actor, type, payload FROM audit WHERE session_id=$1 ORDER BY id', [sessionId]); return r.rows; },
    async getPlayer(email) { const r = await pool.query('SELECT name, lang FROM players WHERE email=$1', [email]); return r.rows[0] || null; },
    async savePlayer(email, name, lang) {
      await pool.query(`INSERT INTO players (email, name, lang, updated_at) VALUES ($1,$2,$3, now())
        ON CONFLICT (email) DO UPDATE SET name=COALESCE(EXCLUDED.name, players.name), lang=COALESCE(EXCLUDED.lang, players.lang), updated_at=now()`, [email, name, lang]);
    },
    async deletePlayerData(email) { await pool.query('DELETE FROM players WHERE email=$1', [email]); },
    // ----- research -----
    async listResearchSessions() {
      const r = await pool.query(`SELECT data FROM sessions WHERE data->'settings'->'research'->>'on' = 'true' ORDER BY updated_at DESC LIMIT 1000`);
      return r.rows.map((x) => x.data);
    },
    async researchIdentity(sessionId, email) {
      const r = await pool.query('SELECT research_id FROM research_identity WHERE session_id=$1 AND email=$2', [sessionId, email]);
      return r.rows[0] ? r.rows[0].research_id : null;
    },
    async researchCreateIdentity(researchId, sessionId, email) {
      await pool.query('INSERT INTO research_identity (research_id, session_id, email) VALUES ($1,$2,$3) ON CONFLICT (session_id, email) DO NOTHING', [researchId, sessionId, email]);
      return this.researchIdentity(sessionId, email);
    },
    async researchIdentitiesFor(sessionId) {
      const r = await pool.query('SELECT research_id, email FROM research_identity WHERE session_id=$1', [sessionId]);
      return r.rows;
    },
    async researchGetParticipant(researchId) {
      const r = await pool.query('SELECT research_id, session_id, consent, consent_version, consent_at, lang, progress FROM research_participants WHERE research_id=$1', [researchId]);
      return r.rows[0] || null;
    },
    async researchSetConsent(researchId, sessionId, consent, version, lang) {
      await pool.query(`INSERT INTO research_participants (research_id, session_id, consent, consent_version, consent_at, lang) VALUES ($1,$2,$3,$4, now(), $5)
        ON CONFLICT (research_id) DO UPDATE SET consent=EXCLUDED.consent, consent_version=EXCLUDED.consent_version, consent_at=EXCLUDED.consent_at, lang=EXCLUDED.lang,
          progress=CASE WHEN EXCLUDED.consent THEN research_participants.progress ELSE '{}'::jsonb END`, [researchId, sessionId, consent, version, lang]);
    },
    async researchSetProgress(researchId, progress) { await pool.query('UPDATE research_participants SET progress=$2 WHERE research_id=$1', [researchId, progress]); },
    async researchParticipants(sessionId) {
      const r = await pool.query('SELECT research_id, session_id, consent, consent_version, consent_at, lang, progress FROM research_participants WHERE session_id=$1', [sessionId]);
      return r.rows;
    },
    async researchAddSurvey(rows) {
      for (const x of rows) {
        await pool.query(`INSERT INTO research_survey (research_id, session_id, instrument, item_id, phase, round, value, lang, survey_version, survey_status)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [x.research_id, x.session_id, x.instrument, x.item_id, x.phase, x.round, x.value, x.lang, x.survey_version, x.survey_status]);
      }
    },
    async researchSurvey(sessionId) {
      const r = await pool.query('SELECT research_id, session_id, instrument, item_id, phase, round, value, lang, survey_version, survey_status, answered_at FROM research_survey WHERE session_id=$1 ORDER BY id', [sessionId]);
      return r.rows;
    },
    async researchAddEvents(rows) {
      if (!rows.length) return;
      const vals = [], args = [];
      rows.forEach((x, i) => {
        const b = i * 9;
        vals.push(`($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7},$${b + 8},$${b + 9})`);
        args.push(x.research_id, x.session_id, x.run_id, x.round, x.event, x.payload || {}, x.at_client, x.at_server || new Date(), x.source);
      });
      await pool.query(`INSERT INTO research_events (research_id, session_id, run_id, round, event, payload, at_client, at_server, source) VALUES ${vals.join(',')}`, args);
    },
    async researchEvents(sessionId) {
      const r = await pool.query('SELECT research_id, session_id, run_id, round, event, payload, at_client, at_server, source FROM research_events WHERE session_id=$1 ORDER BY id', [sessionId]);
      return r.rows;
    },
    async researchDeleteData(researchId) {
      await pool.query('DELETE FROM research_survey WHERE research_id=$1', [researchId]);
      await pool.query('DELETE FROM research_events WHERE research_id=$1', [researchId]);
    },
    async researchDeleteForEmail(email) {
      const r = await pool.query('SELECT research_id FROM research_identity WHERE email=$1', [email]);
      for (const { research_id: id } of r.rows) {
        await this.researchDeleteData(id);
        await pool.query('DELETE FROM research_participants WHERE research_id=$1', [id]);
      }
      await pool.query('DELETE FROM research_identity WHERE email=$1', [email]);
    },
  };
}

function fileStore(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const f = (name) => path.join(dir, name);
  const readJSON = (name, dflt) => { try { return JSON.parse(fs.readFileSync(f(name), 'utf8')); } catch (e) { return dflt; } };
  const writeJSON = (name, v) => { const tmp = f(name + '.tmp'); fs.writeFileSync(tmp, JSON.stringify(v)); fs.renameSync(tmp, f(name)); };
  const sessFile = (id) => 'session-' + id.replace(/[^a-zA-Z0-9-]/g, '') + '.json';
  const readLines = (name) => { try { return fs.readFileSync(f(name), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch (e) { return []; } };
  return {
    kind: 'files',
    async init() {},
    async getSession(id) { return readJSON(sessFile(id), null); },
    async getSessionByCode(code) {
      for (const n of fs.readdirSync(dir)) if (n.startsWith('session-') && n.endsWith('.json')) { const s = readJSON(n, null); if (s && s.code === code) return s; }
      return null;
    },
    async saveSession(s) { s.updatedAt = Date.now(); writeJSON(sessFile(s.id), s); },
    async deleteSession(id) { try { fs.unlinkSync(f(sessFile(id))); } catch (e) { /* gone */ } },
    async listSessionsFor(email) {
      const out = [];
      for (const n of fs.readdirSync(dir)) if (n.startsWith('session-') && n.endsWith('.json')) {
        const s = readJSON(n, null);
        if (s && (s.owner === email || (s.tas || {})[email] || (s.players || {})[email])) out.push(s);
      }
      return out.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    },
    async listInstructors() { return readJSON('instructors.json', []); },
    async addInstructor(email, by) { const l = readJSON('instructors.json', []); if (!l.some((x) => x.email === email)) l.push({ email, added_by: by, added_at: new Date().toISOString() }); writeJSON('instructors.json', l); },
    async removeInstructor(email) { writeJSON('instructors.json', readJSON('instructors.json', []).filter((x) => x.email !== email)); },
    async audit(sessionId, actor, type, payload) { fs.appendFileSync(f('audit.jsonl'), JSON.stringify({ session_id: sessionId, at: new Date().toISOString(), actor, type, payload }) + '\n'); },
    async getAudit(sessionId) {
      try { return fs.readFileSync(f('audit.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((x) => x.session_id === sessionId); } catch (e) { return []; }
    },
    async getPlayer(email) { return readJSON('players.json', {})[email] || null; },
    async savePlayer(email, name, lang) { const p = readJSON('players.json', {}); p[email] = Object.assign(p[email] || {}, name ? { name } : {}, lang ? { lang } : {}); writeJSON('players.json', p); },
    async deletePlayerData(email) { const p = readJSON('players.json', {}); delete p[email]; writeJSON('players.json', p); },
    // ----- research (local testing only; Postgres in production) -----
    async listResearchSessions() {
      const out = [];
      for (const n of fs.readdirSync(dir)) if (n.startsWith('session-') && n.endsWith('.json')) {
        const s = readJSON(n, null);
        if (s && s.settings && s.settings.research && s.settings.research.on) out.push(s);
      }
      return out.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    },
    async researchIdentity(sessionId, email) {
      const x = readJSON('research.json', { identity: {}, participants: {} }).identity;
      const hit = Object.keys(x).find((id) => x[id].session_id === sessionId && x[id].email === email);
      return hit || null;
    },
    async researchCreateIdentity(researchId, sessionId, email) {
      const existing = await this.researchIdentity(sessionId, email);
      if (existing) return existing;
      const r = readJSON('research.json', { identity: {}, participants: {} });
      r.identity[researchId] = { session_id: sessionId, email, created_at: new Date().toISOString() };
      writeJSON('research.json', r);
      return researchId;
    },
    async researchIdentitiesFor(sessionId) {
      const x = readJSON('research.json', { identity: {}, participants: {} }).identity;
      return Object.keys(x).filter((id) => x[id].session_id === sessionId).map((id) => ({ research_id: id, email: x[id].email }));
    },
    async researchGetParticipant(researchId) { const p = readJSON('research.json', { identity: {}, participants: {} }).participants[researchId]; return p ? Object.assign({ research_id: researchId }, p) : null; },
    async researchSetConsent(researchId, sessionId, consent, version, lang) {
      const r = readJSON('research.json', { identity: {}, participants: {} });
      const prev = r.participants[researchId] || {};
      r.participants[researchId] = { session_id: sessionId, consent, consent_version: version, consent_at: new Date().toISOString(), lang, progress: consent ? (prev.progress || {}) : {} };
      writeJSON('research.json', r);
    },
    async researchSetProgress(researchId, progress) { const r = readJSON('research.json', { identity: {}, participants: {} }); if (r.participants[researchId]) { r.participants[researchId].progress = progress; writeJSON('research.json', r); } },
    async researchParticipants(sessionId) {
      const p = readJSON('research.json', { identity: {}, participants: {} }).participants;
      return Object.keys(p).filter((id) => p[id].session_id === sessionId).map((id) => Object.assign({ research_id: id }, p[id]));
    },
    async researchAddSurvey(rows) { const now = new Date().toISOString(); rows.forEach((x) => fs.appendFileSync(f('research_survey.jsonl'), JSON.stringify(Object.assign({ answered_at: now }, x)) + '\n')); },
    async researchSurvey(sessionId) { return readLines('research_survey.jsonl').filter((x) => x.session_id === sessionId); },
    async researchAddEvents(rows) { const now = new Date().toISOString(); rows.forEach((x) => fs.appendFileSync(f('research_events.jsonl'), JSON.stringify(Object.assign({ at_server: now }, x)) + '\n')); },
    async researchEvents(sessionId) { return readLines('research_events.jsonl').filter((x) => x.session_id === sessionId); },
    async researchDeleteData(researchId) {
      for (const n of ['research_survey.jsonl', 'research_events.jsonl']) {
        const keep = readLines(n).filter((x) => x.research_id !== researchId);
        fs.writeFileSync(f(n), keep.map((x) => JSON.stringify(x) + '\n').join(''));
      }
    },
    async researchDeleteForEmail(email) {
      const r = readJSON('research.json', { identity: {}, participants: {} });
      for (const id of Object.keys(r.identity)) if (r.identity[id].email === email) { await this.researchDeleteData(id); delete r.identity[id]; delete r.participants[id]; }
      writeJSON('research.json', r);
    },
  };
}

module.exports = function makeStore() {
  if (process.env.DATABASE_URL) return pgStore(process.env.DATABASE_URL);
  return fileStore(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
};
