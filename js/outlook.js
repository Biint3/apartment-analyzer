// Long-run assumptions: guesses about the years ahead (price and rent growth, investment return,
// rates at refinancing, cost growth) and the rent of a similar flat. They rarely change, apply to
// every flat in the cases view, and are saved as "your outlook": presets, workbook imports and
// loading a flat leave them alone, and the reset dots compare them with the saved values.
export const OUTLOOK = ['rent', 'rentGrowth', 'propertyGrowth', 'portfolioReturn', 'rateShock', 'growthEjerudgift', 'growthHeating', 'growthWater', 'growthRepairs'];

// The outlook's main uncertainty, shown as a range next to every result:
// prices growing 2 points a year slower or faster, and the variable rate 1 point higher or lower after its first reset.
export const SCENARIOS = {
  weaker: { propertyGrowth: -0.02, rateShock: 0.01 },
  stronger: { propertyGrowth: 0.02, rateShock: -0.01 },
};
export const SCENARIO_NOTE = 'Weaker: prices grow 2 points a year slower than you assume and the variable rate is 1 point higher after its first reset. Stronger: 2 points faster and 1 point lower.';

export function scenarioInputs(p, name) {
  const d = SCENARIOS[name] || {};
  return { ...p, ...Object.fromEntries(Object.entries(d).map(([k, v]) => [k, (p[k] || 0) + v])) };
}

export const pickOutlook = (p) => Object.fromEntries(OUTLOOK.map((k) => [k, p[k]]));

// Keys whose value differs from the saved outlook
export const outlookChanges = (p, saved) => (saved ? OUTLOOK.filter((k) => Math.abs((p[k] ?? 0) - (saved[k] ?? 0)) > 1e-9) : []);
