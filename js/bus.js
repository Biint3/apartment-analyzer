// Link between the model view (app.js) and the analysis cases view (cases.js).
// app.js fills in inputs/apply and fires 'model' on bus whenever the inputs change.
export const bus = new EventTarget();
export const modelLink = {
  inputs: () => ({}),
  apply: (values, label) => {},
  set: (values) => {},
  outlook: () => ({ changed: [] }),
  outlookAction: (what) => {},
  current: () => null,
  area: () => null,
  caseValues: (id, model) => null, // filled in by cases.js: a flat's figures for the model with these assumptions
  caseNav: (id, dir) => {}, // filled in by cases.js: open the previous or next flat in the model
  caseBids: (id) => [], // filled in by cases.js: a flat's bid and its sheet's advice, [{ price, tag }]
  setCaseBid: (id, v) => {},
  bidMode: () => 'paid', // filled in by cases.js: how the bid tables value the flat: paid, comps or asking
  setBidMode: (v) => {},
  caseCompValue: (id) => 0, // filled in by cases.js: a flat's value from comparable sales // filled in by cases.js: store a new bid on the flat
  rederive: () => {}, // filled in by app.js: work out the loaded flat's figures again
};
