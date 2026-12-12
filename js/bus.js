// Link between the model view (app.js) and the analysis cases view (cases.js).
// app.js fills in inputs/apply and fires 'model' on bus whenever the inputs change.
export const bus = new EventTarget();
export const modelLink = {
  inputs: () => ({}),
  apply: (values, label) => {},
  set: (values) => {},
};
