import test from 'node:test';
import assert from 'node:assert/strict';
import { enLabel, enText, enComplete, enHeatingType } from '../js/danish.js';

test('item names in English', () => {
  assert.equal(enLabel('Ejendomsværdiskat'), 'Property value tax');
  assert.equal(enLabel('Rottebekæmpelsesgebyr'), 'Rat control fee');
  assert.equal(enLabel('Fælleslån 1, VVS-arbejder'), 'Association loan 1, plumbing work');
  assert.equal(enLabel('Adm. Gebyr fælleslån 2026'), 'Administration fee association loan 2026');
  assert.equal(enLabel('Notering af ejerskifte i E/F'), 'Registering the new owner with the association');
  assert.equal(enLabel('Advokat/køberrådgiver, anslået'), "Buyer's lawyer, estimated");
  assert.equal(enLabel('Andel af tinglysningsafgift vedr. skøde'), 'Share of the deed registration tax');
  assert.equal(enHeatingType('Fjernvarme/blokvarme'), 'district or block heating');
});

test('standard brochure sentences in English', () => {
  assert.equal(enText('Udlejning er tilladt i foreningen. Ejerne af boliglejlighederne må dog ikke foretage udlejning af enkelte værelser eller hele lejligheden i et sådant omfang, at der bor flere personer, end der er værelser i denne, ligesom lejligheden ikke må få karakter af klublejlighed.'),
    'Renting out is allowed in the association. But owners may not rent out single rooms or the whole flat so that more people live there than it has rooms, and the flat must not become a shared “club flat”.');
  assert.equal(enText('Det er ikke tilladt at holde husdyr i ejendommen.'), 'Pets are not allowed.');
  assert.equal(enText('Det er tilladt at holde husdyr i ejerlejligheden, der henvises i den forbindelse til ejerforeningens husorden pkt. 4.'), 'Pets are allowed; see the house rules, item 4.');
  assert.equal(enText('Det er tilladt at udleje sin lejlighed. Der henvises i den forbindelse til vedtægternes § 14.'), "You may rent out the flat. See the association's bylaws, § 14.");
  assert.equal(enText('Bestyrelsen skal godkende kontrakt jf. vedtægternes §32.'), 'The board must approve the lease (bylaws §32).');
  assert.equal(enText(':\nIngen for nærværende lejlighed.'), 'None for this flat.');
  assert.equal(enText('Anslået da det seneste års faktiske varmeforbrug ikke er repræsentativt'), "estimated, as last year's actual consumption isn't representative");
  assert.equal(enText('Afventer administratorbesvarelse'), "Awaiting the administrator's answer");
  assert.equal(enText('Sælgers/lejlighedens andel i et worst-case-scenarie, forventes at udgøre kr. 30.000,00.'), "The flat's share, in a worst case, is expected to be 30,000 kr.");
  assert.equal(enText('Notering af udlejning kr.: 2.100.'), 'Registering a letting costs 2,100 kr.');
  // an unknown sentence stays Danish and is reported as not translated
  assert.equal(enText('Udlejning er tilladt. Altanen må ikke inddækkes.'), 'Renting out is allowed in the association. Altanen må ikke inddækkes.');
  assert.equal(enComplete('Altanen må ikke inddækkes.'), false);
});
