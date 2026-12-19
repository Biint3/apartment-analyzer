import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addrKey, matchDesign, variantsOf, variantName, caseForAddress } from '../js/floorplan.js';

// made-up addresses
const design = (id, name, updated = 1) => ({ id, name, updated, floors: 1, area: 60, rooms: [] });
const flat = (address, extra = {}) => ({ f: { address, postcode: 2400, city: 'København NV' }, ...extra });

test('addrKey ignores accents, punctuation, the postcode and how the floor is written', () => {
  assert.deepEqual(addrKey('Testvej Allé 12, st. th., 2400 København NV'), { street: 'testvejalle12', unit: 'stth' });
  assert.deepEqual(addrKey('Testvej Alle 12, stuen th'), { street: 'testvejalle12', unit: 'stth' });
  assert.deepEqual(addrKey('Testvej Allé 12 st. th'), { street: 'testvejalle12', unit: 'stth' });
  assert.deepEqual(addrKey('Prøvegade 3B, 2. tv.'), { street: 'provegade3b', unit: '2tv' });
  assert.equal(addrKey(''), null);
});

test('matchDesign finds the design named after the address, the newest when there are two', () => {
  const ds = [design('a', 'Prøvegade 3B, 2. th, 2400 København NV'), design('b', 'Prøvegade 3B, 2. tv, 2400 København NV', 1), design('c', 'Prøvegade 3B, 2 tv', 5)];
  assert.deepEqual(matchDesign(flat('Prøvegade 3B, 2. tv.'), ds), { design: ds[2], how: 'address' });
  assert.equal(matchDesign(flat('Prøvegade 3B, 3. tv.'), ds).design, null); // another floor of the building
});

test('a design without a floor matches by street and number only when it is the only one', () => {
  const one = [design('a', 'Prøvegade 3B')];
  assert.equal(matchDesign(flat('Prøvegade 3B, 2. tv.'), one).how, 'street');
  assert.equal(matchDesign(flat('Prøvegade 3B, 2. tv.'), [...one, design('b', 'Prøvegade 3B, kld')]).how, 'street');
  assert.equal(matchDesign(flat('Prøvegade 3B, 2. tv.'), [...one, design('c', 'Prøvegade 3B ')]).design, null);
});

test('a design linked by hand wins, and "none" shows none', () => {
  const ds = [design('a', 'Prøvegade 3B, 2. tv'), design('b', 'Somewhere else 1')];
  assert.equal(matchDesign(flat('Prøvegade 3B, 2. tv.', { floorPlan: { id: 'b' } }), ds).design.id, 'b');
  assert.equal(matchDesign(flat('Prøvegade 3B, 2. tv.', { floorPlan: { id: 'none' } }), ds).design, null);
  // a linked design that is gone falls back to the address
  assert.equal(matchDesign(flat('Prøvegade 3B, 2. tv.', { floorPlan: { id: 'gone' } }), ds).design.id, 'a');
});

test("variantsOf lists the flat's own designs, not the neighbours'", () => {
  const ds = [design('proj_b', 'Prøvegade 3B, 2. tv, 2400 København NV'), { ...design('proj_a', 'Prøvegade 3B, 2 tv'), variant: 'Open kitchen' }, design('proj_c', 'Prøvegade 3B, 2. th')];
  const vs = variantsOf(flat('Prøvegade 3B, 2. tv.'), ds);
  assert.deepEqual(vs.map((d) => d.id), ['proj_a', 'proj_b']);
  assert.deepEqual(vs.map(variantName), ['Open kitchen', 'Variant 2']);
});

test('caseForAddress finds the one case of a flat; loosely only when it is unambiguous', () => {
  const a = flat('Prøvegade 3B, 2. tv.'), b = flat('Prøvegade 3B, 2. th.'), h = flat('Testvej 9');
  const cases = [a, b, h];
  assert.equal(caseForAddress(cases, 'Prøvegade 3B, 2 tv, 2400 København NV'), a);
  assert.equal(caseForAddress(cases, 'Provegade 3b 2. th'), b);
  assert.equal(caseForAddress(cases, 'Prøvegade 3B, 3. tv'), null);
  assert.equal(caseForAddress(cases, 'Prøvegade 3B', { loose: true }), null); // two flats in that building
  assert.equal(caseForAddress(cases, 'Testvej 9, st.', { loose: true }), h);
  assert.equal(caseForAddress(cases, 'Testvej 9, st.'), null);
});
