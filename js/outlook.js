// Long-run assumptions: guesses about the years ahead (price and rent growth, investment return,
// rates at refinancing, cost growth) and the rent of a similar flat. They rarely change, apply to
// every flat in the cases view, and are saved as "your outlook": presets, workbook imports and
// loading a flat leave them alone, and the reset dots compare them with the saved values.
export const OUTLOOK = ['rent', 'rentGrowth', 'propertyGrowth', 'portfolioReturn', 'rateShock', 'growthEjerudgift', 'growthHeating', 'growthWater', 'growthRepairs'];

// Pessimistic and optimistic outlooks: every guess about the years ahead moved at once, against buying
// or for it. Each is an offset from your own outlook, so it follows when you change your outlook.
// [key, name, effect]: effect +1 when a higher value helps buying (prices, rents), -1 when it helps
// renting (the return the renter earns, rates, cost growth).
export const SCENARIO_FIELDS = [
  ['propertyGrowth', 'Price growth', 1],
  ['rentGrowth', 'Rent growth', 1],
  ['portfolioReturn', 'Investment return', -1],
  ['rateShock', 'Variable rate after its first reset', -1],
  ['growthEjerudgift', 'Ejerudgift growth', -1],
  ['growthHeating', 'Heating growth', -1],
  ['growthWater', 'Water growth', -1],
  ['growthRepairs', 'Repairs growth', -1],
];
export const SCENARIO_NAMES = { pessimistic: 'Pessimistic', optimistic: 'Optimistic' };
// The defaults, in points a year. Prices: 2 points, the gap between a flat decade in real terms and one
// like 2012-2021. Rents follow the net price index, so they move less. The investment return: one point.
// Rates: one point at the first reset. Costs grow faster than you assume more easily than slower.
export const SCENARIO_DEFAULTS = Object.freeze({
  pessimistic: Object.freeze({ propertyGrowth: -0.02, rentGrowth: -0.005, portfolioReturn: 0.01, rateShock: 0.01, growthEjerudgift: 0.01, growthHeating: 0.01, growthWater: 0.01, growthRepairs: 0.01 }),
  optimistic: Object.freeze({ propertyGrowth: 0.02, rentGrowth: 0.005, portfolioReturn: -0.01, rateShock: -0.01, growthEjerudgift: -0.005, growthHeating: -0.005, growthWater: -0.005, growthRepairs: -0.005 }),
});
const LIMIT = 0.1; // an offset of more than 10 points a year is a typing slip

// The offsets in use (the model view sets yours with setScenarios; the cases view reads them)
let offsets = { pessimistic: { ...SCENARIO_DEFAULTS.pessimistic }, optimistic: { ...SCENARIO_DEFAULTS.optimistic } };

// Valid offsets from anything saved: unknown keys dropped, bad values back to the default
export function cleanScenarios(raw) {
  const out = {};
  for (const name of Object.keys(SCENARIO_NAMES)) {
    const src = raw && typeof raw === 'object' && raw[name] && typeof raw[name] === 'object' ? raw[name] : {};
    out[name] = Object.fromEntries(SCENARIO_FIELDS.map(([k]) => {
      const v = src[k];
      return [k, typeof v === 'number' && isFinite(v) && Math.abs(v) <= LIMIT ? v : SCENARIO_DEFAULTS[name][k]];
    }));
  }
  return out;
}
export const setScenarios = (o) => { offsets = cleanScenarios(o); return offsets; };
export const getScenarios = () => offsets;
export const scenariosAreDefault = (o = offsets) => SCENARIO_FIELDS.every(([k]) => Object.keys(SCENARIO_NAMES).every((n) => Math.abs(o[n][k] - SCENARIO_DEFAULTS[n][k]) < 1e-12));

// Inputs under a scenario: each prediction moved by its offset ('weaker'/'stronger' are the old names)
export function scenarioInputs(p, name, o = offsets) {
  const d = o[name === 'weaker' ? 'pessimistic' : name === 'stronger' ? 'optimistic' : name] || {};
  return { ...p, ...Object.fromEntries(Object.entries(d).map(([k, v]) => [k, (p[k] || 0) + v])) };
}

const pts = (v) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${(Math.abs(v) * 100).toFixed(2).replace(/\.?0+$/, '')}`;
// One line on what each scenario moves, for tooltips
export function scenarioNote(o = offsets) {
  const line = (name) => `${SCENARIO_NAMES[name]}: ${SCENARIO_FIELDS.filter(([k]) => o[name][k]).map(([k, n]) => `${n.toLowerCase()} ${pts(o[name][k])} pp`).join(', ')}`;
  return `Every guess about the years ahead moved from your outlook at once, against buying or for it. ${line('pessimistic')}. ${line('optimistic')}.`;
}

export const pickOutlook = (p) => Object.fromEntries(OUTLOOK.map((k) => [k, p[k]]));

// Keys whose value differs from the saved outlook
export const outlookChanges = (p, saved) => (saved ? OUTLOOK.filter((k) => Math.abs((p[k] ?? 0) - (saved[k] ?? 0)) > 1e-9) : []);
