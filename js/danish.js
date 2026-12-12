// Danish brochure wording in English, without any outside service: item names are translated
// term by term, sentences by the standard phrases brokers use. A sentence that isn't recognised
// is kept in Danish and flagged, so nothing is guessed.

// Item names (ejerudgift, cash at purchase, association loans): longest terms first.
const TERMS = [
  ['Andel af tinglysningsafgift vedr. skøde', 'Share of the deed registration tax'],
  ['Fast tinglysningsafgift kreditor/debitorskifte', 'Fixed registration fee, change of creditor/debtor'],
  ['Ekspedition af debitor/kreditorskifte', 'Handling the change of debtor/creditor'],
  ['Omkostninger til købers rådgiver(e)', "Buyer's advisers"],
  ['Notering af ejerskifte i E/F', 'Registering the new owner with the association'],
  ['Tinglysningsafgift af skødet', 'Deed registration tax'],
  ['Ejerskiftegebyr til administrator', 'Change-of-owner fee to the administrator'],
  ['Ejerskiftegebyr til ejerforeningen', 'Change-of-owner fee to the association'],
  ['Ejerskiftegebyr', 'Change-of-owner fee'],
  ['Advokat/køberrådgiver', "Buyer's lawyer"],
  ['Lejlighedsforsikring', 'Flat insurance'],
  ['Honorar for adm. af', 'Administration fee for'],
  ['Adm. gebyr', 'Administration fee'],
  ['Adm. bidrag', 'Administration charge'],
  ['Ejendomsværdiskat', 'Property value tax'],
  ['Grundskyld', 'Land tax'],
  ['Fællesudgifter', 'Common charges'],
  ['Fællesantenne', 'Shared TV aerial'],
  ['Fælleslån', 'Association loan'],
  ['Rottebekæmpelsesgebyr', 'Rat control fee'],
  ['Rottebekæmpelse', 'Rat control'],
  ['Renteoptimering', 'Interest optimisation'],
  ['Grundfond', 'Reserve fund'],
  ['Henlæggelser', 'Maintenance savings'],
  ['Grundejerforening', "Homeowners' association"],
  ['Vandafledningsafgift', 'Wastewater charge'],
  ['Vandafledning', 'Wastewater'],
  ['Renovation', 'Waste collection'],
  ['Vicevært', 'Caretaker'],
  ['Forsikring', 'Insurance'],
  ['Bredbånd', 'Broadband'],
  ['Antenne', 'TV aerial'],
  ['Kontantpris', 'Cash price'],
  ['Anlægslån', 'Construction loan'],
  ['altanlån', 'balcony loan'],
  ['VVS-arbejder', 'plumbing work'],
  ['VVS-projekt', 'plumbing project'],
  ['Omfangsdræn', 'perimeter drainage'],
  ['Tagprojekt', 'roof project'],
  ['Facadeprojekt', 'facade project'],
  ['Altanprojekt', 'balcony project'],
  ['Vinduesudskiftning', 'window replacement'],
  ['Renovering', 'renovation'],
  ['Vedligeholdelse', 'maintenance'],
  ['Elevator', 'lift'],
  ['Vinduer', 'windows'],
  ['Kloak', 'sewerage'],
  ['Varme', 'heating'],
  ['Vand', 'water'],
  ['valgfri', 'optional'],
  ['anslået', 'estimated'],
  ['vedr.', 'for'],
  ['og', 'and'],
];
const termRe = (t) => new RegExp(`(^|[^\\p{L}])${t.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}(?=$|[^\\p{L}])`, 'giu');
const TERM_RES = TERMS.map(([da, en]) => [termRe(da), en]);

