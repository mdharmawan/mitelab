/* Research export schema and data dictionary (PRD Addendum B §B9, RES-6). The export and the dictionary are both
 * built from this one definition, so they cannot drift apart. Column keys are stable English identifiers. */
'use strict';
const E = require('../shared/engine.js');
const U = require('../shared/engine-umkm.js');

// Both editions have 3 verticals × 5 adopter categories. Columns use v1..v3 so one export holds both editions;
// sessions.edition says which verticals they are.
const VNAMES = [0, 1, 2].map((v) => `${E.VERTICALS[v].id} (main) or ${U.VERTICALS[v].id} (umkm)`);
const CELL_COLS = [];
[0, 1, 2].forEach((v) => E.CATEGORIES.forEach((C) => CELL_COLS.push([`adopters_v${v + 1}_${C.id}`, 'number',
  `Active adopters at round end in vertical ${v + 1} = ${VNAMES[v]}, ${C.id} category (sites or customers)`])));

const RUN_KEYS = [
  ['session_id', 'text', 'Session identifier (random; not the join code)'],
  ['run_id', 'integer', 'Run number within the session (a rewind starts a new run)'],
  ['run_practice', 'boolean', 'true if the instructor marked this run as practice'],
  ['run_scored', 'boolean', 'true for the run the instructor scored (the latest run not marked practice)'],
  ['team_id', 'text', 'Team identifier within the session'],
  ['round', 'integer', 'Simulated round: a year in the main edition, a quarter in the UMKM Edition (1 = first)'],
];

