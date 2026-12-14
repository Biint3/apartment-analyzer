import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBrochure } from '../js/brochure.js';
import { caseFromBrochure } from '../js/cases-core.js';
import { cleanReview, parseReviewText, findCaseFor, fieldChanges, reviewFromHash, reviewLink, reviewPrompt, claudeUrl, CLAUDE_NEW, TOPICS } from '../js/review.js';
import { PAGES } from './fixtures/brochure.mjs';

const c = caseFromBrochure(parseBrochure(PAGES), 'test.pdf');
const sheet = {
  v: 1, match: { address: 'Prøvevej 12, 3. th.', caseNo: 'TEST-0001' }, by: 'Claude', date: '2026-12-13',
  sources: ['Salgsopstilling 1.12.2026'], verdict: 'caution', summary: 'A test flat.\n\nSecond paragraph.',
  topics: [{ id: 'pets', status: 'ok', text: 'Cats allowed.' }, { id: 'letting', status: 'warn', text: 'Board approval.' }, { id: 'nope', status: 'ok', text: 'x' }],
  checklist: [{ text: 'Ask for the minutes', status: 'ask', note: 'Last 3 years' }, { text: '', status: 'ok' }],
  questions: ['When does the roof work start?'],
  fields: { energy: 'D', plannedLoan: 120000, price: -5, rooms: 'three', hack: 1, address: 'Prøvevej 12, 3. th.' },
};

test('a sheet keeps only what the app knows', () => {
  const r = cleanReview(sheet);
  assert.deepEqual(r.topics.map((t) => t.id), ['pets', 'letting']);
  assert.equal(r.checklist.length, 1);
  assert.equal(r.checklist[0].done, false);
  assert.deepEqual(r.fields, { energy: 'D', plannedLoan: 120000, address: 'Prøvevej 12, 3. th.' });
  assert.equal(cleanReview({ ...sheet, v: 2 }), null);
  assert.equal(cleanReview({ v: 1 }), null);
  assert.equal(cleanReview({ ...sheet, fields: { energy: 'Z' } }).fields.energy, undefined);
  assert.equal(cleanReview({ ...sheet, verdict: 'great' }).verdict, '');
});

test('reads a pasted chat answer', () => {
  const answer = `Here is my review.\n\n\`\`\`json\n${JSON.stringify(sheet, null, 2)}\n\`\`\`\nGood luck!`;
  const { review } = parseReviewText(answer);
  assert.equal(review.verdict, 'caution');
  assert.equal(parseReviewText(JSON.stringify(sheet)).review.summary, sheet.summary);
  assert.match(parseReviewText('no json here').error, /No sheet/);
  assert.match(parseReviewText('```json\n{"v":1, "summary": "cut sh').error, /not valid JSON/);
  assert.match(parseReviewText('{"v":7}').error, /format 7/);
});

test('finds its flat and lists the field changes', () => {
  const r = cleanReview(sheet);
  const other = { ...c, id: 'o', f: { ...c.f, address: 'Testgade 3' }, d: {} };
  assert.equal(findCaseFor([other, c], r), c); // by case number
  assert.equal(findCaseFor([other, c], { ...r, match: { address: 'prøvevej 12 3 th', caseNo: '' } }), c); // by address
  assert.equal(findCaseFor([other], { ...r, match: { address: 'Eksempelvej 7', caseNo: '' } }), null);
  const ch = fieldChanges(c, r);
  assert.deepEqual(ch.map((x) => x.key).sort(), ['energy', 'plannedLoan']); // the address is the same
  assert.deepEqual(ch.find((x) => x.key === 'energy'), { key: 'energy', from: 'E', to: 'D' });
});

test('a link round-trips the sheet, Danish letters included', () => {
  const r = cleanReview(sheet);
  const url = reviewLink('https://apartments.kontoro.app/', r);
  assert.deepEqual(reviewFromHash(url.slice(url.indexOf('#'))), r);
  assert.equal(reviewFromHash('#review=@@'), null);
  assert.equal(reviewFromHash('#cases'), null);
});

test('the prompt for a new Claude chat', () => {
  const p = reviewPrompt(c, '2026-12-13');
  assert.match(p, /Airbnb/);
  assert.match(p, /pets/i);
  assert.match(p, /```json/);
  for (const [id] of TOPICS) assert.ok(p.includes(id), id);
  assert.ok(p.includes('TEST-0001'));
  // its example is itself a valid sheet
  const ex = JSON.parse(p.slice(p.indexOf('{\n "v": 1')));
  assert.ok(cleanReview(ex));
  // short enough to open a chat with it filled in
  assert.ok(claudeUrl(p).startsWith(CLAUDE_NEW + '?q='), p.length);
  assert.equal(claudeUrl('x'.repeat(7000)), CLAUDE_NEW);
});

test('bidding advice in the sheet and the prompt', () => {
  const r = cleanReview({ ...sheet, bid: { open: 2950000.4, max: 2900000, text: 'Long on the market.', extra: 1 } });
  assert.deepEqual(r.bid, { open: 2900000, max: 2950000, text: 'Long on the market.' }); // swapped into order, rounded
  assert.equal(cleanReview({ ...sheet, bid: { open: -5, max: 'x' } }).bid, undefined);
  assert.ok(cleanReview({ v: 1, bid: { max: 2900000 } })); // advice alone is a sheet
  const p = reviewPrompt(c, '2026-12-13', { atYear: 3, highest: 3425000, highestWeak: 3235000 });
  assert.match(p, /3425000 kr \(3235000 kr under a pessimistic outlook\)/);
  assert.match(p, /"bid"/);
  assert.ok(claudeUrl(p).includes('?q='), String(p.length));
});

test('a sheet can give the value from comparable sales', () => {
  assert.equal(cleanReview({ ...sheet, fields: { compValue: 2900000 } }).fields.compValue, 2900000);
});
