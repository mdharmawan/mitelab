// UMKM Edition balance harness: scripted strategies across presets and seeds (prices in rupiah, money in Rp thousands).
// Reuses the strategy factory from sim-strategies.js with the UMKM engine.
//   node test/sim-umkm.js                 table for all presets
//   node test/sim-umkm.js one <name> [preset] [seed]   one run, quarter by quarter
'use strict';
const fs = require('fs');
const path = require('path');
const E = require('../shared/engine-umkm.js');
const src = fs.readFileSync(path.join(__dirname, 'sim-strategies.js'), 'utf8');
const body = src.slice(0, src.indexOf('const balanced'));
const mk0 = new Function('require', 'E_ENGINE', body.replace(/const E = require\([^)]*\);/, 'const E = E_ENGINE;') + '\nreturn mk;')(require, E);
const C = E.cellIdx;
const HH = 0, B2B = 1, RET = 2, INN = 0, EA = 1, EM = 2, LM = 3;

// mk() from the main harness plus hiring, a capacity cap tied to cash, and no spending during a cash crunch
function mk(opts) {
  // A small business spends part of its cash and raises money only when cash runs low
  opts = Object.assign({ spendShare: 0.6 }, opts);
  const base = mk0(Object.assign({}, opts, { noRaise: true }));
  return function (g, r) {
    const d = base(g, r);
    d.hire = opts.hire ? opts.hire(r, g) : 0;
    if (!opts.noRaise && g.cash < 2 * E.fixedCosts(g)) d.equity = E.fundingCaps(g).equity;
    if (g.fx.crunch) { E.SPEND_KEYS.forEach((k) => { d[k] = 0; }); d.capacityAdd = 0; d.trial = false; d.hire = 0; }
    // keep a reserve for a quarter of fixed costs; trim if the plan would leave less
    const b = E.budget(g, d), reserve = (E.fixedCosts(g) + E.productionCash(g, d)) * (opts.reserve == null ? 1 : opts.reserve);
    if (b.left < reserve && b.spend > 0) {
      const s = Math.max(0, Math.min(1, (b.available - reserve - b.respCost) / Math.max(1, b.spend - b.respCost)));
      E.SPEND_KEYS.concat(['capacityAdd']).forEach((k) => { d[k] = Math.floor(d[k] * s); });
      if (s < 1) d.hire = 0;
    }
    return d;
  };
}

const wp = (r) => ({ tp: r >= 3 ? 0.12 : 0, os: r >= 3 ? 0.05 : 0, community: r >= 3 ? 0.06 : 0 });
const balanced = (r) => Object.assign({
  rdPerf: 0.03, rdCompat: 0.08, rdEase: 0.04, rdRel: 0.10, qa: 0.05,
  ads: r <= 2 ? 0.20 : 0.14, sales: 0.06, refs: r <= 1 ? 0 : 0.12, channels: r >= 4 ? 0.05 : 0,
}, wp(r));
const careful = { viral: 'rush', large_order: 'deposit', competitor: 'refs', failure: 'recall' };
const hireAt = (...rs) => (r) => (rs.includes(r) ? 1 : 0);

