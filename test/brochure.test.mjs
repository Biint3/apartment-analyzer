import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBrochure, groupLines, dkNum } from '../js/brochure.js';
import { PAGES } from './fixtures/brochure.mjs';

test('Danish number format', () => {
  assert.equal(dkNum('3.125.000'), 3125000);
  assert.equal(dkNum('12.345,67'), 12345.67);
  assert.equal(dkNum('93,84'), 93.84);
});

test('text items become lines of column segments', () => {
  const items = [
    { x: 20, y: 700, w: 60, h: 9, s: 'Grundskyld' },
    { x: 250, y: 700.4, w: 20, h: 9, s: 'kr.' },
    { x: 272.5, y: 700.4, w: 40, h: 9, s: '4.634,88' }, // a word space after "kr." -> same segment
    { x: 20, y: 688, w: 80, h: 9, s: 'Fællesudgifter' },
  ];
  const { lines } = groupLines(items, 600);
  assert.equal(lines.length, 2);
  assert.equal(groupLines([{ x: 20, y: 700, w: 60, h: 9, s: 'AB\uE0880000 \uE081x\uE082' }], 600).lines[0].segs[0].text, 'AB-0000 (x)');
  assert.deepEqual(lines[0].segs.map((s) => s.text), ['Grundskyld', 'kr. 4.634,88']);
  assert.ok(Math.abs(lines[0].segs[1].x - 250 / 600) < 1e-9);
});

test('standard brochure fields', () => {
  const d = parseBrochure(PAGES);
  assert.equal(d.address, 'Prøvevej 12, 3. th.');
  assert.equal(d.postcode, '2720');
  assert.equal(d.city, 'Vanløse');
  assert.equal(d.caseNo, 'TEST-0001');
  assert.equal(d.price, 3000000);
  assert.equal(d.ejerudgiftMonthly, 3000);
  assert.equal(d.areaBBR, 65);
  assert.equal(d.areaTinglyst, 62);
  assert.equal(d.built, 1932);
  assert.equal(d.energy, 'E');
  assert.equal(d.propertyValue, 2000000);
  assert.equal(d.heatingYear, 6000);
  assert.equal(d.security, 20000);
  assert.equal(d.stdDownPayment, 150000);
  assert.equal(d.stdNet, 13000);
});

test('ejerudgift and cash-at-purchase columns are kept apart', () => {
  const d = parseBrochure(PAGES);
  assert.deepEqual(d.ejerudgift.map((i) => i.amount), [8000, 5000, 18000, 5000]);
  assert.equal(d.ejerudgiftTotal, 36000);
  assert.deepEqual(d.kontantbehov.map((i) => i.label), ['Ejerskiftegebyr til administrator', 'Advokat/køberrådgiver, anslået', 'Andel af tinglysningsafgift vedr. skøde']);
  assert.equal(d.kontantbehovTotal, 3034350);
});

test('debt outside the price, levies and other matters', () => {
  const d = parseBrochure(PAGES);
  assert.deepEqual(d.debtOutside.items, [{ label: 'Fælleslån 1, Facade', amount: 60000 }]);
  assert.equal(d.debtOutside.total, 60000);
  assert.deepEqual(d.upcoming, [{ text: 'Lejlighedens andel forventes at udgøre kr. 30.000,00.', amount: 30000 }]);
  assert.equal(d.rental, 'Udlejning kræver bestyrelsens godkendelse.');
  assert.equal(d.pets, 'Kat tilladt.');
  assert.equal(d.preservation, 4); // sentence wraps in the right column beside other text
});

test('a page without brochure text gives no price or address', () => {
  const d = parseBrochure([{ lines: [{ segs: [{ x: 0.1, text: 'Velkommen til fremvisning' }] }] }]);
  assert.equal(d.price ?? null, null);
  assert.equal(d.address ?? null, null);
});

test('reads the seller\'s mortgages for the deed-tax reduction', async () => {
  const { parseBrochure } = await import('../js/brochure.js');
  const { PAGES } = await import('./fixtures/brochure.mjs');
  const d = parseBrochure(PAGES);
  assert.equal(d.pledgeReuse, 1150000);
  assert.deepEqual(d.pledgeReuseItems, [900000, 250000]);
  const none = parseBrochure([{ lines: [{ segs: [{ x: 0.5, text: 'Sælgers pant til brug for tinglysningsafgiftsreduktion:' }] }, { segs: [{ x: 0.03, text: 'Der er ikke tinglyst pant i ejendommen til brug for tinglysningsafgiftsreduktion.' }] }] }]);
  assert.equal(none.pledgeReuse, 0);
});