export function enLabel(label) {
  if (!label) return label;
  let s = String(label);
  // a term at the start keeps its capital, one further in is lower case ("… fee for association loan 2")
  for (const [re, en] of TERM_RES) s = s.replace(re, (m, pre, off) => pre + (off + pre.length > 0 ? en.charAt(0).toLowerCase() + en.slice(1) : en));
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const HEAT_KIND = [
  [/^fjernvarme\s*\/\s*blokvarme$/i, 'district or block heating'],
  [/^fjernvarme$/i, 'district heating'],
  [/^blokvarme$/i, 'block heating (shared boiler)'],
  [/^naturgas|^gas/i, 'gas'],
  [/^elvarme|^el$/i, 'electric heating'],
  [/varmepumpe/i, 'heat pump'],
  [/oliefyr|^olie/i, 'oil'],
];
export const enHeatingType = (t) => (t ? (HEAT_KIND.find(([re]) => re.test(t.trim()))?.[1] ?? t) : t);

// Whole sentences: [pattern, English]; the English can use $1, $2 from the pattern.
const S = '(§\\s*\\d+[a-z]?|pkt\\.?\\s*\\d+)';
const SENTENCES = [
  // renting out
  [/^Udlejning er tilladt(?: i (?:foreningen|ejerforeningen))?$/i, 'Renting out is allowed in the association.'],
  [/^Udlejning er ikke tilladt(?: i (?:foreningen|ejerforeningen))?$/i, 'Renting out is not allowed in the association.'],
  [/^Det er tilladt at udleje (?:sin|din|lejligheden|ejerlejligheden)(?: lejlighed)?$/i, 'You may rent out the flat.'],
  [new RegExp('^Der henvises i den forbindelse til vedtægternes ' + S + '$', 'i'), "See the association's bylaws, $1."],
  [new RegExp('^Der henvises i den forbindelse til (?:ejerforeningens )?husorden(?:en)? ' + S + '$', 'i'), "See the association's house rules, $1."],
  [new RegExp('^Bestyrelsen skal godkende (?:leje)?kontrakt(?:en)?,? jf\\.? vedtægternes ' + S + '$', 'i'), 'The board must approve the lease (bylaws $1).'],
  [/^Bestyrelsen skal godkende (?:leje)?kontrakt(?:en)?$/i, 'The board must approve the lease.'],
  [/^Udlejning kræver bestyrelsens godkendelse$/i, "Renting out needs the board's approval."],
  [/^Udlejning må kun ske ved skriftlig lejekontrakt, som skal sendes i kopi til ejerforeningens administrator$/i, "Renting out only with a written lease; a copy goes to the association's administrator."],
  [new RegExp('^tilladt,? kopi af lejekontrakt(?:en)? skal sendes til bestyrelsesformanden senest ved lejeforholdets beg\\w*,? jf\\.? vedtægterne ' + S + '$', 'i'), 'Allowed; a copy of the lease must go to the chair of the board by the start of the tenancy (bylaws $1).'],
  [/^Ejerne af (?:bolig)?lejlighederne må dog ikke foretage udlejning af enkelte værelser eller hele lejligheden i et sådant omfang, at der bor flere personer,? end der er værelser i denne(, ligesom lejligheden ikke må få karakter af klublejlighed)?$/i,
    (m) => 'But owners may not rent out single rooms or the whole flat so that more people live there than it has rooms' + (m[1] ? ', and the flat must not become a shared “club flat”.' : '.')],
  [/^Notering af udlejning kr\.?:? ([\d.,]+)$/i, 'Registering a letting costs $1 kr.'],
  // pets
  [/^Det er (ikke )?tilladt at holde husdyr i (?:ejendommen|ejerlejligheden|foreningen|lejligheden)(?:, der henvises i den forbindelse til (?:ejerforeningens )?husorden(?:en)? (pkt\.?\s*\d+|§\s*\d+))?$/i,
    (m) => `Pets are ${m[1] ? 'not ' : ''}allowed${m[2] ? `; see the house rules, ${m[2]}` : ''}.`],
  [/^Husdyrhold er (ikke )?tilladt$/i, (m) => `Pets are ${m[1] ? 'not ' : ''}allowed.`],
  [new RegExp('^Ét husdyr,? se regler i husorden(?:en)? og vedtægternes ' + S + '$', 'i'), 'One pet; see the house rules and the bylaws, $1.'],
  [/^må holdes på ejendommen,? dog skal en godkendelse fra bestyrelsen foreligge$/i, 'Allowed, but the board must approve.'],
  [/^Hunde,? og andre kæledyr må kun opholde sig i gården,? hvis de føres i snor,? og efterladenskaber fjernes st\w* af ejeren$/i, 'Dogs and other pets may only be in the courtyard on a lead, and the owner must clean up after them at once.'],
  [/^Kat(?:te)? tilladt$/i, 'Cats allowed.'],
  // debt outside the price
  [/^:?\s*Ingen(?: for nærværende lejlighed| gæld)?$/i, 'None for this flat.'],
  // heating source
  [/^Sælgers faktiske forbrug$/i, "the seller's actual consumption"],
  [/^Oplysningerne er anslået(?: da)?$/i, 'an estimate'],
  [/^Anslået,? da det seneste års faktiske varmeforbrug ikke er repræsentativt$/i, "estimated, as last year's actual consumption isn't representative"],
  [/^Anslået$/i, 'an estimate'],
  // waiting for answers
  [/^Afventer administrator(?:ens )?besvarelse$/i, "Awaiting the administrator's answer"],
  [/^Afventer oplysninger fra sælger$/i, 'Awaiting information from the seller'],
  [/^Afventer sælgers besvarelse$/i, "Awaiting the seller's answer"],
  [/^Afventer oplysninger fra administrator(?:en)?$/i, 'Awaiting information from the administrator'],
  // announced costs
  [/^(?:Sælgers\/)?lejlighedens andel(?: i et worst-case-scenarie)?,? forventes at udgøre kr\.? ([\d.,]+)$/i, (m) => `The flat's share${/worst/i.test(m[0]) ? ', in a worst case,' : ''} is expected to be ${m[1]} kr.`],
];

// Danish amounts and references in English form: "27.486,66 kr" -> "27,486.66 kr", "pkt. 4" -> "item 4"
const tidy = (t) => t
  .replace(/\b(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?(?= kr)/g, (m, a, b) => Number(a.replace(/\./g, '') + (b ? '.' + b : '')).toLocaleString('en-GB', { maximumFractionDigits: 2 }))
  .replace(/\bpkt\.?\s*(\d+)/g, 'item $1');
const splitSentences = (t) => String(t).replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+(?=[A-ZÆØÅ])/).filter(Boolean);

// [{ da, en }] per sentence; en is null where the sentence isn't recognised.
export function enSentences(text) {
  if (!text) return [];
  return splitSentences(text).map((da) => {
    const core = da.replace(/[.\s]+$/, '');
    for (const [re, en] of SENTENCES) {
      const m = core.match(re);
      if (m) return { da, en: tidy(typeof en === 'function' ? en(m) : core.replace(re, en)) };
    }
    return { da, en: null };
  });
}
// Plain English; unrecognised sentences stay in Danish.
export const enText = (text) => enSentences(text).map((s) => s.en ?? s.da).join(' ');
export const enComplete = (text) => enSentences(text).every((s) => s.en);
export const googleTranslate = (text) => `https://translate.google.com/?sl=da&tl=en&op=translate&text=${encodeURIComponent(String(text).slice(0, 4500))}`;
