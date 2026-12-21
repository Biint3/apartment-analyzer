// Putting two devices' changes together (merge.js). All data is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { merge3, assignInto, sameData } from '../js/merge.js';

const flat = (id, o = {}) => ({ id, notes: '', status: 'new', f: { address: `Testvej ${id}`, price: 3000000 }, ...o });
const store = (...cases) => ({ cases, places: [], sort: ['n', 1] });
const copy = (x) => JSON.parse(JSON.stringify(x));

test('edits to different flats, and to different fields of one flat, are all kept', () => {
  const base = store(flat('a'), flat('b'));
  const mine = copy(base), theirs = copy(base);
  mine.cases[1].notes = 'laptop'; mine.cases[0].f.price = 2900000;
  theirs.cases[0].notes = 'phone'; theirs.cases[0].f.area = 70;
  const m = merge3(base, mine, theirs);
  assert.equal(m.cases[0].notes, 'phone');
  assert.deepEqual(m.cases[0].f, { address: 'Testvej a', price: 2900000, area: 70 });
  assert.equal(m.cases[1].notes, 'laptop');
});

test('the same field changed twice: ours, or theirs when asked; notes keep both', () => {
  const base = store(flat('a')), mine = copy(base), theirs = copy(base);
  mine.cases[0].status = 'bid'; theirs.cases[0].status = 'rejected';
  mine.cases[0].notes = 'quiet street'; theirs.cases[0].notes = 'new roof';
  assert.equal(merge3(base, mine, theirs).cases[0].status, 'bid');
  assert.equal(merge3(base, mine, theirs, { theirsWin: true }).cases[0].status, 'rejected');
  assert.equal(merge3(base, mine, theirs).cases[0].notes, 'quiet street\n\nnew roof');
});

test('flats added on both sides stay, a deleted flat goes', () => {
  const base = store(flat('a'), flat('b'));
  const mine = store(flat('a'), flat('b'), flat('c')), theirs = store(flat('b'), flat('d'));
  assert.deepEqual(merge3(base, mine, theirs).cases.map((c) => c.id).sort(), ['b', 'c', 'd']);
});

test('a flat deleted on one side and edited on the other stays, unless only a look-up changed it', () => {
  const base = store(flat('a'), flat('b')), mine = store(flat('b'));
  const edited = copy(base); edited.cases[0].notes = 'keep me';
  assert.deepEqual(merge3(base, mine, edited).cases.map((c) => c.id).sort(), ['a', 'b']);
  const looked = copy(base); looked.cases[0].listing = { checked: '2026-12-02', found: true };
  assert.deepEqual(merge3(base, mine, looked).cases.map((c) => c.id), ['b']);
});

test('without a base nothing counts as deleted', () => {
  assert.deepEqual(merge3(undefined, store(flat('a')), store(flat('b'))).cases.map((c) => c.id).sort(), ['a', 'b']);
});

test('the order of the side that moved flats is kept', () => {
  const base = store(flat('a'), flat('b'), flat('c'));
  const moved = store(flat('c'), flat('a'), flat('b')), added = store(flat('a'), flat('b'), flat('c'), flat('d'));
  assert.deepEqual(merge3(base, moved, added).cases.map((c) => c.id), ['c', 'a', 'b', 'd']);
  assert.deepEqual(merge3(base, added, moved).cases.map((c) => c.id), ['c', 'a', 'b', 'd']);
});

test('ticks on a checklist from both sides; a position is never mixed; the newest look-up counts', () => {
  const base = store(flat('a', { review: { checklist: [{ text: 'x', done: false }, { text: 'y', done: false }] }, loc: { lat: 1, lng: 1 }, listing: { checked: '1' } }));
  const mine = copy(base), theirs = copy(base);
  mine.cases[0].review.checklist[0].done = true; theirs.cases[0].review.checklist[1].done = true;
  mine.cases[0].loc = { lat: 2, lng: 1 }; theirs.cases[0].loc = { lat: 1, lng: 2 };
  mine.cases[0].listing = { checked: '2' }; theirs.cases[0].listing = { checked: '3' };
  const c = merge3(base, mine, theirs).cases[0];
  assert.deepEqual(c.review.checklist.map((x) => x.done), [true, true]);
  assert.deepEqual(c.loc, { lat: 2, lng: 1 });
  assert.equal(c.listing.checked, '3');
});

test('both sides reach the same data', () => {
  const base = store(flat('a'), flat('b')), mine = copy(base), theirs = copy(base);
  mine.cases[0].notes = 'm'; theirs.cases[1].f.price = 1;
  assert.ok(sameData(merge3(base, mine, theirs), merge3(base, theirs, mine)));
});

test('taking a merge in keeps the same flat objects', () => {
  const s = store(flat('a'), flat('b')), a = s.cases[0], list = s.cases;
  assignInto(s, store(flat('b'), flat('a', { notes: 'in' }), flat('c')));
  assert.equal(s.cases, list);
  assert.equal(s.cases[1], a);
  assert.equal(a.notes, 'in');
  assert.deepEqual(s.cases.map((c) => c.id), ['b', 'a', 'c']);
});
