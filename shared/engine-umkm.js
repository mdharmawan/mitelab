/* Chasm & Curve — UMKM Edition engine (PRD Addendum A, sell side)
 *
 * The player founds a small food business under the MITE Lab brand and launches MITE Rasa, a ready-to-cook
 * spice paste, into one city region. Same Rogers–Bass–Moore core as the main engine (shared/engine.js, which is
 * locked for the research study and is not touched by this file), with the Addendum A changes:
 *   - one round = one quarter; money in rupiah (the "K" fields are Rp thousands; prices are Rp per pouch)
 *   - repeat purchase: active customers buy every quarter, so capacity is in pouches and must cover repeat volume
 *   - working capital: culinary businesses and retailers pay one quarter after delivery
 *   - owner hours: every lever needs the owner's time; hiring staff frees it (next quarter) but adds fixed cost
 *   - stockouts lose buyers instead of queueing them, and unserved customers are more likely to leave
 *   - events: viral moment, large order offer, copycat (the scripted rival), quality incident (product failure)
 *   - score: volume-weighted reach × business-health factor H (Addendum A §A9)
 * The public API matches shared/engine.js, so the server, client and test harnesses use either engine unchanged.
 * Deterministic: the same settings (incl. seed) and decisions always give the same results.
 * Runs in Node (require) and in the browser (window.ChasmEngineUMKM).
 */
