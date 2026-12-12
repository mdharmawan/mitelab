/* Engine calibration harness (PRD Addendum B: lock one engine version for the whole study).
 *
 * Runs the scripted strategies from sim-strategies.js plus a sweep of randomly generated strategies,
 * then checks pass/fail criteria taken from the PRD:
 *   C1 theory ordering   strategies that follow Moore (beachhead, whole product) beat ones that ignore it on average,
 *                        on every preset (at least 1.5 times the adoption)
 *   C2 chasm timing      theory-aligned scripts cross the chasm in rounds 4 to 7 on Standard (PRD §4 story arc)
 *   C3 scaling punished  no-capacity and over-scaling scripts finish in the bottom three
 *   C4 difficulty        Easy >= Standard >= Hard for every theory-aligned script
 *   C5 no shortcut       the top 5% of random strategies all crossed the chasm and (nearly all) built a whole product
 *                        above the threshold; no strategy without capacity growth reaches the top half
 *   C6 measure validity  matched twins: a strategy beats its own copy that sprays across all verticals, and its own copy
 *                        with no ecosystem spend, in at least 65% of pairs. This is what lets the behavioural measures
 *                        in Addendum B §B6 (focus, whole-product timing) mean what they claim
 *   C7 spread            random strategies produce a wide range of outcomes (the game discriminates)
 *   C8 determinism       replaying the same decisions gives identical results
 *
 * Usage:  node test/calibrate.js            full report (about 5 seconds)
 *         node test/calibrate.js --quick    smaller sweep, used by npm test
 *         node test/calibrate.js --umkm     the UMKM Edition engine (shared/engine-umkm.js, PRD Addendum A).
 *                                           C2 becomes "a beachhead strategy crosses by quarter 7, before spray
 *                                           and early-market-only strategies", and C9 checks the large-order trap.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const UMKM = process.argv.includes('--umkm') || process.env.EDITION === 'umkm';
const E = require(UMKM ? '../shared/engine-umkm.js' : '../shared/engine.js');

const QUICK = process.argv.includes('--quick');
// Tuning hook for parameter sweeps (test only): CAL_TUNE='{"base":{...},"hard":{...}}' patches the engine in memory
if (process.env.CAL_TUNE) {
  const t = JSON.parse(process.env.CAL_TUNE);
  Object.assign(E.BASE, t.base || {});
  for (const k of ['easy', 'standard', 'hard']) if (t[k]) Object.assign(E.PRESETS[k], t[k]);
}
const N_RANDOM = QUICK ? 150 : 1500;
const SEEDS = QUICK ? [1, 7] : [1, 7, 13];
const PRESETS = ['easy', 'standard', 'hard'];

// ---------- load the scripted strategies and their factory ----------
let strategies, mk;
if (UMKM) ({ strategies, mk } = require('./sim-umkm.js'));
else {
  const src = fs.readFileSync(path.join(__dirname, 'sim-strategies.js'), 'utf8');
  const body = src.slice(0, src.indexOf('function run('));
  ({ strategies, mk } = new Function('require', 'E_ENGINE', body.replace(/const E = require\([^)]*\);/, 'const E = E_ENGINE;') + '\nreturn { strategies, mk };')(require, E));
}
const THEORY = UMKM ? ['beachheadHH', 'beachheadB2B', 'bowlingAlley', 'bowlToRetail'] : ['beachheadBld', 'beachheadWh', 'bowlingAlley', 'bowlToHomes'];
const IGNORE = UMKM ? ['sprayThin', 'noWholeProduct', 'earlyOnly', 'adsBlitz', 'tasteOnly'] : ['sprayThin', 'noEcosystem', 'earlyOnly', 'adsBlitz', 'engineers'];
// Price ranges for random strategies: $ per site (main) or Rp per pouch (UMKM)
const PRICE = UMKM ? { early: [24000, 10000], late: [19000, 11000] } : { early: [3000, 5000], late: [1800, 4500] };

// ---------- seeded RNG for the random sweep ----------
function rng32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const SPEND = ['rdPerf', 'rdCompat', 'rdEase', 'rdRel', 'qa', 'ads', 'sales', 'refs', 'channels', 'community', 'univ', 'tp', 'os'].filter((k) => !(UMKM && k === 'univ'));
const INN = 0, EA = 1, EM = 2, LM = 3;
const C = E.cellIdx;

// A random strategy is drawn as a spec (all random choices made up front), then built into a decision
// function. Building the same spec with a variant gives a matched twin that differs in one thing only.
function randomSpec(R) {
  const pick = (a) => a[Math.floor(R() * a.length)];
  const v1 = Math.floor(R() * 3), v2 = (v1 + 1 + Math.floor(R() * 2)) % 3;
  const spec = { path: pick(['focus', 'focus', 'two', 'spray', 'earlyOnly', 'emDirect']), v1, v2, v3: 3 - v1 - v2,
    sw: 2 + Math.floor(R() * 6) };
  spec.expand = R() < 0.5 ? spec.sw + 1 + Math.floor(R() * 4) : 99;
  spec.w0 = {}; spec.w1 = {};
  SPEND.forEach((k) => { spec.w0[k] = Math.pow(R(), 2.5); spec.w1[k] = R() < 0.5 ? spec.w0[k] : Math.pow(R(), 2.5); });
  spec.early = PRICE.early[0] + R() * PRICE.early[1]; spec.late = PRICE.late[0] + R() * PRICE.late[1];
  spec.hireAt = UMKM && R() < 0.6 ? 2 + Math.floor(R() * 4) : 0;
  spec.capMode = R() < 0.1 ? 'none' : R() < 0.08 ? 'huge' : undefined;
  spec.respond = {};
  for (const ev of Object.keys(E.EVENT_RESPONSES)) spec.respond[ev] = pick(E.EVENT_RESPONSES[ev]).id;
  spec.trialUntil = R() < 0.4 ? 1 + Math.floor(R() * 3) : 0;
  spec.markup = 1 + R() * 0.5; spec.capGrowth = 1 + R() * 1.5;
  spec.debt = R() < 0.4 ? R() : 0; spec.spendShare = 0.5 + R() * 0.5; spec.noRaise = R() < 0.25;
  return spec;
}
const ECO = ['community', 'univ', 'tp', 'os'];
function buildStrategy(spec, variant) {
  variant = variant || {};
  const path = variant.path || spec.path;
  const { v1, v2, v3, sw, expand } = spec;
  const target = (r) => {
    if (path === 'spray') return r < sw ? [C(v1, EA), C(v2, EA), C(v3, EA)] : [C(v1, EM), C(v2, EM), C(v3, EM)];
    if (path === 'earlyOnly') return [C(v1, EA), C(v2, EA), C(v3, EA)];
    if (path === 'emDirect') return r >= expand ? [C(v1, EM), C(v2, EM)] : [C(v1, EM)];
    if (path === 'two') return r < sw ? [C(v1, EA), C(v2, EA)] : [C(v1, EM), C(v2, EM)];
    if (r < sw) return [C(v1, EA), C(v1, INN)];
    if (r >= expand) return [C(v2, EM), C(v1, EM), C(v1, LM)];
    return [C(v1, EM), C(v1, EA)];
  };
  // noEco: the same total spend, with the ecosystem share moved pro rata to the other levers
  const mix = (w) => { if (!variant.noEco) return w; const o = Object.assign({}, w); ECO.forEach((k) => { o[k] = 0; }); return o; };
  const w0 = mix(spec.w0), w1 = mix(spec.w1);
  return mk({
    target, price: (r) => (r < sw ? spec.early : spec.late), markup: spec.markup,
    frac: (r) => (r < sw ? w0 : w1), respond: spec.respond, capacity: spec.capMode, capGrowth: spec.capGrowth,
    debt: spec.debt, spendShare: spec.spendShare, noRaise: spec.noRaise, trial: (r) => r <= spec.trialUntil,
    hire: (r) => (spec.hireAt && (r === spec.hireAt || r === spec.hireAt + 3) ? 1 : 0),
  });
}
function randomStrategy(R) { const spec = randomSpec(R); return { fn: buildStrategy(spec), spec }; }

// ---------- play one game and measure it ----------
function play(strat, settings) {
  const g = E.createGame(settings);
  while (!g.over) E.simulateRound(g, strat(g, g.round));
  const H = g.history;
  const early = H.filter((h) => h.round <= 6 && !h.admin);
  const F = early.length ? early.reduce((s, h) => s + E.focusWeights(h.decision).w.reduce((a, x) => a + x * x, 0), 0) / early.length : 0;
  const tot = (h) => E.spendOf(h.decision, g.P);
  const ecoShare = H.reduce((s, h) => s + (h.admin ? 0 : h.decision.tp + h.decision.community + h.decision.os + h.decision.univ), 0) /
    Math.max(1, H.reduce((s, h) => s + (h.admin ? 0 : tot(h)), 0));
  const sell = (h) => h.decision.ads + h.decision.sales + h.decision.refs + h.decision.community;
  const qShare = H.reduce((s, h) => s + (h.admin ? 0 : h.decision.refs + h.decision.community), 0) / Math.max(1, H.reduce((s, h) => s + (h.admin ? 0 : sell(h)), 0));
  let wpRound = null;
  for (const h of H) if (wpRound == null && h.wpV.some((x, v) => x >= E.wpThresholdFor(g.P, v))) wpRound = h.round;
  const sold = H.filter((h) => !h.admin && h.demand > 0);
  const capRatio = sold.reduce((x, h) => x + Math.min(1.5, h.capacity / h.demand), 0) / Math.max(1, sold.length);
  return { score: E.score(g), chasm: g.chasmRound, admin: g.admin, F, ecoShare, qShare, wpRound, capRatio,
    minRunway: Math.min(...H.map((h) => h.cashEnd)) / g.P.fixedOverhead };
}

const mean = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) * (x - m)))); };
function ranks(a) { const idx = a.map((x, i) => [x, i]).sort((p, q) => p[0] - q[0]); const r = new Array(a.length); for (let i = 0; i < idx.length;) { let j = i; while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++; for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2; i = j + 1; } return r; }
function spearman(x, y) { const rx = ranks(x), ry = ranks(y), mx = mean(rx), my = mean(ry); let n = 0, dx = 0, dy = 0; for (let i = 0; i < x.length; i++) { n += (rx[i] - mx) * (ry[i] - my); dx += (rx[i] - mx) ** 2; dy += (ry[i] - my) ** 2; } return n / Math.sqrt(dx * dy); }

module.exports = { randomSpec, buildStrategy, randomStrategy, play, rng32, strategies, mk, spearman, mean, THEORY, IGNORE, twinTest };

// Matched twins: the same random spec played twice, changing one thing. Returns the share of pairs the
// first variant wins and the mean gain in adoption points.
function twinTest(preset, n, seedBase, filter, a, b) {
  const R = rng32(seedBase);
  let wins = 0, ties = 0, pairs = 0, gain = 0;
  for (let tries = 0; pairs < n && tries < n * 20; tries++) {
    const spec = randomSpec(R);
    if (!filter(spec)) continue;
    const seed = SEEDS[pairs % SEEDS.length];
    const x = play(buildStrategy(spec, a), { preset, seed }).score, y = play(buildStrategy(spec, b), { preset, seed }).score;
    pairs++; gain += (x - y) * 100;
    if (Math.abs(x - y) < 1e-6) ties++; else if (x > y) wins++;
  }
  return { pairs, winRate: wins / Math.max(1, pairs - ties), gain: gain / Math.max(1, pairs) };
}
if (require.main === module) main();

// ---------- run ----------
function main() {
const t0 = Date.now();
const checks = [];
// Presets the edition does not offer to players (E.OFFERED_PRESETS) are still simulated and reported, but their
// checks are information only: a failing check there keeps the preset off the setup screen, not the engine lock
const OFFERED = E.OFFERED_PRESETS || PRESETS;
const check = (id, ok, detail) => {
  const p = PRESETS.find((x) => id.endsWith('· ' + x));
  checks.push({ id, ok, detail, info: !!(p && !OFFERED.includes(p)) });
};
const report = { scripted: {}, random: {} };

for (const preset of PRESETS) {
  const rows = {};
  for (const name of Object.keys(strategies)) {
    const res = SEEDS.map((seed) => play(strategies[name], { preset, seed }));
    rows[name] = { mean: mean(res.map((r) => r.score)) * 100, chasm: res.map((r) => r.chasm), admin: res.filter((r) => r.admin).length };
  }
  report.scripted[preset] = rows;
}

// C1 theory ordering
for (const preset of PRESETS) {
  const r = report.scripted[preset];
  const th = mean(THEORY.map((n) => r[n].mean)), ig = mean(IGNORE.map((n) => r[n].mean));
  const bestIgnore = Math.max(...IGNORE.map((n) => r[n].mean)), worstTheory = Math.min(...THEORY.map((n) => r[n].mean));
  check('C1 theory ordering · ' + preset, th >= ig * 1.5,
    `theory-aligned mean ${th.toFixed(1)}% vs theory-ignoring ${ig.toFixed(1)}% (for information: weakest aligned ${worstTheory.toFixed(1)}%, strongest ignoring ${bestIgnore.toFixed(1)}%)`);
}
// C2 chasm timing on Standard
{
  const r = report.scripted.standard;
  if (!UMKM) {
    const all = THEORY.flatMap((n) => r[n].chasm);
    check('C2 chasm timing · standard', all.every((x) => x != null && x >= 4 && x <= 7), `theory-aligned crossing rounds: ${[...new Set(all)].sort().join(', ')}`);
  } else {
    // UMKM (Addendum A story arc): a beachhead crosses into one mainstream vertical by quarter 7, earlier than spray or early-market-only play
    const first = (n) => Math.min(...r[n].chasm.map((x) => (x == null ? 99 : x)));
    const bestTheory = Math.min(...THEORY.map(first)), bestIgnore = Math.min(first('sprayThin'), first('earlyOnly'));
    check('C2 chasm timing · standard', bestTheory <= 7 && bestTheory < bestIgnore,
      `first beachhead crossing in quarter ${bestTheory}; spray / early-market-only: ${bestIgnore === 99 ? 'never' : 'quarter ' + bestIgnore}`);
  }
}
// C3 scaling punished
for (const preset of PRESETS) {
  const r = report.scripted[preset];
  const order = Object.keys(r).sort((a, b) => r[a].mean - r[b].mean);
  const bottom = order.slice(0, 3);
  check('C3 scaling failures punished · ' + preset, bottom.includes('noCapacity') && bottom.includes('overScale'), `bottom three: ${bottom.join(', ')}`);
}
// C4 difficulty ordering
{
  const bad = THEORY.filter((n) => !(report.scripted.easy[n].mean >= report.scripted.standard[n].mean && report.scripted.standard[n].mean >= report.scripted.hard[n].mean));
  check('C4 difficulty ordering', bad.length === 0, bad.length ? 'out of order: ' + bad.join(', ') : 'easy ≥ standard ≥ hard for every theory-aligned script');
}

// random sweep
for (const preset of PRESETS) {
  const R = rng32(preset === 'easy' ? 101 : preset === 'standard' ? 202 : 303);
  const runs = [];
  for (let i = 0; i < N_RANDOM; i++) {
    const { fn, spec } = randomStrategy(R);
    const seed = SEEDS[i % SEEDS.length];
    runs.push(Object.assign(play(fn, { preset, seed }), { spec }));
  }
  const sc = runs.map((r) => r.score * 100);
  const bestTheory = Math.max(...THEORY.map((n) => report.scripted[preset][n].mean));
  const best = runs.reduce((a, b) => (b.score > a.score ? b : a));
  const top = runs.slice().sort((a, b) => b.score - a.score).slice(0, Math.ceil(runs.length / 10));
  const pathMix = {}; top.forEach((r) => { pathMix[r.spec.path] = (pathMix[r.spec.path] || 0) + 1; });
  const rho = {
    focus: spearman(runs.map((r) => r.F), sc),
    ecosystem: spearman(runs.map((r) => r.ecoShare), sc),
    wordOfMouth: spearman(runs.map((r) => r.qShare), sc),
  };
  report.random[preset] = { n: runs.length, mean: mean(sc), sd: sd(sc), p10: sc.slice().sort((a, b) => a - b)[Math.floor(sc.length * 0.1)],
    p90: sc.slice().sort((a, b) => a - b)[Math.floor(sc.length * 0.9)], max: best.score * 100, bestSpec: best.spec,
    crossed: runs.filter((r) => r.chasm != null).length / runs.length, admin: runs.filter((r) => r.admin).length / runs.length, topDecilePaths: pathMix, rho };
  const top5 = runs.slice().sort((a, b) => b.score - a.score).slice(0, Math.ceil(runs.length / 20));
  const half = runs.slice().sort((a, b) => b.score - a.score).slice(0, Math.ceil(runs.length / 2));
  const crossedTop = top5.filter((r) => r.chasm != null).length / top5.length;
  const wpTop = top5.filter((r) => r.wpRound != null).length / top5.length;
  const noCapInHalf = half.filter((r) => r.spec.capMode === 'none').length;
  report.random[preset].top5 = { crossed: crossedTop, wholeProduct: wpTop, noCapacityInTopHalf: noCapInHalf };
  check('C5 no shortcut · ' + preset, crossedTop >= 0.95 - 1e-9 && wpTop >= 0.9 && noCapInHalf === 0,
    `top 5%: ${(crossedTop * 100).toFixed(1)}% crossed the chasm, ${(wpTop * 100).toFixed(0)}% built a whole product; no-capacity strategies in top half: ${noCapInHalf} ` +
    `(for information: best random ${(best.score * 100).toFixed(1)}% vs best hand-written script ${bestTheory.toFixed(1)}%)`);
  // C6 measure validity: matched twins (one change, everything else identical)
  const sane = (sp) => sp.capMode === undefined;
  const nT = QUICK ? 60 : 400;
  const focusTwin = twinTest(preset, nT, 11, (sp) => sane(sp) && sp.path === 'focus', {}, { path: 'spray' });
  const ecoTwin = twinTest(preset, nT, 23, sane, {}, { noEco: true });
  report.random[preset].twins = { focus: focusTwin, ecosystem: ecoTwin };
  check('C6 focus matters · ' + preset, focusTwin.winRate >= 0.65 && focusTwin.gain > 0,
    `beachhead twin beats its spray twin in ${(focusTwin.winRate * 100).toFixed(0)}% of ${focusTwin.pairs} pairs, mean gain ${focusTwin.gain.toFixed(2)} pts (raw Spearman focus ${rho.focus.toFixed(2)})`);
  check('C6 whole product matters · ' + preset, ecoTwin.winRate >= 0.65 && ecoTwin.gain > 0,
    `twin with ecosystem spend beats its no-ecosystem twin in ${(ecoTwin.winRate * 100).toFixed(0)}% of ${ecoTwin.pairs} pairs, mean gain ${ecoTwin.gain.toFixed(2)} pts`);
  check('C7 spread · ' + preset, report.random[preset].p90 - report.random[preset].p10 > 5,
    `random strategies: 10th percentile ${report.random[preset].p10.toFixed(1)}%, 90th ${report.random[preset].p90.toFixed(1)}%`);
}

// C9 (UMKM) the large-order trap: accepting without preparing does worse than asking for a deposit, on every preset
if (UMKM) {
  for (const preset of PRESETS) {
    const r = report.scripted[preset];
    check('C9 large-order trap · ' + preset, r.greedyOrder.mean < r.beachheadHH.mean * 0.75,
      `accept outright ${r.greedyOrder.mean.toFixed(1)}% vs the same strategy asking for a deposit ${r.beachheadHH.mean.toFixed(1)}%`);
  }
}

// C8 determinism
{
  const m1 = E.createMarket({ seed: 9 }, 3), log = [];
  const L = UMKM ? ['beachheadB2B', 'sprayThin', 'beachheadHH'] : ['bowlToHomes', 'sprayThin', 'beachheadBld'];
  while (!m1.over) { const d = m1.teams.map((g, t) => strategies[L[t]](g, g.round)); log.push(JSON.parse(JSON.stringify(d))); E.simulateMarketRound(m1, d); }
  const m2 = E.replay({ seed: 9 }, 3, log);
  const same = JSON.stringify(m1.teams.map((g) => g.history.map((h) => [h.active, h.cashEnd]))) === JSON.stringify(m2.teams.map((g) => g.history.map((h) => [h.active, h.cashEnd])));
  check('C8 determinism', same, same ? 'replay reproduces every round exactly' : 'replay differs');
}

// ---------- print ----------
console.log(`${UMKM ? 'UMKM Edition engine' : 'Engine'} ${E.ENGINE_VERSION || '(no version)'} · ${QUICK ? 'quick' : 'full'} calibration · ${N_RANDOM} random strategies per preset · seeds ${SEEDS.join(', ')}\n`);
for (const preset of PRESETS) {
  const r = report.scripted[preset];
  console.log(`### ${preset} · scripted strategies (mean adoption, chasm round by seed, administrations)`);
  Object.keys(r).sort((a, b) => r[b].mean - r[a].mean).forEach((n) => console.log(`  ${n.padEnd(18)} ${r[n].mean.toFixed(2).padStart(6)}%  chasm ${r[n].chasm.map((x) => x || '–').join('/').padEnd(9)} admin ${r[n].admin}/${SEEDS.length}`));
  const q = report.random[preset];
  console.log(`  random sweep: mean ${q.mean.toFixed(1)}% sd ${q.sd.toFixed(1)} · p10 ${q.p10.toFixed(1)} p90 ${q.p90.toFixed(1)} max ${q.max.toFixed(1)} · crossed ${(q.crossed * 100).toFixed(0)}% · administration ${(q.admin * 100).toFixed(0)}%`);
  console.log(`  top-decile paths: ${JSON.stringify(q.topDecilePaths)} · best: ${JSON.stringify(q.bestSpec)}\n`);
}
let failed = 0;
const counted = checks.filter((c) => !c.info);
for (const c of checks) { if (!c.ok && !c.info) failed++; console.log(`${c.info ? (c.ok ? 'info' : 'INFO') : c.ok ? 'PASS' : 'FAIL'}  ${c.id}: ${c.detail}`); }
const notOffered = PRESETS.filter((p) => !OFFERED.includes(p));
console.log(`\n${counted.length - failed}/${counted.length} checks passed · ${((Date.now() - t0) / 1000).toFixed(1)} s` +
  (notOffered.length ? ` · not offered to players, shown as information: ${notOffered.join(', ')}` : ''));
if (process.argv.includes('--json')) fs.writeFileSync(path.join(__dirname, UMKM ? 'calibration-umkm-result.json' : 'calibration-result.json'), JSON.stringify({ engine: E.ENGINE_VERSION, checks, report }, null, 1));
if (failed) process.exit(1);
}