test('heating cost in the "Årlig udgift til varme" layout', () => {
  const L = (...t) => ({ segs: t.map(([x, text]) => ({ x, text })) });
  const d = parseBrochure([{ lines: [
    L([0.03, 'Ejendommens forsyningsmæssige forhold:']),
    L([0.03, 'Årlig udgift til varme kr: 9.600,00']),
    L([0.03, 'Varmeinstallation og primære varmekilde:'], [0.30, 'Fjernvarme - Fjernvarme']),
    L([0.03, 'Supplerende varmekilde:'], [0.20, 'Bygningen har ingen supplerende varme']),
    L([0.03, 'Oplysningerne stammer fra: Oplysningerne er anslået da']),
    L([0.03, 'Der foreligger p.t. ikke oplysninger om sælgers faktiske udgifter. Udgiften til varme er nuværende a-conto opkrævningen oplyst af']),
    L([0.03, 'sælger.']),
  ] }]);
  assert.equal(d.heatingYear, 9600);
  assert.equal(d.heatingType, 'Fjernvarme');
  assert.equal(d.heatingEstimated, true);
  const e = parseBrochure([{ lines: [L([0.03, 'Årlige varmeudgifter:'], [0.3, 'kr. 7.250'])] }]);
  assert.equal(e.heatingYear, 7250);
});

test('water: stated, included in the common costs, or not stated', () => {
  const one = (...texts) => parseBrochure([{ lines: texts.map((t) => ({ segs: [{ x: 0.03, text: t }] })) }]);
  const cases = [
    [['Lejlighedens årlige vandudgift udgør således kr. 1.793,43.'], 'stated', 1793.43],
    [['Årlig udgift til vand kr: 2.400,00'], 'stated', 2400],
    [['Vandforbrug:', 'Udgift kr.: 3.100,00'], 'stated', 3100],
    [['Vand: aconto kr. 250 pr. md.'], 'stated', 3000],
    [['Køber gøres opmærksom på, at vandudgiften afregnes aconto overfor ejerforeningen med kr. 100,00 pr. måned, årligt kr. 1.200,00.'], 'stated', 1200],
    [['Vand: Alment vandforsyningsanlæg', 'Vandforbruget er indeholdt i fællesudgifterne.'], 'included', 0],
    [['Fællesudgifter inkl. vand og varme'], 'included', 0],
    [['Der er ikke etableret separate målere for vandforbrug.'], 'included', 0],
    [['Vand: Alment vandforsyningsanlæg'], 'not stated', 0],
  ];
  for (const [texts, kind, amount] of cases) {
    const d = one(...texts);
    assert.equal(d.water, kind, texts.join(' / '));
    assert.equal(d.waterYear, amount, texts.join(' / '));
  }
  assert.equal(one('Fællesudgifter inkl. vand og varme').heatingIncluded, true);
  assert.equal(one('Kontantpris: kr. 3.000.000').water, undefined);
});

test('a layout with the address and other values in their own column', () => {
  const L = (...t) => ({ segs: t.map(([x, text]) => ({ x, text })) });
  const d = parseBrochure([{ lines: [
    L([0.03, 'Adresse:'], [0.12, 'Prøvevej 12, st. tv, 2720 Vanløse'], [0.5, 'Sagsnr.:'], [0.58, 'TEST-2'], [0.75, 'Dato: 27-11-2026']),
    L([0.03, 'Kontantpris: kr. 3.000.000'], [0.42, 'Ejerudgift/md.: kr.'], [0.55, '3.000']),
    L([0.03, 'BBR-Boligareal:'], [0.2, '61 m²']),
    L([0.03, 'Rum/vær.'], [0.2, '2/1']),
    L([0.03, 'Udbetaling: 150.000 Brutto ex. ejerudgift: 20.000 md./ 240.000 år. Netto ex ejerudgift: 16.500 md./ 198.000 år v/ 24,00%']),
    L([0.03, 'Tinglyst fordelingstal:'], [0.2, '250/10000']),
    L([0.6, 'Udlejning er tilladt i foreningen.']),
    L([0.6, 'Ejerne må dog ikke foretage udlejning af enkelte værelser.']),
    L([0.6, 'Notering af udlejning kr.: 2.100.']),
    L([0.03, 'Husdyr']),
    L([0.6, 'Det er ikke tilladt at holde husdyr i ejendommen.']),
    L([0.03, 'Vej:'], [0.2, 'Afventer'], [0.4, '** Læs nærmere om, hvordan arealer opgøres']),
  ] }]);
  assert.equal(d.address, 'Prøvevej 12, st. tv');
  assert.equal(d.postcode, '2720');
  assert.equal(d.city, 'Vanløse');
  assert.equal(d.date, '27.11.2026');
  assert.equal(d.areaBBR, 61);
  assert.equal(d.rooms, 2);
  assert.equal(d.stdGross, 20000);
  assert.equal(d.stdNet, 16500);
  assert.equal(d.share, '250/10000');
  assert.equal(d.rental, 'Udlejning er tilladt i foreningen. Ejerne må dog ikke foretage udlejning af enkelte værelser.');
  assert.equal(d.pets, 'Det er ikke tilladt at holde husdyr i ejendommen.');
  assert.deepEqual(d.pending, []);
});