(function (root) {
  'use strict';

  // Engine version for the UMKM Edition. Locked separately from the main engine (shared/engine-umkm.lock.json).
  const ENGINE_VERSION = '0.1.0';
  const EDITION = 'umkm';

  // ---------- Market structure ----------
  // m: customers in the city region; vol: pouches each customer buys per quarter; pay: quarters until paid
  const VERTICALS = [
    { id: 'hh', m: 60000, wtp: 1.0, salesEff: 0.2, mainReach: 0.8, vol: 3, pay: 0 },          // households via social commerce
    { id: 'b2b', m: 4000, wtp: 0.82, salesEff: 1.0, mainReach: 1.0, vol: 45, pay: 1 },        // cafés, warung, caterers
    { id: 'ret', m: 1200, wtp: 0.9, salesEff: 0.8, mainReach: 0.8, vol: 70, pay: 1, wpAdj: 15 }, // minimarkets and oleh-oleh shops
  ];
  // Rogers attributes in this edition: perf = taste and quality, compat = packaging and shelf life, ease = ease of
  // cooking, rel = batch consistency, trial = free samples, obs = visible use (shareable content, shelf presence)
  const CATEGORIES = [
    { id: 'inn', buy: 1, share: 0.025, pMult: 8, qMult: 0.6, reach: 1.0, wtp: 34000,
      w: { perf: 0.45, compat: 0.05, ease: 0.05, rel: 0.15, trial: 0.20, obs: 0.10 } },
    { id: 'ea', buy: 1, share: 0.135, pMult: 3, qMult: 1.0, reach: 1.0, wtp: 30000,
      w: { perf: 0.35, compat: 0.15, ease: 0.10, rel: 0.20, trial: 0.10, obs: 0.10 } },
    { id: 'em', buy: 1, share: 0.34, pMult: 0.6, qMult: 1.2, reach: 0.6, wtp: 26000,
      w: { perf: 0.10, compat: 0.25, ease: 0.20, rel: 0.25, trial: 0.05, obs: 0.15 } },
    { id: 'lm', buy: 1, share: 0.34, pMult: 0.5, qMult: 1.1, reach: 0.3, wtp: 23000,
      w: { perf: 0.05, compat: 0.25, ease: 0.25, rel: 0.25, trial: 0.05, obs: 0.15 } },
    { id: 'lag', buy: 1, share: 0.16, pMult: 0.4, qMult: 0.9, reach: 0.2, wtp: 20000,
      w: { perf: 0.05, compat: 0.25, ease: 0.30, rel: 0.30, trial: 0.00, obs: 0.10 } },
  ];
  const NV = VERTICALS.length, NC = CATEGORIES.length, NCELL = NV * NC;
  const cellV = (i) => Math.floor(i / NC), cellC = (i) => i % NC, cellIdx = (v, c) => v * NC + c;
  const MAINSTREAM = (c) => c >= 2;
  const MAX_TEAMS = 6;
  const PRICE_MAX = 60000;

  // ---------- Parameters (Rp thousands unless stated; placeholders to calibrate in the pilot) ----------
  const BASE = {
    startCash: 150000, startCapacity: 6000,                // Rp150 jt; 6,000 pouches a quarter from a home kitchen
    start: { perf: 75, compat: 25, ease: 50, rel: 30 },    // great taste, plain packaging, inconsistent batches
    // Bass per quarter (Addendum A §A7): recommendations dominate
    p0: 0.008, pMax: 0.035, pHalf: 15000,                  // Rp K per 100k customers in a cell for half the p uplift
    q0: 0.22, qMax: 0.45, qHalf: 5000,                     // Rp K reference-equivalent × sqrt(cell size / 100k)
    communityEq: 60, hazardCap: 0.45,
    // Chasm and whole product
    crossWOM: 0.2, bridgeMax: 0.3, bridgeSpend: 3000,
    wpThreshold: 50, maxPartnerShare: 0,
    gatePow: 2,                   // mainstream buyers want the whole product: half of it wins a quarter of them, not half
    adjacency: [[0, 0.3, 0.2], [0.3, 0, 0.3], [0.2, 0.3, 0]],
    beachheadPerRound: 0.15, beachheadMaxRounds: 3, dilution: 0.75,
    // Product
    rdCostPerPoint: 500, univRdBonus: 0, tpToCompat: 0.2, osToEase: 0.2, osWtpCut: 0,
    trialCost: 5000, trialLevel: 80, baseTrial: 20,
    // Whole-product items fade slowly between quarters
    retention: 0.92, cost: { community: 300, univ: 1e9, tp: 600, os: 150, channel: 400 },
    // Operations (Rp per pouch unless stated)
    unitCost0: 16000, learnStart: 6000, learning: 0.92, capCost: 6000, capUpkeep: 1500,
    fixedOverhead: 15000, varOverhead: 0.08, staffCost: 12000, hireCost: 2000, maxHire: 3,
    baseChurn: 0.08, relChurn: 0.6, failChurn: 0.10, adminDecay: 0.20, communityRetention: 0.3, stockoutChurn: 0.4,
    lostDemand: 1,
    // Owner hours per quarter
    ownerHours: 100, staffHours: 45, productionHoursPerUnit: 1 / 1000,
    hours: { rdPerf: 6, rdCompat: 6, rdEase: 6, rdRel: 6, trial: 6, ads: 8, sales: 18, refs: 10, channels: 10, community: 10, tp: 10, os: 5, qa: 6, capacityAdd: 8, funding: 6 },
    hoursPerExtraVertical: 30,    // each extra market targeted (households, B2B, retail) needs its own selling work
    // Risk
    failRisk0: 0.30, qaScale: 20000, minRisk: 0.02, strainRisk: 0.15, strainLevel: 0.9, detFailThreshold: 0.2,
    // Funding: an angel investor (equity) and KUR (debt); rates per quarter
    equityBase: 60000, equityPerRevenue: 0.5, debtBase: 50000, debtPerRevenue: 0.3, debtRate: 0.015, minValuation: 600000,
    // Events
    viralMult: 3, viralRounds: 2, rushCap: 0.5,
    orderMin: 3000, orderMult: 2, orderPriceCut: 0.85, depositShare: 0.4, depositKeep: 0.5, orderPenalty: 0.7,
    compMaxShare: 0.30,
    // Multiplayer share rule
    shareFloor: 0.03, shareExp: 0.7, shareBase: 4,
    // Scoring
    chasmPen: 0.10,
  };

  const PRESETS = {
    easy: { startCash: 200000, crossWOM: 0.24, bridgeMax: 0.34, wpThreshold: 45, failRisk0: 0.22, compMaxShare: 0.20 },
    standard: {},
    hard: { startCash: 130000, crossWOM: 0.17, bridgeMax: 0.27, wpThreshold: 52, failRisk0: 0.33, compMaxShare: 0.35 },
  };
  // Hard did not pass calibration checks C5 and C6 in version 0.1 (docs/calibration.md), so the setup screen offers Easy and
  // Standard only. The preset stays defined so the calibration harness keeps reporting it
  const OFFERED_PRESETS = ['easy', 'standard'];

  const DEFAULT_SETTINGS = {
    edition: EDITION, preset: 'standard', rounds: 8, seed: 4242,
    hints: true, unlocks: true, randomness: true, timerMin: 6, startCashM: 0, // startCashM in Rp juta; 0 = preset default
    marketK: [0, 0, 0],          // market potential per vertical in thousands of customers; 0 = default
    p0: 0, q0: 0,
    competitor: { on: true, round: 6, vertical: 0 },
    regulation: { on: false, round: 4 },
    funding: { mode: 'off', round: 6 },
    viral: { on: true, round: 3 },
    largeOrder: { on: true, round: 5 },
    failures: true,
  };

  function normalizeSettings(si) {
    si = si || {};
    const s = Object.assign({}, DEFAULT_SETTINGS, si);
    s.edition = EDITION;
    s.competitor = Object.assign({}, DEFAULT_SETTINGS.competitor, si.competitor || {});
    s.regulation = { on: false, round: 4 };
    s.funding = { mode: 'off', round: 6 };
    s.viral = Object.assign({}, DEFAULT_SETTINGS.viral, si.viral || {});
    s.largeOrder = Object.assign({}, DEFAULT_SETTINGS.largeOrder, si.largeOrder || {});
    s.marketK = (si.marketK || DEFAULT_SETTINGS.marketK).slice(0, 3);
    s.rounds = clamp(Math.round(+s.rounds || 8), 6, 12);
    s.seed = (Math.round(+s.seed) >>> 0) % 65536;
    return s;
  }

  function buildParams(settings) {
    const p = JSON.parse(JSON.stringify(BASE));
    Object.assign(p, PRESETS[settings.preset] || {});
    if (settings.startCashM) p.startCash = settings.startCashM * 1000;
    if (settings.p0) p.p0 = +settings.p0;
    if (settings.q0) p.q0 = +settings.q0;
    if (p.pMax <= p.p0) p.pMax = p.p0 * 3;
    if (p.qMax <= p.q0) p.qMax = p.q0 * 2;
    const mk = settings.marketK || [0, 0, 0];
    p.mV = VERTICALS.map((V, v) => (mk[v] ? mk[v] * 1000 : V.m));
    p.totalM = p.mV.reduce((a, b) => a + b, 0);
    p.totalVol = 0;
    for (let i = 0; i < NCELL; i++) p.totalVol += cellM(p, i) * volOf(i);
    return p;
  }

  const wpThresholdFor = (P, v) => P.wpThreshold + (VERTICALS[v].wpAdj || 0);
  const cellM = (P, i) => P.mV[cellV(i)] * CATEGORIES[cellC(i)].share;
  // Pouches per customer per quarter. Early adopters try things and move on; pragmatists who switch become loyal regulars
  const volOf = (i) => VERTICALS[cellV(i)].vol * CATEGORIES[cellC(i)].buy;

  // ---------- Seeded RNG ----------
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const UNLOCK = {
    targeting: 1, price: 1, rdPerf: 1, rdCompat: 1, rdEase: 1, rdRel: 1, ads: 1, sales: 1, qa: 1, capacityAdd: 1,
    refs: 2, channels: 2, trial: 2, equity: 2, debt: 2, hire: 2,
    community: 3, univ: 99, tp: 3, os: 3,
  };
  const SPEND_KEYS = ['rdPerf', 'rdCompat', 'rdEase', 'rdRel', 'ads', 'sales', 'refs', 'channels', 'qa', 'community', 'univ', 'tp', 'os'];

  function blankDecision() {
    return { primary: cellIdx(0, 1), secondary: [], price: 25000,
      rdPerf: 0, rdCompat: 0, rdEase: 0, rdRel: 0, trial: false,
      ads: 0, sales: 0, refs: 0, channels: 0,
      qa: 0, capacityAdd: 0, equity: 0, debt: 0, hire: 0,
      community: 0, univ: 0, tp: 0, os: 0, responses: {} };
  }

  function sanitizeDecision(d) {
    const out = blankDecision();
    d = d || {};
    const num = (x, max) => { x = +x; return isFinite(x) ? clamp(Math.round(x), 0, max) : 0; };
    out.primary = Number.isInteger(+d.primary) && +d.primary >= 0 && +d.primary < NCELL ? +d.primary : null;
    out.secondary = (Array.isArray(d.secondary) ? d.secondary : []).map(Number)
      .filter((x, k, a) => Number.isInteger(x) && x >= 0 && x < NCELL && x !== out.primary && a.indexOf(x) === k).slice(0, 2);
    out.price = num(d.price, 1000000);
    SPEND_KEYS.forEach((k) => { out[k] = num(d[k], 100000000); });
    out.univ = 0;
    out.capacityAdd = num(d.capacityAdd, 100000000);
    out.equity = num(d.equity, 100000000);
    out.debt = num(d.debt, 100000000);
    out.hire = num(d.hire, BASE.maxHire);
    out.trial = !!d.trial;
    out.responses = {};
    if (d.responses && typeof d.responses === 'object') {
      for (const k of Object.keys(EVENT_RESPONSES)) if (typeof d.responses[k] === 'string') out.responses[k] = d.responses[k].slice(0, 20);
    }
    return out;
  }

  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function sum(a) { return a.reduce((s, x) => s + x, 0); }
  const sCurve = (x) => (x * x) / (1 + x * x);
  const zeros = () => new Array(NCELL).fill(0);

  // ---------- Market and team creation ----------
  function createMarket(settingsIn, teamCount) {
    const settings = normalizeSettings(settingsIn);
    const P = buildParams(settings);
    const rng = mulberry32(settings.seed >>> 0);
    const R = settings.rounds;
    const draws = [];
    for (let i = 0; i <= R + 1; i++) draws.push(rng());
    const schedule = { competitor: null, regulation: null, funding: null, viral: null, largeOrder: null };
    if (settings.competitor.on) schedule.competitor = { round: clamp(settings.competitor.round, 2, R), vertical: clamp(settings.competitor.vertical, 0, 2) };
    if (settings.viral.on) schedule.viral = { round: clamp(settings.viral.round, 2, R) };
    if (settings.largeOrder.on) schedule.largeOrder = { round: clamp(settings.largeOrder.round, 2, R) };
    const market = { v: 1, edition: EDITION, settings, P, draws, schedule, round: 1, over: false, teams: [], churned: zeros(), history: [] };
    const n = clamp(teamCount || 1, 1, MAX_TEAMS);
    for (let t = 0; t < n; t++) market.teams.push(newTeam(market, t));
    return market;
  }

  function newTeam(market, idx) {
    const P = market.P;
    const g = {
      idx, settings: market.settings, P, draws: market.draws, schedule: market.schedule,
      round: market.round, over: market.over,
      cash: P.startCash, debtBal: 0, bridgeBal: 0, ownership: 1,
      capacity: P.startCapacity, cumOutput: 0,
      attr: Object.assign({}, P.start),
      eco: { community: 0, univ: 0, tpV: [0, 0, 0], os: 0, channel: 0 },
      univHist: [0, 0],
      N: zeros(), backlog: zeros(), churned: zeros(),
      lastRevenue: 0, lastFill: 1, lastSold: 0, admin: false,
      staff: 0, receivables: 0,
      primaryStreak: 0, lastPrimaryV: -1,
      fx: { failRounds: 0, failRecall: false, failStatement: false, compRefs: 0, priceWarRounds: 0,
        regStatus: 'none', boomRounds: 0, winterRounds: 0, winterCut: 0,
        viralRounds: 0, rush: false, order: null, orderPenaltyRounds: 0, crunch: false },
      firedEvents: [], pendingFailure: false,
      chasmRound: null, history: [],
    };
    Object.defineProperty(g, 'market', { value: market, enumerable: false, writable: true });
    return g;
  }

  // ---------- Derived state ----------
  function unitCost(g) {
    const P = g.P;
    return P.unitCost0 * Math.pow(Math.max(g.cumOutput, P.learnStart) / P.learnStart, Math.log(P.learning) / Math.LN2);
  }

  function derived(g, dec) {
    const P = g.P, a = g.attr, e = g.eco;
    const ease = Math.min(100, a.ease + P.osToEase * e.os);
    const totalN = sum(g.N);
    const refs = dec ? dec.refs : 0;
    const obs = Math.min(100, 10 + 18 * Math.log10(1 + totalN / 200) + refs / 300);
    const trial = dec && dec.trial ? P.trialLevel : P.baseTrial;
    const compatV = e.tpV.map((tp) => Math.min(100, a.compat + P.tpToCompat * tp));
    const wpV = e.tpV.map((tp, v) => clamp(0.35 * compatV[v] + 0.35 * tp + 0.15 * e.os + 0.15 * e.community, 0, 100));
    const compat = sum(compatV) / NV;
    return { perf: a.perf, compat, compatV, ease, rel: a.rel, trial, obs, wpV, wp: Math.max.apply(null, wpV) };
  }

  function fitTable(d) {
    return VERTICALS.map((V, v) => CATEGORIES.map((C) => {
      const w = C.w;
      return (w.perf * d.perf + w.compat * d.compatV[v] + w.ease * d.ease + w.rel * d.rel + w.trial * d.trial + w.obs * d.obs) / 100;
    }));
  }
  const fitFactor = (fit) => clamp(Math.pow(fit / 0.6, 1.5), 0.05, 1.3);

  function focusWeights(dec) {
    const primary = dec.primary == null ? cellIdx(0, 1) : dec.primary;
    const sec = (dec.secondary || []).filter((x, k, arr) => x != null && x !== primary && arr.indexOf(x) === k).slice(0, 2);
    const w = new Array(NCELL).fill(0);
    if (sec.length === 0) w[primary] = 1;
    else if (sec.length === 1) { w[primary] = 0.7; w[sec[0]] = 0.3; }
    else { w[primary] = 0.6; w[sec[0]] = 0.2; w[sec[1]] = 0.2; }
    const wv = [0, 0, 0];
    w.forEach((x, i) => { wv[cellV(i)] += x; });
    return { w, wv, cells: [primary].concat(sec), primary };
  }

  function fundingCaps(g) {
    const P = g.P;
    return {
      equity: Math.round(P.equityBase + P.equityPerRevenue * g.lastRevenue),
      debt: Math.round(P.debtBase + P.debtPerRevenue * g.lastRevenue),
      climate: 1,
    };
  }

  // Fixed costs a team carries each quarter (shown on the budget bar)
  function fixedCosts(g) {
    const P = g.P;
    return P.fixedOverhead + g.staff * P.staffCost + g.capacity * P.capUpkeep / 1000 + g.debtBal * P.debtRate;
  }

  // Owner hours: every lever in use needs the owner's time; staff free it up
  function ownerHours(g, dec) {
    const P = g.P, H = P.hours;
    let needed = (g.lastSold || 0) * P.productionHoursPerUnit;
    const verticals = new Set(focusWeights(dec).cells.map(cellV)).size;
    needed += Math.max(0, verticals - 1) * P.hoursPerExtraVertical;
    for (const k of SPEND_KEYS) if (dec[k] > 0 && H[k]) needed += H[k];
    if (dec.trial) needed += H.trial;
    if (dec.capacityAdd > 0) needed += H.capacityAdd;
    if (dec.equity > 0 || dec.debt > 0) needed += H.funding;
    const available = P.ownerHours + g.staff * P.staffHours;
    return { needed: Math.round(needed), available, factor: needed > available ? available / needed : 1 };
  }

  // ---------- Events ----------
  const EVENT_RESPONSES = {
    competitor: [{ id: 'refs', cost: 8000 }, { id: 'price', cost: 0 }, { id: 'ignore', cost: 0 }],
    viral: [{ id: 'rush', cost: 15000 }, { id: 'ride', cost: 0 }],
    large_order: [{ id: 'accept', cost: 0 }, { id: 'deposit', cost: 0 }, { id: 'decline', cost: 0 }],
    failure: [{ id: 'recall', cost: 6000 }, { id: 'statement', cost: 1500 }, { id: 'silent', cost: 0 }],
  };

  function orderUnits(g) { return Math.max(g.P.orderMin, Math.round(g.P.orderMult * (g.lastSold || 0) / 100) * 100); }

  function eventsForRound(g) {
    const r = g.round, s = g.schedule, out = [];
    if (g.admin || g.over) return out;
    if (g.pendingFailure) out.push({ type: 'failure', fromRound: r - 1 });
    if (s.competitor && s.competitor.round === r) out.push({ type: 'competitor', vertical: s.competitor.vertical });
    if (s.viral && s.viral.round === r) out.push({ type: 'viral', vertical: 0 });
    if (s.largeOrder && s.largeOrder.round === r) out.push({ type: 'large_order', units: orderUnits(g), vertical: 2 });
    const n = sum(g.N);
    return out.map((e) => {
      let responses = EVENT_RESPONSES[e.type].map((o) => Object.assign({}, o));
      if (e.type === 'failure') responses = responses.map((o) => Object.assign(o, {
        cost: o.id === 'recall' ? Math.round(3000 + 0.5 * n) : o.id === 'statement' ? Math.round(1500 + 0.05 * n) : 0 }));
      return Object.assign(e, { responses });
    });
  }

  function chosenResponse(ev, responses) {
    const id = responses && responses[ev.type];
    return ev.responses.find((o) => o.id === id) || ev.responses[ev.responses.length - 1];
  }

  // ---------- Budget ----------
  function spendOf(dec, P) {
    return dec.rdPerf + dec.rdCompat + dec.rdEase + dec.rdRel + dec.ads + dec.sales + dec.refs + dec.channels +
      dec.qa + dec.community + dec.tp + dec.os + (dec.trial ? P.trialCost : 0) +
      dec.capacityAdd * P.capCost / 1000 + (dec.hire || 0) * P.hireCost;
  }

  // A large order offered this quarter, if accepted: delivered next quarter, at a wholesale price fixed now.
  // Asking for a deposit halves the order but brings 40% of its value in cash now (Rp K).
  function orderTerms(g, dec) {
    const ev = eventsForRound(g).find((e) => e.type === 'large_order');
    if (!ev) return null;
    const o = chosenResponse(ev, dec.responses);
    if (o.id === 'decline') return null;
    const P = g.P;
    const units = o.id === 'deposit' ? Math.round(ev.units * P.depositKeep) : ev.units;
    const unitPrice = Math.max(dec.price || 0, unitCost(g)) * P.orderPriceCut;
    const revenue = units * unitPrice / 1000;
    const deposit = o.id === 'deposit' ? revenue * P.depositShare : 0;
    return { units, unitPrice, revenue, deposit, response: o.id, dueRound: g.round + 1 };
  }

  // Cash this quarter's production will need before customers pay (ingredients and packaging)
  function productionCash(g, dec) {
    const P = g.P;
    const due = g.fx.order && g.fx.order.dueRound === g.round ? g.fx.order.units : 0;
    let repeat = 0;
    for (let i = 0; i < NCELL; i++) repeat += g.N[i] * volOf(i);
    const expect = Math.min(g.capacity, Math.max(repeat * 1.1, g.lastSold || 0, g.capacity * 0.6) + due);
    return expect * unitCost(g) / 1000;
  }

  function budget(g, dec) {
    const caps = fundingCaps(g);
    const evs = eventsForRound(g);
    const equity = Math.max(0, Math.min(dec.equity || 0, caps.equity));
    const debt = Math.max(0, Math.min(dec.debt || 0, caps.debt));
    let respCost = 0;
    for (const ev of evs) respCost += chosenResponse(ev, dec.responses).cost;
    const ot = orderTerms(g, dec);
    const extra = (ot ? ot.deposit : 0) + (g.receivables || 0);
    const available = g.cash + equity + debt + extra;
    const spend = spendOf(dec, g.P) + respCost;
    return { available, spend, left: available - spend, ok: spend <= available + 1e-6, caps, equity, debt, extra, respCost, receivables: g.receivables || 0, deposit: ot ? ot.deposit : 0 };
  }

  function sumEarly(g) {
    let s = 0;
    for (let v = 0; v < NV; v++) s += g.N[cellIdx(v, 0)] + g.N[cellIdx(v, 1)];
    return s;
  }

  // ---------- Per-team model ----------
  function teamModel(g, dec, ov) {
    ov = ov || {};
    const P = g.P, fx = g.fx;
    const d = derived(g, dec);
    const fits = fitTable(d);
    const uc = unitCost(g);
    const price = Math.max(dec.price, uc);
    const fw = focusWeights(dec);
    const targetedV = new Set(fw.cells.map(cellV));
    const primaryV = cellV(fw.primary);
    const streak = (g.lastPrimaryV === primaryV ? g.primaryStreak + 1 : 1);
    const gateV = d.wpV.map((wp, v) => ov.noGate ? 1 : Math.pow(Math.min(1, wp / wpThresholdFor(P, v)), P.gatePow));
    const shortage = 0.8 + 0.2 * g.lastFill;
    const failQ = fx.failRounds > 0 ? (fx.failStatement || fx.failRecall ? 0.75 : 0.5) : 1;
    const earlyBase = Math.min(1, sumEarly(g) / 300);
    const cells = [];
    for (let i = 0; i < NCELL; i++) {
      const vi = cellV(i), ci = cellC(i), V = VERTICALS[vi], C = CATEGORIES[ci];
      const m = cellM(P, i);
      const broad = 0.4 * dec.ads * (m / P.totalM);
      const push = broad + fw.w[i] * (0.6 * dec.ads + dec.sales * V.salesEff);
      const comm = P.communityEq * g.eco.community * earlyBase * (targetedV.has(vi) ? 1 : 0.3);
      const refCell = fw.w[i] * dec.refs;
      const ff = fitFactor(fits[vi][ci]);
      const wtp = C.wtp * V.wtp;
      let pf = Math.min(1.25, Math.pow(wtp / price, 2));
      if (ov.noPrice && targetedV.has(vi)) pf = Math.max(pf, 1);
      const reachBase = C.reach * (MAINSTREAM(ci) ? V.mainReach : 1);
      const reach = reachBase + (1 - reachBase) * g.eco.channel / 100;
      const ms = MAINSTREAM(ci) ? ((ov.noGate && targetedV.has(vi)) ? 1 : gateV[vi]) : 1;
      let bh = 1;
      if (targetedV.size === 1 && vi === primaryV) bh = 1 + P.beachheadPerRound * Math.min(streak, P.beachheadMaxRounds);
      else if (targetedV.size >= 3) bh = P.dilution;
      const viral = vi === 0 && fx.viralRounds > 0 ? P.viralMult : 1;
      const orderRep = vi > 0 && fx.orderPenaltyRounds > 0 ? P.orderPenalty : 1;
      const fp = C.pMult * ff * pf * reach * ms * viral;
      const fq = C.qMult * ff * Math.min(1, pf) * reach * ms * bh * failQ * shortage * orderRep;
      let comp = 0;
      const sc = g.schedule.competitor;
      if (!ov.noComp && sc && g.round >= sc.round && sc.vertical === vi && ci >= 1) {
        const refDef = Math.min(1, fw.wv[vi] * dec.refs / 20000) + fx.compRefs;
        comp = P.compMaxShare * (1 - 0.6 * d.wpV[vi] / 100) * (1 - 0.35 * Math.min(1.25, refDef)) * (fx.priceWarRounds > 0 ? 0.85 : 1);
      }
      const presence = push / (P.pHalf * m / 1e5) + (refCell + comm) / (P.qHalf * Math.sqrt(m / 1e5)) + P.shareBase * g.N[i] / m;
      const core = ff * Math.min(1.25, pf) * reach * ms * bh * failQ * (0.6 + 0.4 * d.wpV[vi] / 100);
      const attract = core * Math.pow(P.shareFloor + presence, P.shareExp);
      cells.push({ push, qIn: refCell + comm, refsEM: ci === 2 ? refCell : 0, noChasm: !!(ov.noChasm && targetedV.has(vi)),
        fp, fq, comp, attract, ff, pf, reach });
    }
    return { cells, d, fits, price, uc, gateV, streak, fw, regMult: 1, targetedV };
  }

  // ---------- Pooled demand (new customers per cell; identical to the main engine) ----------
  function poolDemand(market, decs, ovTeam, ov) {
    const P = market.P, teams = market.teams;
    const models = teams.map((g, t) => (g.admin || !decs[t]) ? null : teamModel(g, decs[t], t === ovTeam ? ov : null));
    const active = models.map((x, t) => (x ? t : -1)).filter((t) => t >= 0);
    const single = active.length === 1;
    const NT = zeros();
    teams.forEach((g) => { for (let i = 0; i < NCELL; i++) NT[i] += g.N[i]; });
    const emPen = VERTICALS.map((V, v) => NT[cellIdx(v, 2)] / cellM(P, cellIdx(v, 2)));
    const out = teams.map(() => []);
    const cellInfo = [];
    for (let i = 0; i < NCELL; i++) {
      const vi = cellV(i), ci = cellC(i);
      const m = cellM(P, i);
      let pushTot = 0, qInTot = 0, refsEM = 0, noChasm = false, SA = 0, Fp = 0, Fq = 0, comp = 0;
      for (const t of active) {
        const c = models[t].cells[i];
        pushTot += c.push; qInTot += c.qIn; refsEM += c.refsEM; noChasm = noChasm || c.noChasm;
        const A = single ? 1 : c.attract;
        SA += A; Fp += A * c.fp; Fq += A * c.fq; comp += A * c.comp;
      }
      const remaining = Math.max(0, m - NT[i] - market.churned[i]);
      if (!active.length || SA <= 0) {
        teams.forEach((g, t) => out[t].push({ newDemand: 0, fromP: 0, fromQ: 0, compTaken: 0, share: 0 }));
        cellInfo.push({ remaining, newDemand: 0, p: 0, q: 0, infl: 0 });
        continue;
      }
      Fp /= SA; Fq /= SA; comp /= SA;
      const pDrv = P.p0 + (P.pMax - P.p0) * sCurve(pushTot / (P.pHalf * m / 1e5));
      const qDrv = P.q0 + (P.qMax - P.q0) * sCurve(qInTot / (P.qHalf * Math.sqrt(m / 1e5)));
      const p = pDrv * Fp, q = qDrv * Fq;
      const N = (c) => NT[cellIdx(vi, c)], M = (c) => cellM(P, cellIdx(vi, c));
      let infl;
      if (ci === 0) infl = N(0) / M(0);
      else if (ci === 1) infl = (N(0) + N(1)) / (M(0) + M(1));
      else if (ci === 2) {
        const w = noChasm ? 1 : P.crossWOM + P.bridgeMax * Math.min(1, refsEM / P.bridgeSpend);
        infl = (N(2) + w * (N(0) + N(1))) / M(2);
        for (let u = 0; u < NV; u++) if (u !== vi) infl += P.adjacency[u][vi] * emPen[u];
      } else if (ci === 3) infl = (N(3) + N(2)) / (M(3) + M(2));
      else infl = (N(4) + N(3)) / (M(4) + M(3));
      infl = Math.min(1, infl);
      const raw = p + q * infl;
      const hz = Math.min(P.hazardCap, raw);
      const scale = raw > 0 ? hz / raw : 0;
      const newDemand = remaining * hz * (1 - comp);
      cellInfo.push({ remaining, newDemand, p, q, infl });
      teams.forEach((g, t) => {
        if (!models[t]) { out[t].push({ newDemand: 0, fromP: 0, fromQ: 0, compTaken: 0, share: 0 }); return; }
        const share = single ? 1 : models[t].cells[i].attract / SA;
        out[t].push({ newDemand: newDemand * share, fromP: remaining * p * scale * (1 - comp) * share,
          fromQ: remaining * q * infl * scale * (1 - comp) * share, compTaken: remaining * hz * comp * share, share, p, q });
      });
    }
    return { models, cells: out, cellInfo };
  }

  // ---------- Event responses (start of quarter) ----------
  function valuation(g) { return Math.max(g.P.minValuation, 6 * g.lastRevenue); }

  function applyEvents(g, dec, log) {
    const fx = g.fx;
    const evs = eventsForRound(g);
    for (const ev of evs) {
      const opt = chosenResponse(ev, dec.responses);
      const id = opt.id;
      log.push({ type: ev.type, response: id, cost: opt.cost, vertical: ev.vertical, units: ev.units });
      g.firedEvents.push({ round: g.round, type: ev.type, response: id });
      if (ev.type === 'failure') {
        fx.failRounds = 2; fx.failRecall = id === 'recall'; fx.failStatement = id === 'statement';
        if (id === 'recall') g.attr.rel = Math.min(100, g.attr.rel + 8);
        g.pendingFailure = false;
      } else if (ev.type === 'competitor') {
        if (id === 'refs') fx.compRefs = 0.25;
        if (id === 'price') fx.priceWarRounds = 2;
      } else if (ev.type === 'viral') {
        fx.viralRounds = g.P.viralRounds;
        fx.rush = id === 'rush';
      }
    }
  }

  // ---------- Simulate one quarter ----------
  function simulateMarketRound(market, decsIn) {
    if (market.over) throw new Error('Game over');
    const P = market.P, teams = market.teams;
    const decs = teams.map((g, t) => {
      const raw = decsIn && decsIn[t];
      const d = Object.assign(blankDecision(), raw || {});
      d.responses = (raw && raw.responses) || {};
      d.univ = 0;
      return d;
    });
    const recs = teams.map((g) => ({ round: g.round, events: [], admin: g.admin }));
    const budgets = [], hours = [], effDecs = [], orders = [];
    const start = { teams: teams.map((g) => ({ N: g.N.slice(), backlog: g.backlog.slice() })), churned: market.churned.slice() };

    // Phase 1: budgets, events, funding, owner hours
    teams.forEach((g, t) => {
      const dec = decs[t], rec = recs[t], fx = g.fx;
      if (g.admin) return;
      const b = budget(g, dec);
      if (!b.ok) {
        const disc = spendOf(dec, P);
        const s = clamp((b.available - b.respCost) / Math.max(1, disc), 0, 1);
        SPEND_KEYS.concat(['capacityAdd']).forEach((k) => { dec[k] *= s; });
        if (s < 1) { dec.trial = false; dec.hire = Math.floor(dec.hire * s); }
        rec.trimmed = true;
      }
      budgets[t] = b;
      const newOrder = orderTerms(g, dec);
      // The order due this quarter (accepted last quarter) takes capacity first
      orders[t] = g.fx.order && g.fx.order.dueRound === g.round ? g.fx.order : null;
      if (newOrder) g.fx.order = newOrder; else if (!orders[t]) g.fx.order = null;
      rec.newOrder = newOrder;
      rec.eventsSeen = eventsForRound(g).map((e) => e.type);
      applyEvents(g, dec, rec.events);
      if (b.equity > 0) g.ownership *= 1 - b.equity / (b.equity + valuation(g));
      g.debtBal += b.debt;
      const oh = ownerHours(g, dec);
      hours[t] = oh;
      // Levers work at the share of owner hours they got
      const eff = Object.assign({}, dec);
      SPEND_KEYS.forEach((k) => { eff[k] = dec[k] * oh.factor; });
      effDecs[t] = eff;
    });

    // Phase 2: new customers by the Bass equation, pooled across teams
    const activeDecs = teams.map((g, t) => (g.admin ? null : effDecs[t]));
    const pool = poolDemand(market, activeDecs);

    // Phase 3: production, repeat purchase, stockouts, working capital
    teams.forEach((g, t) => {
      const dec = decs[t], rec = recs[t], fx = g.fx;
      if (g.admin) {
        const startN = sum(g.N);
        for (let i = 0; i < NCELL; i++) { const lost = g.N[i] * P.adminDecay; g.N[i] -= lost; g.churned[i] += lost; market.churned[i] += lost; }
        Object.assign(rec, emptyRecord(g), { decision: dec, admin: true, startN, churnedNow: startN * P.adminDecay });
        const collected = g.receivables || 0; g.receivables = 0;
        g.cash += collected - P.fixedOverhead - g.staff * P.staffCost - g.debtBal * P.debtRate;
        rec.cashEnd = g.cash;
        return;
      }
      const b = budgets[t], oh = hours[t], ot = orders[t];
      const tm = pool.models[t], cells = pool.cells[t];
      // In a cash crunch nothing can be produced this quarter (Addendum A §A7)
      const cap = fx.crunch ? 0 : Math.round(g.capacity * (fx.rush ? 1 + P.rushCap : 1));
      const orderU = ot ? ot.units : 0;
      const orderServed = Math.min(orderU, cap);
      const capRegular = Math.max(0, cap - orderServed);
      let regularDemand = 0;
      for (let k = 0; k < NCELL; k++) regularDemand += (g.N[k] + cells[k].newDemand) * volOf(k);
      const fill = regularDemand > 0 ? Math.min(1, capRegular / regularDemand) : 1;
      const churnRate = P.baseChurn * (1 - P.relChurn * g.attr.rel / 100) * (1 - P.communityRetention * g.eco.community / 100) +
        (fx.failRounds > 0 ? P.failChurn * (fx.failRecall ? 0.5 : 1) : 0);
      const startN = sum(g.N);
      let churnedNow = 0, newFromP = 0, newFromQ = 0, lostDemand = 0, compTaken = 0, totalNew = 0;
      const soldV = [0, 0, 0];
      for (let k = 0; k < NCELL; k++) {
        const c = cells[k], v = cellV(k);
        const ch = g.N[k] * (churnRate + (1 - fill) * P.stockoutChurn);
        churnedNow += ch;
        soldV[v] += (g.N[k] + c.newDemand) * volOf(k) * fill;
        const won = c.newDemand * fill;
        totalNew += c.newDemand;
        lostDemand += c.newDemand * (1 - fill);
        g.N[k] = Math.max(0, g.N[k] - ch + won);
        g.churned[k] += ch; market.churned[k] += ch;
        newFromP += c.fromP * fill; newFromQ += c.fromQ * fill;
        compTaken += c.compTaken;
      }
      g.backlog = zeros();
      const sold = sum(soldV) + orderServed;
      const demand = regularDemand + orderU;
      const util = cap > 0 ? sold / cap : 0;
      if (orderU > orderServed) fx.orderPenaltyRounds = 2; // a large order delivered short hurts trust with business buyers

      let risk = Math.max(P.minRisk, P.failRisk0 * (1 - g.attr.rel / 100) - dec.qa / P.qaScale) + (util > P.strainLevel ? P.strainRisk : 0);
      risk = clamp(risk, 0, 0.95);
      let failed = false;
      if (g.settings.failures) failed = g.settings.randomness ? g.draws[g.round] < risk : risk >= P.detFailThreshold;

      const priceNow = tm.price * (fx.priceWarRounds > 0 ? 0.85 : 1);
      const revV = soldV.map((u) => u * priceNow / 1000);
      const orderRevenue = ot ? orderServed * ot.unitPrice / 1000 : 0;
      const revenue = sum(revV) + orderRevenue;
      const collectedNow = revV.reduce((s, r, v) => s + (VERTICALS[v].pay ? 0 : r), 0);
      const receivablesNext = revV.reduce((s, r, v) => s + (VERTICALS[v].pay ? r : 0), 0) + Math.max(0, orderRevenue - (ot ? ot.deposit * orderServed / Math.max(1, ot.units) : 0));
      const cogs = sold * tm.uc / 1000;
      const overhead = P.fixedOverhead + g.staff * P.staffCost + P.varOverhead * revenue + g.capacity * P.capUpkeep / 1000;
      const capInvest = dec.capacityAdd * P.capCost / 1000;
      const leverSpend = spendOf(dec, P) - capInvest;
      const interest = g.debtBal * P.debtRate;
      const cashStart = g.cash;
      const cashEnd = cashStart + b.equity + b.debt + b.extra + collectedNow - cogs - overhead - leverSpend - capInvest - b.respCost - interest;
      const opProfit = revenue - cogs - overhead - leverSpend;

      Object.assign(rec, {
        decision: dec, price: tm.price, unitCost: tm.uc, d: tm.d, gateV: tm.gateV, streak: tm.streak,
        demand, sold, capacity: cap, fill, util, newFromP, newFromQ, fromBacklog: 0,
        lostDemand, compTaken, churnRate, churnedNow, startN, newCustomersDemanded: totalNew,
        risk, failed, revenue, partnerShare: 0, cogs, overhead, leverSpend, capInvest, interest, eventCost: b.respCost,
        equity: b.equity, debt: b.debt, extraCash: b.deposit, collected: collectedNow + b.receivables, receivablesNext, cashStart, cashEnd, opProfit,
        order: ot ? { units: orderU, served: orderServed, revenue: orderRevenue, deposit: ot.deposit, response: ot.response } : null,
        hours: oh, staff: g.staff,
        cellDemand: cells.map((c) => c.newDemand), cellShare: cells.map((c) => c.share),
        cellFit: tm.cells.map((c) => c.ff), targets: tm.fw.cells, soldV,
        _fill: fill, _failed: failed, _tm: tm,
      });
    });

    // Phase 4: counterfactuals for "why this happened"
    teams.forEach((g, t) => {
      const rec = recs[t];
      if (g.admin) { rec.cf = { gate: 0, chasm: 0, price: 0 }; return; }
      const tv = rec._tm.targetedV;
      const inT = (k) => tv.has(cellV(k));
      const base = sum(pool.cells[t].map((c, k) => (inT(k) ? c.newDemand : 0)));
      const cf = (ov) => {
        const alt = poolDemand(market, activeDecs, t, ov);
        return Math.max(0, sum(alt.cells[t].map((c, k) => (inT(k) ? c.newDemand : 0))) - base);
      };
      rec.cf = withStartState(market, start, () => ({ gate: cf({ noGate: true }), chasm: cf({ noChasm: true }), price: cf({ noPrice: true }) }));
    });

    // Phase 5: advance state
    teams.forEach((g, t) => {
      const dec = decs[t], rec = recs[t], fx = g.fx;
      if (!rec.admin) {
        const eff = effDecs[t];
        g.cash = rec.cashEnd;
        g.receivables = rec.receivablesNext;
        g.lastRevenue = rec.revenue;
        g.lastFill = rec._fill;
        g.lastSold = rec.sold;
        g.cumOutput += rec.sold;
        g.capacity += Math.round(dec.capacityAdd);
        g.staff += Math.round(dec.hire || 0);
        g.lastPrimaryV = cellV(rec._tm.fw.primary); g.primaryStreak = rec.streak;
        const gain = (spend, cur) => spend / P.rdCostPerPoint * (1 - cur / 110);
        const A = g.attr;
        A.perf = Math.min(100, A.perf + gain(eff.rdPerf, A.perf));
        A.compat = Math.min(100, A.compat + gain(eff.rdCompat, A.compat));
        A.ease = Math.min(100, A.ease + gain(eff.rdEase, A.ease));
        A.rel = Math.min(100, A.rel + gain(eff.rdRel, A.rel));
        const earlyBase = Math.min(1, sumEarly(g) / 300);
        const e = g.eco, C = P.cost;
        e.community = Math.min(100, e.community * P.retention + eff.community / C.community * (0.3 + 0.7 * earlyBase));
        e.tpV = e.tpV.map((x, v) => Math.min(100, x * P.retention + eff.tp * rec._tm.fw.wv[v] / C.tp));
        e.os = Math.min(100, e.os * P.retention + eff.os / C.os);
        e.channel = Math.min(100, e.channel * P.retention + eff.channels / C.channel);
        if (fx.failRounds > 0) fx.failRounds--;
        if (fx.priceWarRounds > 0) fx.priceWarRounds--;
        if (fx.viralRounds > 0) fx.viralRounds--;
        if (fx.orderPenaltyRounds > 0 && !(rec.order && rec.order.units > rec.order.served && rec.round === g.round)) fx.orderPenaltyRounds--;
        fx.rush = false;
        fx.crunch = false;
        if (fx.order && fx.order.dueRound <= g.round) fx.order = null;
        if (rec._failed) g.pendingFailure = true;
      }
      delete rec._fill; delete rec._failed; delete rec._tm;
      finishRecord(g, rec);
    });

    const NT = zeros(); teams.forEach((g) => g.N.forEach((x, i) => { NT[i] += x; }));
    market.history.push({
      round: market.round, NT, adoption: adoptionOf(P, NT),
      cellNewDemand: pool.cellInfo.map((c) => c.newDemand),
      teamAdoption: teams.map((g) => g.history[g.history.length - 1].adoption),
    });
    market.round++;
    if (market.round > market.settings.rounds) market.over = true;
    teams.forEach((g) => { g.round = market.round; g.over = market.over; });
    return recs;
  }

  function withStartState(market, start, fn) {
    const saved = market.teams.map((g) => ({ N: g.N, backlog: g.backlog }));
    const savedChurned = market.churned;
    market.teams.forEach((g, t) => { g.N = start.teams[t].N; g.backlog = start.teams[t].backlog; });
    market.churned = start.churned;
    try { return fn(); } finally {
      market.teams.forEach((g, t) => { g.N = saved[t].N; g.backlog = saved[t].backlog; });
      market.churned = savedChurned;
    }
  }

  // Reach weighted by quarterly volume, so business buyers count as much as their purchases (Addendum A §A9)
  function adoptionOf(P, N) {
    let v = 0;
    for (let i = 0; i < NCELL; i++) v += N[i] * volOf(i);
    return v / P.totalVol;
  }

  function emptyRecord(g) {
    return { price: 0, unitCost: unitCost(g), d: derived(g, null), demand: 0, sold: 0, capacity: g.capacity, fill: 0, util: 0,
      newFromP: 0, newFromQ: 0, fromBacklog: 0, lostDemand: 0, compTaken: 0, churnRate: g.P.adminDecay, churnedNow: 0,
      risk: 0, failed: false, revenue: 0, partnerShare: 0, cogs: 0, overhead: 0, leverSpend: 0, capInvest: 0, interest: 0,
      eventCost: 0, equity: 0, debt: 0, extraCash: 0, cashStart: g.cash, cashEnd: g.cash, cf: { gate: 0, chasm: 0, price: 0 },
      gateV: [0, 0, 0], startN: sum(g.N), targets: [], soldV: [0, 0, 0], opProfit: -g.P.fixedOverhead, order: null, hours: null, staff: g.staff };
  }

  // Business health at this quarter (Addendum A §A9): cash covers a quarter of fixed costs, and operating profit
  // was positive in this and the previous quarter. Both 1.0, one 0.75, neither 0.5.
  function healthOf(g, rec) {
    const prev = g.history[g.history.length - 1];
    const cashOk = !g.admin && g.cash >= fixedCosts(g);
    const profitOk = !rec.admin && rec.opProfit > 0 && !!prev && !prev.admin && prev.opProfit > 0;
    return cashOk && profitOk ? 1 : cashOk || profitOk ? 0.75 : 0.5;
  }

  function finishRecord(g, rec) {
    const P = g.P;
    rec.N = g.N.slice();
    rec.active = sum(g.N);
    rec.adoption = adoptionOf(P, g.N);
    rec.penCat = CATEGORIES.map((C, ci) => {
      let n = 0, m = 0;
      for (let v = 0; v < NV; v++) { n += g.N[cellIdx(v, ci)]; m += cellM(P, cellIdx(v, ci)); }
      return n / m;
    });
    rec.penVert = VERTICALS.map((V, vi) => { let n = 0; for (let c = 0; c < NC; c++) n += g.N[cellIdx(vi, c)]; return n / P.mV[vi]; });
    rec.emPen = VERTICALS.map((V, vi) => g.N[cellIdx(vi, 2)] / cellM(P, cellIdx(vi, 2)));
    if (g.chasmRound == null && Math.max.apply(null, rec.emPen) >= P.chasmPen) g.chasmRound = rec.round;
    rec.chasmRound = g.chasmRound;
    const dAfter = derived(g, null);
    rec.wpV = dAfter.wpV; rec.wp = dAfter.wp;
    rec.wpInForce = rec.d ? rec.d.wpV : dAfter.wpV;
    rec.attrAfter = Object.assign({}, g.attr);
    rec.ecoAfter = JSON.parse(JSON.stringify(g.eco));
    rec.capacityNext = g.capacity;
    rec.ownership = g.ownership;
    rec.debtBal = g.debtBal;
    rec.staffNext = g.staff;
    rec.drivers = rec.admin ? [{ key: 'admin', dir: -1, value: rec.churnedNow }] : drivers(rec);
    // Negative cash stops production next quarter; administration only when money owed to the business cannot cover it
    if (!g.admin && g.cash < 0) { if (g.cash + (g.receivables || 0) < 0) g.admin = true; else g.fx.crunch = true; }
    rec.adminNext = g.admin;
    rec.crunchNext = !!g.fx.crunch;
    rec.cashEnd = g.cash;
    rec.health = healthOf(g, rec);
    rec.score = rec.adoption * rec.health;
    rec.stage = stageOf(g, rec);
    rec.pendingFailure = g.pendingFailure;
    g.history.push(rec);
  }

  function stageOf(g, rec) {
    if (rec.admin || g.admin) return 'administration';
    if (g.chasmRound == null) {
      const eaPen = VERTICALS.map((V, v) => g.N[cellIdx(v, 1)] / cellM(g.P, cellIdx(v, 1)));
      return Math.max.apply(null, eaPen) >= 0.15 ? 'chasm' : 'introduction';
    }
    if (rec.adoption < 0.16) return 'early_growth';
    if (rec.adoption < 0.5) return 'tornado';
    return 'maturity';
  }

  function drivers(rec) {
    const list = [
      { key: 'p', dir: +1, value: rec.newFromP },
      { key: 'q', dir: +1, value: rec.newFromQ },
      { key: 'gate', dir: -1, value: rec.cf.gate },
      { key: 'chasm', dir: -1, value: rec.cf.chasm },
      { key: 'price', dir: -1, value: rec.cf.price },
      { key: 'capacity', dir: -1, value: rec.lostDemand },
      { key: 'churn', dir: -1, value: rec.churnedNow },
      { key: 'competitor', dir: -1, value: rec.compTaken },
      { key: 'crunch', dir: -1, value: rec.capacity === 0 ? rec.churnedNow : 0 },
    ];
    return list.filter((x) => x.value >= 1).sort((a, b) => b.value - a.value).slice(0, 3);
  }

  function score(g) {
    const last = g.history[g.history.length - 1];
    return last ? last.score : 0;
  }

  function bassCurve(p, q, m, rounds) {
    const out = [];
    for (let t = 0; t <= rounds; t++) {
      const e = Math.exp(-(p + q) * t);
      out.push(m * (1 - e) / (1 + (q / p) * e));
    }
    return out;
  }

  function replay(settings, teamCount, decisions) {
    const m = createMarket(settings, teamCount);
    for (const roundDecs of decisions || []) {
      if (m.over) break;
      simulateMarketRound(m, roundDecs);
    }
    return m;
  }

  function createGame(settings) { return createMarket(settings, 1).teams[0]; }
  function simulateRound(g, dec) { return simulateMarketRound(g.market, [dec])[0]; }

  const api = { ENGINE_VERSION, EDITION, PRICE_MAX, OFFERED_PRESETS, VERTICALS, CATEGORIES, NV, NC, NCELL, MAX_TEAMS, cellV, cellC, cellIdx, cellM, BASE, PRESETS, DEFAULT_SETTINGS,
    UNLOCK, SPEND_KEYS, EVENT_RESPONSES, normalizeSettings, buildParams, createMarket, simulateMarketRound, replay,
    createGame, simulateRound, blankDecision, sanitizeDecision, budget, fundingCaps, eventsForRound, derived,
    unitCost, score, bassCurve, spendOf, focusWeights, chosenResponse, wpThresholdFor, stageOf,
    ownerHours, fixedCosts, orderTerms, productionCash, adoptionOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChasmEngineUMKM = api;
})(typeof window !== 'undefined' ? window : globalThis);