const strategies = {
  beachheadHH: mk({
    target: (r) => (r <= 2 ? [C(HH, EA), C(HH, INN)] : [C(HH, EM), C(HH, EA), C(HH, LM)]),
    price: (r) => (r <= 2 ? 28000 : 25000), frac: balanced, respond: careful, hire: hireAt(2, 5), capGrowth: 1.5,
  }),
  beachheadB2B: mk({
    target: (r) => (r <= 2 ? [C(B2B, EA), C(B2B, INN)] : [C(B2B, EM), C(B2B, EA), C(B2B, LM)]),
    price: (r) => (r <= 2 ? 24000 : 21000), markup: 1.15, frac: (r) => Object.assign(balanced(r), { sales: 0.20, ads: 0.05 }), respond: careful, hire: hireAt(2, 5), capGrowth: 1.5,
  }),
  bowlingAlley: mk({
    target: (r) => (r <= 2 ? [C(HH, EA), C(HH, INN)] : r <= 5 ? [C(HH, EM), C(HH, EA)] : [C(B2B, EM), C(HH, EM), C(HH, LM)]),
    price: (r) => (r <= 2 ? 28000 : 24000), frac: balanced, respond: careful, hire: hireAt(2, 5), capGrowth: 1.5,
  }),
  bowlToRetail: mk({
    target: (r) => (r <= 2 ? [C(HH, EA), C(HH, INN)] : r <= 5 ? [C(HH, EM), C(HH, EA)] : [C(RET, EM), C(HH, EM), C(RET, EA)]),
    price: (r) => (r <= 2 ? 28000 : 23000), frac: (r) => Object.assign(balanced(r), r >= 5 ? { tp: 0.18, channels: 0.08 } : {}), respond: careful, hire: hireAt(2, 5), capGrowth: 1.5,
  }),
  sprayThin: mk({
    target: () => [C(HH, EM), C(B2B, EM), C(RET, EM)],
    price: () => 24000, frac: balanced, respond: careful, hire: hireAt(2, 5), capGrowth: 1.5,
  }),
  noWholeProduct: mk({
    target: (r) => (r <= 2 ? [C(HH, EA), C(HH, INN)] : [C(HH, EM), C(HH, EA), C(HH, LM)]),
    price: (r) => (r <= 2 ? 28000 : 25000), frac: (r) => Object.assign(balanced(r), { tp: 0, os: 0, community: 0, rdCompat: 0.02 }), respond: careful, hire: hireAt(2, 5), capGrowth: 1.5,
  }),
  earlyOnly: mk({
    target: () => [C(HH, EA), C(B2B, EA), C(RET, EA)],
    price: () => 29000, frac: balanced, respond: careful, hire: hireAt(2, 5), capGrowth: 1.5,
  }),
  adsBlitz: mk({
    target: () => [C(HH, EM)], price: () => 22000, frac: () => ({ ads: 0.85, rdPerf: 0.15 }), respond: { failure: 'silent', large_order: 'accept' }, capGrowth: 1.5,
  }),
  tasteOnly: mk({
    target: () => [C(HH, INN), C(HH, EA)], price: () => 34000, frac: () => ({ rdPerf: 0.6, rdRel: 0.1, ads: 0.3 }), capGrowth: 1.5,
  }),
  greedyOrder: mk({
    target: (r) => (r <= 2 ? [C(HH, EA), C(HH, INN)] : [C(HH, EM), C(HH, EA), C(HH, LM)]),
    price: (r) => (r <= 2 ? 28000 : 25000), frac: balanced, respond: Object.assign({}, careful, { large_order: 'accept' }), hire: hireAt(2, 5), capGrowth: 1.5,
  }),
  noCapacity: mk({
    target: (r) => (r <= 2 ? [C(HH, EA), C(HH, INN)] : [C(HH, EM), C(HH, EA), C(HH, LM)]),
    price: (r) => (r <= 2 ? 28000 : 25000), frac: balanced, respond: careful, capacity: 'none', hire: hireAt(2, 5),
  }),
  overScale: mk({
    target: (r) => (r <= 2 ? [C(HH, EA), C(HH, INN)] : [C(HH, EM), C(HH, EA), C(HH, LM)]),
    price: () => 17000, markup: 1.0, frac: (r) => Object.assign(balanced(r), { qa: 0, rdRel: 0.01 }), capacity: 'huge', debt: 1, spendShare: 1.0, reserve: 0,
    respond: Object.assign({}, careful, { large_order: 'accept' }), hire: (r) => (r <= 4 ? 2 : 0),
  }),
  idle: mk({ target: () => [C(HH, EA)], price: () => 28000, frac: () => ({ ads: 0.05 }), spendShare: 0.2, noRaise: true }),
};

function run(name, settings, verbose) {
  const g = E.createGame(settings);
  const strat = strategies[name];
  while (!g.over) E.simulateRound(g, strat(g, g.round));
  if (verbose) {
    console.log(`\n== ${name} (${settings.preset || 'standard'}, seed ${settings.seed})`);
    for (const h of g.history) {
      console.log(`Q${h.round} ${h.stage.padEnd(14)} reach ${(h.adoption * 100).toFixed(2).padStart(6)}% cust ${Math.round(h.active).toString().padStart(6)} dem ${Math.round(h.demand).toString().padStart(7)} sold ${Math.round(h.sold).toString().padStart(7)} cap ${String(h.capacity).padStart(7)} p ${Math.round(h.newFromP).toString().padStart(5)} q ${Math.round(h.newFromQ).toString().padStart(5)} price ${Math.round(h.price || 0)} uc ${Math.round(h.unitCost)} rev ${Math.round(h.revenue)} cash ${Math.round(h.cashEnd)} op ${Math.round(h.opProfit || 0)} H ${h.health} staff ${h.staffNext} hrs ${h.hours ? h.hours.needed + '/' + h.hours.available : '-'} wp ${h.wpV.map((x) => x.toFixed(0)).join('/')} EM ${h.emPen.map((x) => (x * 100).toFixed(1)).join('/')} ev ${h.events.map((e) => e.type + ':' + e.response).join(',')} ${h.failed ? 'FAIL' : ''}${h.crunchNext ? ' CRUNCH' : ''}`);
    }
  }
  const last = g.history[g.history.length - 1];
  return { score: E.score(g), adoption: last.adoption, health: last.health, chasm: g.chasmRound, cash: last.cashEnd, admin: g.admin, stage: last.stage };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args[0] === 'one') run(args[1], { preset: args[2] || 'standard', seed: +(args[3] || 4242) }, true);
  else {
    for (const preset of ['easy', 'standard', 'hard']) {
      console.log(`\n### ${preset}`);
      const rows = Object.keys(strategies).map((name) => {
        const res = [1, 2, 3, 4, 5, 6, 7, 8].map((s) => run(name, { preset, seed: s }));
        const sc = res.map((r) => r.score * 100);
        return { name, mean: sc.reduce((a, b) => a + b, 0) / sc.length, chasm: res.map((r) => r.chasm || '–').join('/'), admin: res.filter((r) => r.admin).length,
          h: res.reduce((a, r) => a + r.health, 0) / res.length };
      }).sort((a, b) => b.mean - a.mean);
      rows.forEach((r) => console.log(`${r.name.padEnd(15)} score ${r.mean.toFixed(2).padStart(6)}%  H ${r.h.toFixed(2)}  chasm ${r.chasm.padEnd(16)} admin ${r.admin}/8`));
    }
  }
}
module.exports = { strategies, run, mk };