test('mortgages without a colon, and association debt the seller pays off', () => {
  const L = (...t) => ({ segs: t.map(([x, text]) => ({ x, text })) });
  const d = parseBrochure([{ lines: [
    L([0.03, 'Tinglysningsafgiftsreduktion :'], [0.5, 'Sælgers pant til brug for tinglysningsafgiftsreduktion:']),
    L([0.5, 'Nr. 7 Hovedstol'], [0.7, 'kr.'], [0.8, '1.500.000']),
    L([0.5, 'Nr. 8 Hovedstol'], [0.7, 'kr.'], [0.8, '200.000']),
    L([0.03, 'Gæld udenfor købesummen :']),
    L([0.03, 'Sælgers andel af restgæld på fælleslån til tagrenovering udgør kr. 150.000,00 pr. 01.01.2026. Indfries af sælger i forbindelse med salg.']),
    L([0.03, 'Foreningsforhold:']),
  ] }]);
  assert.equal(d.pledgeReuse, 1700000);
  assert.equal(d.debtOutside.total, 0);
  assert.equal(d.debtOutside.paidBySeller, 150000);
});

test('pets: the rule and the sentences after it', () => {
  const L = (...t) => ({ segs: t.map(([x, text]) => ({ x, text })) });
  const d = parseBrochure([{ lines: [
    L([0.03, 'Øvrige udgifter vedrørende ejendommens drift'], [0.6, 'Hund er ikke tilladt. Besøgsdyr og øvrige husdyr må ikke opholde sig på fællesarealer.']),
    L([0.6, 'Øvrige husdyr er tilladt, medmindre de betegnes som farlige.']),
    L([0.6, 'Ved udlejning skal bestyrelsen underrettes.']),
  ] }]);
  assert.equal(d.pets, 'Hund er ikke tilladt. Besøgsdyr og øvrige husdyr må ikke opholde sig på fællesarealer. Øvrige husdyr er tilladt, medmindre de betegnes som farlige.');
});

test('Estaldo\'s own layout', () => {
  const page = (...rows) => ({ lines: [...rows, 'ADRESSE | SAGSNR | KONTANTPRIS | DATO', 'Prøvevej 12, 2. tv, 2720 Vanløse | AB-0000-1111 | 3.000.000 kr. | 05.01.2026']
    .map((r) => ({ segs: r.split(' | ').map((text, i) => ({ x: 0.05 + i * 0.2, text })) })) });
  const d = parseBrochure([
    page('Månedlig ejerudgift: | 3.000 kr.', 'Størrelse: | 60 m²', 'Antal rum: | 2', 'Byggeår: | 1935', 'Energimærke: | C'),
    page('Ejendomstype | Ejerlejlighed | Samlet boligareal | 60 m2', 'Må benyttes til | Ejerlejlighed, beboelse | Tinglyst areal i alt | 55 m2', 'Kommune | København',
      'Matrikkel-nr. | 1234 Prøveby, København, ejerlejlighed', 'nr. 7', 'BFE-nr | 123456', 'Varmeinstallation | Fjernvarme/blokvarme',
      'Offentlig vurdering pr. år | 2024', 'Offentlig ejendomsværdi | 2.000.000 kr.', 'Heraf grundværdi | 1.000.000 kr.'),
    page('Ejerudgifter 1. år | Pr. md. | Pr. år | Kontantbehov', 'Ejendomsværdiskat | 680 kr. | 8.160 kr. | Købesum | 3.000.000 kr.',
      'Ejerforening | 2.000 kr. | 24.000 kr. | Skøde, fast gebyr , ANSLÅET | 1.850 kr.', 'Grundskyld | 320 kr. | 3.840 kr. | Skøde, variabelt gebyr | 18.000 kr.',
      'Ejerudgifter i alt 1. år | 3.000 kr. | 36.000 kr. | Kontantbehov i alt | 3.019.850 kr.', 'Varmeudgift, Fjernvarme | 8.000 kr.'),
    page('- Varme | 700 kr. pr. md | Energimærke | C', '- Vand | 150 kr. pr. md'),
    page('Fejl og mangler:', 'Sælger oplyser følgende fejl og mangler ved ejendommen:', 'Et vindue binder.'),
  ]);
  assert.equal(d.address, 'Prøvevej 12, 2. tv');
  assert.equal(d.caseNo, 'AB-0000-1111');
  assert.deepEqual([d.price, d.floor, d.areaBBR, d.areaTinglyst, d.rooms, d.built, d.energy], [3000000, 2, 60, 55, 2, 1935, 'C']);
  assert.deepEqual([d.matrikel, d.ejlNr, d.bfe, d.propertyValue, d.landValue], ['1234 Prøveby, København', '7', '123456', 2000000, 1000000]);
  assert.deepEqual(d.ejerudgift.map((i) => i.amount), [8160, 24000, 3840]);
  assert.equal(d.ejerudgiftTotal, 36000);
  assert.deepEqual(d.kontantbehov, [{ label: 'Skøde, fast gebyr, ANSLÅET', amount: 1850 }, { label: 'Skøde, variabelt gebyr', amount: 18000 }]);
  assert.equal(d.kontantbehovTotal, 3019850);
  assert.deepEqual([d.heatingYear, d.waterYear], [8000, 1800]); // what the seller used wins over the payments on account
  assert.match(d.otherText, /Et vindue binder/);
  assert.equal(d.debtOutside, undefined); // not stated is not "none"
});