const TABLES = [
  {
    name: 'sessions', grain: 'one row per research session',
    description: 'Session settings and the engine the session was created with. Settings are session parameters, not engine changes.',
    columns: [
      ['session_id', 'text', 'Session identifier'],
      ['created_at', 'timestamp', 'When the instructor created the session (UTC, ISO 8601)'],
      ['edition', 'text', 'Game edition: main (MITE Mesh, years, US$) | umkm (MITE Rasa, quarters, Rupiah; PRD Addendum A)'],
      ['money_unit', 'text', 'Unit of every *_k money column: USD_thousand (main) | IDR_thousand (umkm)'],
      ['group', 'text', 'Participant group set by the instructor: student | practitioner | umkm | other'],
      ['cohort', 'text', 'Cohort label set by the instructor, e.g. "MBA SBM ITB 2027-1"'],
      ['instructor_code', 'text', 'Pseudonymous instructor code (salted hash of the instructor account), for instructor effects'],
      ['mode', 'text', 'multi = teams share one market; single = each team runs its own market'],
      ['team_mode', 'text', 'individual = every team has one player; team = at least one team has two or more'],
      ['teams', 'integer', 'Number of teams that played'],
      ['players', 'integer', 'Number of players who joined (consenting or not)'],
      ['consented', 'integer', 'Number of players who agreed to take part'],
      ['rounds', 'integer', 'Rounds in the session (years in main, quarters in umkm)'],
      ['preset', 'text', 'Difficulty preset: easy | standard | hard'],
      ['seed', 'integer', 'Random seed (failures and the random funding shock)'],
      ['randomness', 'boolean', 'false = failures are deterministic for a repeatable session'],
      ['failures', 'boolean', 'Product failures on or off'],
      ['hints', 'boolean', 'Theory hints shown on decision screens'],
      ['unlocks', 'boolean', 'Levers unlock gradually in rounds 1 to 3'],
      ['timer_min', 'integer', 'Decision timer per round in minutes (0 = none)'],
      ['competitor', 'text', 'Competitor entry: off, or round:vertical'],
      ['regulation', 'text', 'Regulation or standard event: off, or the round'],
      ['funding', 'text', 'Funding climate shift: off | random | boom:round | winter:round'],
      ['start_cash_k', 'number', 'Starting cash in $K'],
      ['market_k', 'text', 'Market potential per vertical in thousands of sites or customers (v1|v2|v3)'],
      ['p0', 'number', 'Baseline Bass p per round'],
      ['q0', 'number', 'Baseline Bass q per round'],
      ['lang_default', 'text', 'Session default language: en | id'],
      ['expect_rounds', 'text', 'Rounds at which the expectation questions were asked'],
      ['engine_version', 'text', 'Engine version the session was created with'],
      ['engine_hash', 'text', 'SHA-256 of the edition’s engine file (shared/engine.js or shared/engine-umkm.js) when the session was created'],
      ['engine_hash_current', 'text', 'SHA-256 of the engine that produced this export'],
      ['engine_matches_current', 'boolean', 'true if outcomes in this export were rebuilt with the same engine the players used'],
      ['survey_version', 'text', 'Survey content version in force when the export was made (answers carry their own version)'],
      ['survey_status', 'text', 'draft | final. Draft content must not be used for hypothesis tests'],
      ['status', 'text', 'Session status: lobby | running | finished'],
    ],
  },
  {
    name: 'participants', grain: 'one row per consenting player per session',
    description: 'Only players who agreed to take part. Names and emails are never exported (RES-2, RES-7).',
    columns: [
      ['research_id', 'text', 'Pseudonymous participant id, random, one per player per session'],
      ['session_id', 'text', 'Session identifier'],
      ['team_id', 'text', 'Team the player was in at export time (blank if none)'],
      ['is_captain', 'boolean', 'true if the player was team captain at export time'],
      ['consent_version', 'text', 'Version of the consent text the player agreed to'],
      ['consented_at', 'timestamp', 'When the player agreed (UTC)'],
      ['lang', 'text', 'Language the player used when agreeing'],
      ['pre_done', 'boolean', 'Pre-game survey submitted'],
      ['post_done', 'boolean', 'Post-game survey submitted'],
    ],
  },
  {
    name: 'teams', grain: 'one row per team per session',
    description: 'Team composition. Team-level tables (round_decisions, round_outcomes, event_responses, reflections) include a team only when all_consented is true.',
    columns: [
      ['session_id', 'text', 'Session identifier'],
      ['team_id', 'text', 'Team identifier'],
      ['team_n', 'integer', 'Team number shown in the game'],
      ['members_total', 'integer', 'Players in the team (consenting or not)'],
      ['members_consented', 'integer', 'Players in the team who agreed to take part'],
      ['all_consented', 'boolean', 'true if every member agreed; only then are the team’s decisions and outcomes exported'],
      ['member_research_ids', 'text', 'research_id of consenting members, separated by |'],
      ['captain_research_id', 'text', 'research_id of the captain if the captain agreed, else blank'],
    ],
  },
  {
    name: 'survey_responses', grain: 'one row per answered item',
    description: 'Pre-game, in-game (expectation) and post-game answers. Skipped items have no row.',
    columns: [
      ['research_id', 'text', 'Participant'],
      ['session_id', 'text', 'Session identifier'],
      ['instrument', 'text', 'Instrument id: profile | pie | ese | ieo | eff | quiz | expect | reaction'],
      ['item_id', 'text', 'Item id, stable across languages and versions'],
      ['phase', 'text', 'pre | round | post'],
      ['round', 'integer', 'Year the expectation question was asked (blank for pre and post)'],
      ['value', 'text', 'Answer. Likert items: 1 to 7. Choice items: option index (0 = first). Number items: the number'],
      ['reverse', 'boolean', 'true if the item is reverse-scored'],
      ['correct', 'boolean', 'Quiz items only: true if the answer is correct'],
      ['lang', 'text', 'Language the item was shown in'],
      ['survey_version', 'text', 'Survey content version the item came from'],
      ['survey_status', 'text', 'draft | final at the time of answering'],
      ['answered_at', 'timestamp', 'When the answer was submitted (UTC)'],
    ],
  },
  {
    name: 'round_decisions', grain: 'one row per team per round per run',
    description: 'Submitted decisions after locked levers were zeroed, exactly as the engine used them. Money in thousands of sessions.money_unit unless stated. UMKM Edition meanings: rd_perf taste, rd_compat packaging, rd_rel consistency, trial free samples, tp halal/BPOM certification, os delivery and QRIS, channels resellers and consignment.',
    columns: RUN_KEYS.concat([
      ['primary_cell', 'text', 'Primary target cell, vertical_category (e.g. bld_ea in main, hh_ea in umkm)'],
      ['secondary_cells', 'text', 'Secondary target cells, separated by |'],
      ['price', 'number', 'Price as submitted: $ per node (main) or Rp per pouch (umkm)'],
      ['rd_perf', 'number', 'R&D: performance'], ['rd_compat', 'number', 'R&D: compatibility'], ['rd_ease', 'number', 'R&D: ease of use'], ['rd_rel', 'number', 'R&D: reliability'],
      ['trial', 'boolean', 'Free trial program on'],
      ['ads', 'number', 'Mass advertising'], ['sales', 'number', 'Direct sales'], ['refs', 'number', 'Reference customers and case studies'], ['channels', 'number', 'Channel partners'],
      ['qa', 'number', 'Quality assurance'], ['capacity_add', 'number', 'Capacity added (units per round, arrives next round)'],
      ['hire', 'integer', 'UMKM Edition: staff hired this quarter (blank in main)'],
      ['equity', 'number', 'Equity requested'], ['debt', 'number', 'Debt requested'],
      ['community', 'number', 'User community'], ['univ', 'number', 'University partnerships'], ['tp', 'number', 'Technology partners'], ['os', 'number', 'Open-source SDK'],
      ['event_responses', 'text', 'Event responses chosen, as type:response separated by |'],
      ['opened_at', 'timestamp', 'When the round opened for decisions (UTC)'],
      ['submitted_at', 'timestamp', 'When the captain submitted (blank if the instructor ran the round without a submission)'],
      ['time_to_submit_s', 'number', 'Seconds from opening to submission'],
      ['draft_edits', 'integer', 'Number of draft changes the team made before the round ran'],
      ['submitted_by', 'text', 'research_id of the player who submitted'],
    ]),
  },
  {
    name: 'round_outcomes', grain: 'one row per team per round per run',
    description: 'Engine results, rebuilt by replaying the decisions with the engine recorded in sessions.engine_hash_current.',
    columns: RUN_KEYS.concat([
      ['stage', 'text', 'S-curve stage: introduction | chasm | early_growth | tornado | maturity | administration'],
      ['active', 'number', 'Active adopters at round end (sites or customers)'],
      ['adoption', 'number', 'Active adopters ÷ total market potential (0 to 1). In the UMKM Edition weighted by quarterly volume, so business buyers count as their purchases'],
      ['score', 'number', 'Game score: adoption (main), adoption × health (umkm)'],
      ['health', 'number', 'UMKM Edition: business health factor 1 | 0.75 | 0.5 (blank in main)'],
    ]).concat(CELL_COLS).concat([
      ['new_from_p', 'number', 'New adopters from external influence (Bass p)'],
      ['new_from_q', 'number', 'New adopters from imitation (Bass q)'],
      ['from_backlog', 'number', 'Waiting buyers served this year'],
      ['demand', 'number', 'Demand this year including the waiting list'],
      ['sold', 'number', 'Units sold'],
      ['capacity', 'number', 'Capacity in force this year'],
      ['utilisation', 'number', 'Sold ÷ capacity'],
      ['lost_demand', 'number', 'Buyers lost to shortages'],
      ['churned', 'number', 'Adopters lost to churn this year'],
      ['competitor_taken', 'number', 'Buyers taken by the scripted competitor'],
      ['price', 'number', 'Price in force ($ per site, or Rp per pouch; floored at unit cost)'],
      ['unit_cost', 'number', 'Unit cost ($ or Rp) on the learning curve'],
      ['revenue_k', 'number', 'Revenue (thousands, see sessions.money_unit)'],
      ['cash_end_k', 'number', 'Cash at round end (thousands, see sessions.money_unit)'],
      ['equity_raised_k', 'number', 'Equity raised (thousands)'],
      ['debt_raised_k', 'number', 'Debt raised (thousands)'],
      ['ownership', 'number', 'Founders’ ownership after dilution (0 to 1)'],
      ['wp_v1', 'number', `Whole-product index, vertical 1 = ${VNAMES[0]} (0 to 100)`],
      ['wp_v2', 'number', `Whole-product index, vertical 2 = ${VNAMES[1]} (0 to 100)`],
      ['wp_v3', 'number', `Whole-product index, vertical 3 = ${VNAMES[2]} (0 to 100)`],
      ['failure_risk', 'number', 'Product failure probability this year'],
      ['failed', 'boolean', 'A product failure occurred this year'],
      ['chasm_round', 'integer', 'Round the team first crossed the chasm (blank if not yet)'],
      ['staff', 'integer', 'UMKM Edition: staff employed after this quarter’s hiring (blank in main)'],
      ['receivables_k', 'number', 'UMKM Edition: money owed by business buyers, collected next quarter (thousands)'],
      ['owner_hours_needed', 'number', 'UMKM Edition: hours the plan needed from the owner and staff this quarter'],
      ['owner_hours_available', 'number', 'UMKM Edition: hours available (owner plus staff)'],
      ['cash_crunch', 'boolean', 'UMKM Edition: cash ran out, so no production next quarter'],
      ['admin', 'boolean', 'Team in administration this year'],
      ['budget_trimmed', 'boolean', 'Spending was scaled down because the plan exceeded the budget'],
    ]),
  },
  {
    name: 'event_responses', grain: 'one row per event per team per round per run',
    description: 'Events that fired and the response the team chose.',
    columns: RUN_KEYS.concat([
      ['event_type', 'text', 'competitor | regulation_pass | regulation_fail | boom | winter | failure; UMKM Edition also viral | large_order'],
      ['response', 'text', 'Response chosen (the default applies when none was chosen)'],
      ['cost_k', 'number', 'Cost of the response ($K)'],
    ]),
  },
  {
    name: 'ui_events', grain: 'one row per logged interaction',
    description: 'Interaction log for consenting players (RES-4). Client events carry the player’s clock corrected to server time.',
    columns: [
      ['research_id', 'text', 'Participant'],
      ['session_id', 'text', 'Session identifier'],
      ['run_id', 'integer', 'Active run when the event happened'],
      ['round', 'integer', 'Year the player was in (blank before the game starts)'],
      ['event', 'text', 'screen | lang | brief_step | chart_table | visibility | draft_edit | submit | unsubmit | round_next | survey_open | survey_skip'],
      ['payload', 'json', 'Event details, e.g. {"name":"decide:mkt"} for screen, {"path":"ads","value":800} for draft_edit'],
      ['at_client', 'timestamp', 'When it happened on the player’s device, corrected to server time (UTC)'],
      ['at_server', 'timestamp', 'When the server recorded it (UTC)'],
      ['source', 'text', 'client | server'],
    ],
  },
  {
    name: 'reflections', grain: 'one row per reflection prompt per team',
    description: 'The team’s end-of-game reflections, exported only for teams where every member agreed.',
    columns: [
      ['session_id', 'text', 'Session identifier'],
      ['team_id', 'text', 'Team identifier'],
      ['prompt', 'integer', 'Prompt number (1 to 3)'],
      ['text', 'text', 'Reflection text as typed (never machine-translated)'],
    ],
  },
];

const UI_EVENTS = ['screen', 'lang', 'brief_step', 'chart_table', 'visibility', 'survey_open', 'survey_skip'];
const SERVER_EVENTS = ['draft_edit', 'submit', 'unsubmit', 'round_next'];

function dictionaryRows() {
  const rows = [['table', 'column', 'type', 'description', 'table_grain', 'table_description']];
  for (const t of TABLES) for (const [c, ty, d] of t.columns) rows.push([t.name, c, ty, d, t.grain, t.description]);
  return rows;
}

module.exports = { TABLES, UI_EVENTS, SERVER_EVENTS, dictionaryRows, tableCols: (name) => TABLES.find((t) => t.name === name).columns.map((c) => c[0]) };
