/* Research mode on the client (PRD Addendum B): consent, surveys, the expectation questions, the interaction log,
 * the instructor's research settings and the researchers' export page. Survey text lives in /content/surveys.js. */
(function () {
  'use strict';
  const MC = window.MC;
  const t = MC.t, esc = MC.esc, S = MC.S;
  const SV = () => window.SURVEYS || { instruments: [], consent: { body: { en: [], id: [] }, title: {} } };
  const tx = (o) => (o ? (o[MC.lang] != null ? o[MC.lang] : o.en) : '');
  const R = () => (S.view && S.view.research) || null;
  const consenting = () => { const r = R(); return !!(r && r.on && r.consent === true); };

  // ---------------- interaction log (RES-4) ----------------
  const queue = [];
  let flushTimer = null;
  MC.rlog = function (e, p) {
    if (!consenting()) return;
    queue.push({ e, p: p || {}, t: Date.now() + (S.clockOffset || 0) });
    if (queue.length >= 25) flush();
    else if (!flushTimer) flushTimer = setTimeout(flush, 3000);
  };
  function flush() {
    clearTimeout(flushTimer); flushTimer = null;
    if (!queue.length || !S.socket || !consenting()) { queue.length = 0; return; }
    MC.emit('research:events', { events: queue.splice(0, 200) });
  }
  document.addEventListener('visibilitychange', () => { MC.rlog('visibility', { state: document.visibilityState }); if (document.visibilityState === 'hidden') flush(); });
  let lastScreen = null;
  MC.logScreen = function (name) { if (name && name !== lastScreen) { lastScreen = name; MC.rlog('screen', { name }); } };

  // ---------------- helpers ----------------
  const instruments = (phase) => SV().instruments.filter((ins) => ins.phase === phase || (ins.phase === 'both' && (phase === 'pre' || phase === 'post')));
  const typeOf = (ins, it) => it.type || ins.type || 'choice';
  const ans = (phase) => { S.ui.rAns = S.ui.rAns || {}; return (S.ui.rAns[phase] = S.ui.rAns[phase] || {}); };
  const skipKey = (phase, round) => 'mite-rskip-' + S.view.session.id + '-' + phase + (round ? '-' + round : '');
  const skippedLocal = (phase, round) => { try { return sessionStorage.getItem(skipKey(phase, round)) === '1'; } catch (e) { return false; } };

  function itemHTML(ins, it, phase) {
    const v = ans(phase)[it.id];
    const type = typeOf(ins, it);
    const qid = 'rq-' + it.id;
    let ctl = '';
    if (type === 'likert7') {
      ctl = `<div class="likert" role="radiogroup" aria-labelledby="${qid}">${[1, 2, 3, 4, 5, 6, 7].map((k) => `<button type="button" role="radio" data-act="r-pick" data-phase="${phase}" data-item="${esc(it.id)}" data-v="${k}" aria-checked="${v === k}" aria-pressed="${v === k}" aria-label="${esc(t('survey.likert.' + k))}"><b>${k}</b><span>${esc(t('survey.likert.' + k))}</span></button>`).join('')}</div>`;
    } else if (type === 'choice') {
      const opts = tx(it.options) || [];
      ctl = `<div class="ropts" role="radiogroup" aria-labelledby="${qid}">${opts.map((o, k) => `<button type="button" role="radio" class="choice" data-act="r-pick" data-phase="${phase}" data-item="${esc(it.id)}" data-v="${k}" aria-checked="${v === k}" aria-pressed="${v === k}"><span class="t">${esc(o)}</span></button>`).join('')}</div>`;
    } else if (type === 'number') {
      ctl = `<input class="input mono" id="rn-${esc(it.id)}" type="number" inputmode="numeric" min="${it.min != null ? it.min : ''}" max="${it.max != null ? it.max : ''}" data-rnum="${esc(it.id)}" data-phase="${phase}" value="${v != null ? esc(v) : ''}" aria-labelledby="${qid}" style="max-width:220px">`;
    }
    return `<div class="rq"><p class="q" id="${qid}">${esc(tx(it.text))}</p>${ctl}</div>`;
  }

  // ---------------- consent (RES-1) ----------------
  function consentScreen(changing) {
    const c = SV().consent, r = R();
    const contact = (S.cfg && S.cfg.contact) || '';
    const draft = SV().status === 'draft';
    const now = r.consent;
    return `<main class="wrap"><div class="card stack survey">
      <p class="eyebrow">${esc(t('research.eyebrow'))}</p><h2>${esc(tx(c.title))}</h2>
      ${draft ? `<p class="note warn small">${esc(t('research.draftConsent'))}</p>` : ''}
      ${(tx(c.body) || []).map((p) => `<p>${esc(p)}</p>`).join('')}
      ${contact ? `<p class="small muted">${esc(t('research.contact', { email: contact }))}</p>` : ''}
      ${changing ? `<p class="note">${esc(now ? t('research.nowYes') : t('research.nowNo'))}</p>` : ''}
      <div class="row" style="margin-top:8px">
        <button class="btn primary" data-act="r-consent" data-v="1">${esc(changing && now ? t('research.keepYes') : t('research.yes'))}</button>
        <button class="btn" data-act="r-consent" data-v="0">${esc(changing && now ? t('research.withdraw') : t('research.no'))}</button>
        ${changing ? `<div class="spacer"></div><button class="btn ghost" data-act="r-panel-close">${esc(t('common.back'))}</button>` : ''}
      </div>
      <p class="small muted">${esc(t('research.noEffect'))}</p>
    </div></main>`;
  }

  // ---------------- survey pages (RES-3) ----------------
  function surveyScreen(phase) {
    const list = instruments(phase);
    S.ui.rPage = S.ui.rPage || {};
    const k = MC.clamp(S.ui.rPage[phase] || 0, 0, list.length - 1);
    const ins = list[k];
    const last = k === list.length - 1;
    return `<main class="wrap"><div class="card stack survey">
      <div class="row"><p class="eyebrow">${esc(t(phase === 'pre' ? 'survey.preEyebrow' : 'survey.postEyebrow', { n: k + 1, total: list.length }))}</p><div class="spacer"></div>
        <button class="btn ghost small" data-act="r-skip" data-phase="${phase}">${esc(t('survey.skipAll'))}</button></div>
      <h2>${esc(tx(ins.title))}</h2>
      ${k === 0 ? `<p class="muted">${esc(t(phase === 'pre' ? 'survey.preIntro' : 'survey.postIntro'))}</p>` : ''}
      ${ins.intro ? `<p class="muted">${esc(tx(ins.intro))}</p>` : ''}
      ${ins.type === 'likert7' ? `<p class="small muted">${esc(t('survey.likertHelp'))}</p>` : ''}
      <div class="stack" style="gap:22px">${ins.items.map((it) => itemHTML(ins, it, phase)).join('')}</div>
      <p class="small muted">${esc(t('survey.blankOk'))}</p>
      <div class="row"><div class="dots-nav">${list.map((_, i) => `<span class="${i === k ? 'on' : ''}"></span>`).join('')}</div><div class="spacer"></div>
        ${k > 0 ? `<button class="btn" data-act="r-page" data-phase="${phase}" data-d="-1">${esc(t('common.back'))}</button>` : ''}
        ${last ? `<button class="btn primary" data-act="r-submit" data-phase="${phase}">${esc(t('survey.submit'))}</button>` : `<button class="btn primary" data-act="r-page" data-phase="${phase}" data-d="1">${esc(t('common.next'))}</button>`}</div>
    </div></main>`;
  }

  // Shown before decisions in the years listed in expectRounds
  MC.researchExpect = function (team, g) {
    const r = R();
    if (!consenting() || !r.expectRounds.includes(g.round) || (r.progress.rounds || {})[g.round] || skippedLocal('round', g.round) || team.submitted) return null;
    const ins = instruments('round')[0];
    if (!ins) return null;
    MC.screenName = 'expect';
    return `<main class="wrap"><div class="card stack survey">
      <p class="eyebrow">${esc(t('survey.expectEyebrow', { n: g.round }))}</p><h2>${esc(tx(ins.title))}</h2>
      ${ins.intro ? `<p class="muted">${esc(tx(ins.intro))}</p>` : ''}
      <div class="stack" style="gap:22px">${ins.items.map((it) => itemHTML(ins, it, 'round')).join('')}</div>
      <div class="row"><button class="btn ghost" data-act="r-skip" data-phase="round" data-round="${g.round}">${esc(t('survey.skip'))}</button><div class="spacer"></div>
        <button class="btn primary" data-act="r-submit" data-phase="round" data-round="${g.round}">${esc(t('survey.toDecisions'))}</button></div>
    </div></main>`;
  };

  // Consent, pre-survey, post-survey and the "change my answer" panel take over the player screen when due
  MC.researchGate = function () {
    const r = R();
    if (!r || !r.on) return null;
    const v = S.view, team = v.myTeam;
    if (S.ui.researchPanel) { MC.screenName = 'research_panel'; return consentScreen(true); }
    if (r.consent == null) { MC.screenName = 'consent'; return consentScreen(false); }
    if (r.consent !== true) return null;
    const noResults = !team || !(team.history || []).length;
    if (!r.progress.pre && noResults && !skippedLocal('pre')) { MC.screenName = 'survey_pre'; return surveyScreen('pre'); }
    const finished = team && (team.phase === 'finished' || v.session.status === 'finished') && (team.history || []).length;
    if (finished && !r.progress.post && !skippedLocal('post')) { MC.screenName = 'survey_post'; return surveyScreen('post'); }
    return null;
  };

  async function submitSurvey(phase, round, skipped) {
    const answers = {};
    if (!skipped) {
      const a = ans(phase);
      const ids = new Set(instruments(phase).flatMap((ins) => ins.items.map((it) => it.id)));
      for (const k of Object.keys(a)) if (ids.has(k) && a[k] !== '' && a[k] != null) answers[k] = a[k];
    }
    const r = await MC.act('research:answer', { phase, round: round || null, answers, skipped: !!skipped, lang: MC.lang });
    if (r.ok) {
      S.ui.rAns[phase] = {};
      if (S.ui.rPage) S.ui.rPage[phase] = 0;
      MC.toast(skipped ? t('survey.skipped') : t('survey.thanks'));
      MC.render(); window.scrollTo(0, 0);
    } else if (r.error === 'no_consent') MC.render();
  }

  MC.onResearchAct = async function (a, el) {
    switch (a) {
      case 'r-consent': {
        const yes = el.dataset.v === '1';
        const r = await MC.act('research:consent', { yes, lang: MC.lang });
        if (r.ok) { S.ui.researchPanel = false; MC.toast(yes ? t('research.thanksYes') : t('research.thanksNo')); MC.render(); window.scrollTo(0, 0); }
        return true;
      }
      case 'r-panel-open': S.ui.researchPanel = true; MC.render(); window.scrollTo(0, 0); return true;
      case 'r-panel-close': S.ui.researchPanel = false; MC.render(); return true;
      case 'r-pick': {
        const v = +el.dataset.v, a2 = ans(el.dataset.phase);
        a2[el.dataset.item] = a2[el.dataset.item] === v ? null : v;
        MC.renderKeepFocus();
        const btn = document.querySelector(`[data-act="r-pick"][data-item="${el.dataset.item}"][data-v="${v}"]`); if (btn) btn.focus({ preventScroll: true });
        return true;
      }
      case 'r-page': { const p = el.dataset.phase; S.ui.rPage = S.ui.rPage || {}; S.ui.rPage[p] = (S.ui.rPage[p] || 0) + (+el.dataset.d); MC.render(); window.scrollTo(0, 0); return true; }
      case 'r-submit': el.disabled = true; await submitSurvey(el.dataset.phase, +el.dataset.round || null, false); return true;
      case 'r-skip': {
        const phase = el.dataset.phase, round = +el.dataset.round || null;
        try { sessionStorage.setItem(skipKey(phase, round), '1'); } catch (e) { /* ok */ }
        await submitSurvey(phase, round, true);
        return true;
      }
      default: return false;
    }
  };
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset && el.dataset.rnum) { const x = el.value === '' ? null : +el.value; ans(el.dataset.phase)[el.dataset.rnum] = isFinite(x) ? x : null; }
  });

  // ---------------- instructor: research settings in the setup form ----------------
  MC.researchSetupCard = function (s) {
    const eng = (S.cfg && S.cfg.engine) || {};
    const r = s.research || (s.research = { on: false, group: 'student', cohort: '', expectRounds: (SV().expectRoundsDefault || [1, 4, 7]).slice() });
    const groups = ['student', 'practitioner', 'umkm', 'other'];
    return `<div class="card stack">
      <h3>${esc(t('setup.research'))}</h3>
      <label class="check"><input type="checkbox" id="st-research" data-set="research.on" ${r.on ? 'checked' : ''} ${eng.locked ? '' : 'disabled'}><span><b>${esc(t('setup.researchOn'))}</b><br><span class="small muted">${esc(t('setup.researchDesc'))}</span></span></label>
      ${eng.locked ? '' : `<p class="note warn small">${esc(t('setup.researchUnlocked'))}</p>`}
      ${r.on ? `<div class="row"><div class="field"><label for="st-rgroup">${esc(t('setup.researchGroup'))}</label><select class="sel" id="st-rgroup" data-set="research.group">${groups.map((g) => `<option value="${g}" ${r.group === g ? 'selected' : ''}>${esc(t('rgroup.' + g))}</option>`).join('')}</select></div>
        <div class="field" style="flex:1 1 220px"><label for="st-rcohort">${esc(t('setup.researchCohort'))}</label><input class="input" id="st-rcohort" data-set="research.cohort" maxlength="80" value="${esc(r.cohort || '')}" placeholder="${esc(t('setup.researchCohortPh'))}"></div></div>
        <p class="small muted">${esc(t('setup.researchExpect', { rounds: (r.expectRounds || []).filter((x) => x <= s.rounds).join(', ') || '–' }))}</p>` : ''}
      <p class="small muted mono">${esc(t('setup.engine', { v: eng.version || '?', h: eng.short || '?' }))} · ${esc(eng.locked ? t('setup.engineLocked') : t('setup.engineUnlocked'))}</p>
    </div>`;
  };

  // ---------------- researchers: sessions and export (RES-6) ----------------
  MC.loadResearch = async function () {
    try {
      const r = await fetch('/api/research/sessions', { credentials: 'same-origin' });
      S.ui.research = r.ok ? await r.json() : { error: (await r.json().catch(() => ({}))).error || 'error' };
    } catch (e) { S.ui.research = { error: 'offline' }; }
    if (S.route.name === 'research') MC.render();
  };
  MC.renderResearcher = function () {
    const d = S.ui.research;
    let body;
    if (!d) body = `<p class="muted">${esc(t('common.loading'))}</p>`;
    else if (d.error) body = `<p class="note warn">${esc(t('err.' + d.error) !== 'err.' + d.error ? t('err.' + d.error) : t('err.generic'))}</p>`;
    else {
      const fmtD = (x) => (x ? new Date(x).toLocaleDateString(MC.lang === 'id' ? 'id-ID' : 'en-GB', { year: 'numeric', month: 'short', day: 'numeric' }) : '');
      const rows = d.sessions.map((x) => `<tr><td><b>${esc(x.name || t('session.untitled'))}</b><div class="small muted">${esc(x.ownerName || '')} · ${esc(fmtD(x.createdAt))}</div></td>
        <td>${esc(x.cohort || '–')}<div class="small muted">${esc(t('rgroup.' + x.group))}</div></td><td>${esc(t('status.' + x.status))}</td>
        <td class="num">${x.players}</td><td class="num">${x.consented}</td><td class="num">${x.declined}</td><td class="num">${x.preDone} / ${x.postDone}</td>
        <td class="mono small">${esc(x.engine ? x.engine.version : '?')}${x.engineMatches ? '' : ` <span class="pill danger">${esc(t('research.engineDiffers'))}</span>`}</td>
        <td><a class="btn small" href="/api/research/export.zip?session=${encodeURIComponent(x.id)}">${esc(t('research.download'))}</a></td></tr>`).join('');
      body = `${d.survey.status === 'draft' ? `<p class="note warn">${esc(t('research.draftSurvey', { v: d.survey.version }))}</p>` : ''}
        ${d.engine.locked ? `<p class="note ok small">${esc(t('research.engineOk', { v: d.engine.version, h: d.engine.short }))}</p>` : `<p class="note warn">${esc(t('research.engineBad', { v: d.engine.version, h: d.engine.short }))}</p>`}
        <div class="row"><a class="btn glow" href="/api/research/export.zip">${esc(t('research.downloadAll'))}</a><a class="btn" href="/api/research/dictionary.csv">${esc(t('research.dictionary'))}</a></div>
        <div class="card"><div class="tbl-wrap">${d.sessions.length ? `<table class="data"><thead><tr><th>${esc(t('research.session'))}</th><th>${esc(t('research.cohort'))}</th><th>${esc(t('live.status'))}</th>
          <th>${esc(t('research.players'))}</th><th>${esc(t('research.consented'))}</th><th>${esc(t('research.declined'))}</th><th>${esc(t('research.prePost'))}</th><th>${esc(t('research.engine'))}</th><th></th></tr></thead><tbody>${rows}</tbody></table>`
          : `<p class="muted">${esc(t('research.none'))}</p>`}</div></div>
        <p class="small muted">${esc(t('research.exportNote'))}</p>`;
    }
    return `${MC.topbar()}<main class="wrap stack"><div><p class="eyebrow">${esc(t('research.pageEyebrow'))}</p><h2>${esc(t('research.pageTitle'))}</h2>
      <p class="muted">${esc(t('research.pageLede'))}</p></div>${body}</main>`;
  };
})();
