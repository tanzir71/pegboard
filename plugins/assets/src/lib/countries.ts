// Country names for flag search. The flag sets name their icons by ISO 3166-1 code ("fr-4x3"),
// so a search for "France" finds nothing at the icon service. This index turns names into codes locally.

export interface Country {
  /** ISO 3166-1 alpha-2, lower case. */
  code: string;
  name: string;
  /** Other names people type: "UK", "Holland", "Ivory Coast". */
  also: string[];
}

// code:Name:other names separated by commas. The last three are not ISO countries but both flag sets carry them.
const DATA =
  'ad:Andorra|ae:United Arab Emirates:UAE,Emirates|af:Afghanistan|ag:Antigua and Barbuda|ai:Anguilla|al:Albania|am:Armenia|ao:Angola|aq:Antarctica|' +
  'ar:Argentina|as:American Samoa|at:Austria|au:Australia|aw:Aruba|ax:Åland Islands|az:Azerbaijan|ba:Bosnia and Herzegovina|bb:Barbados|' +
  'bd:Bangladesh|be:Belgium|bf:Burkina Faso|bg:Bulgaria|bh:Bahrain|bi:Burundi|bj:Benin|bl:Saint Barthélemy|bm:Bermuda|bn:Brunei|bo:Bolivia|' +
  'bq:Caribbean Netherlands:Bonaire|br:Brazil:Brasil|bs:Bahamas|bt:Bhutan|bv:Bouvet Island|bw:Botswana|by:Belarus|bz:Belize|ca:Canada|' +
  'cc:Cocos Islands:Keeling Islands|cd:DR Congo:Democratic Republic of the Congo,Congo Kinshasa|cf:Central African Republic|' +
  'cg:Republic of the Congo:Congo Brazzaville|ch:Switzerland:Swiss|ci:Côte d’Ivoire:Ivory Coast|ck:Cook Islands|cl:Chile|cm:Cameroon|cn:China|' +
  'co:Colombia|cr:Costa Rica|cu:Cuba|cv:Cabo Verde:Cape Verde|cw:Curaçao|cx:Christmas Island|cy:Cyprus|cz:Czechia:Czech Republic|' +
  'de:Germany:Deutschland|dj:Djibouti|dk:Denmark|dm:Dominica|do:Dominican Republic|dz:Algeria|ec:Ecuador|ee:Estonia|eg:Egypt|' +
  'eh:Western Sahara|er:Eritrea|es:Spain:España|et:Ethiopia|fi:Finland|fj:Fiji|fk:Falkland Islands|fm:Micronesia|fo:Faroe Islands|fr:France|' +
  'ga:Gabon|gb:United Kingdom:UK,Great Britain,Britain|gd:Grenada|ge:Georgia|gf:French Guiana|gg:Guernsey|gh:Ghana|gi:Gibraltar|gl:Greenland|' +
  'gm:Gambia|gn:Guinea|gp:Guadeloupe|gq:Equatorial Guinea|gr:Greece|gs:South Georgia|gt:Guatemala|gu:Guam|gw:Guinea-Bissau|gy:Guyana|' +
  'hk:Hong Kong|hm:Heard Island and McDonald Islands|hn:Honduras|hr:Croatia|ht:Haiti|hu:Hungary|id:Indonesia|ie:Ireland|il:Israel|' +
  'im:Isle of Man|in:India|io:British Indian Ocean Territory|iq:Iraq|ir:Iran|is:Iceland|it:Italy:Italia|je:Jersey|jm:Jamaica|jo:Jordan|' +
  'jp:Japan|ke:Kenya|kg:Kyrgyzstan|kh:Cambodia|ki:Kiribati|km:Comoros|kn:Saint Kitts and Nevis|kp:North Korea|kr:South Korea:Korea|' +
  'kw:Kuwait|ky:Cayman Islands|kz:Kazakhstan|la:Laos|lb:Lebanon|lc:Saint Lucia|li:Liechtenstein|lk:Sri Lanka|lr:Liberia|ls:Lesotho|' +
  'lt:Lithuania|lu:Luxembourg|lv:Latvia|ly:Libya|ma:Morocco|mc:Monaco|md:Moldova|me:Montenegro|mf:Saint Martin|mg:Madagascar|' +
  'mh:Marshall Islands|mk:North Macedonia:Macedonia|ml:Mali|mm:Myanmar:Burma|mn:Mongolia|mo:Macao:Macau|mp:Northern Mariana Islands|' +
  'mq:Martinique|mr:Mauritania|ms:Montserrat|mt:Malta|mu:Mauritius|mv:Maldives|mw:Malawi|mx:Mexico:México|my:Malaysia|mz:Mozambique|' +
  'na:Namibia|nc:New Caledonia|ne:Niger|nf:Norfolk Island|ng:Nigeria|ni:Nicaragua|nl:Netherlands:Holland|no:Norway|np:Nepal|nr:Nauru|' +
  'nu:Niue|nz:New Zealand|om:Oman|pa:Panama|pe:Peru|pf:French Polynesia|pg:Papua New Guinea|ph:Philippines|pk:Pakistan|pl:Poland|' +
  'pm:Saint Pierre and Miquelon|pn:Pitcairn Islands|pr:Puerto Rico|ps:Palestine|pt:Portugal|pw:Palau|py:Paraguay|qa:Qatar|re:Réunion|' +
  'ro:Romania|rs:Serbia|ru:Russia|rw:Rwanda|sa:Saudi Arabia|sb:Solomon Islands|sc:Seychelles|sd:Sudan|se:Sweden|sg:Singapore|' +
  'sh:Saint Helena|si:Slovenia|sj:Svalbard and Jan Mayen|sk:Slovakia|sl:Sierra Leone|sm:San Marino|sn:Senegal|so:Somalia|sr:Suriname|' +
  'ss:South Sudan|st:São Tomé and Príncipe|sv:El Salvador|sx:Sint Maarten|sy:Syria|sz:Eswatini:Swaziland|tc:Turks and Caicos Islands|' +
  'td:Chad|tf:French Southern Territories|tg:Togo|th:Thailand|tj:Tajikistan|tk:Tokelau|tl:Timor-Leste:East Timor|tm:Turkmenistan|' +
  'tn:Tunisia|to:Tonga|tr:Türkiye:Turkey|tt:Trinidad and Tobago|tv:Tuvalu|tw:Taiwan|tz:Tanzania|ua:Ukraine|ug:Uganda|' +
  'um:United States Minor Outlying Islands|us:United States:USA,America,United States of America|uy:Uruguay|uz:Uzbekistan|' +
  'va:Vatican City:Holy See|vc:Saint Vincent and the Grenadines|ve:Venezuela|vg:British Virgin Islands|vi:United States Virgin Islands|' +
  'vn:Vietnam:Viet Nam|vu:Vanuatu|wf:Wallis and Futuna|ws:Samoa|ye:Yemen|yt:Mayotte|za:South Africa|zm:Zambia|zw:Zimbabwe|' +
  'eu:European Union:Europe,EU|un:United Nations:UN|xk:Kosovo';

/** Lower case, accents removed, punctuation to spaces: "Côte d’Ivoire" -> "cote d ivoire". */
export function foldText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

interface Indexed extends Country {
  keys: string[];
}

const INDEX: Indexed[] = DATA.split('|')
  .map((entry) => {
    const [code, name, also] = entry.split(':');
    const others = also ? also.split(',') : [];
    return { code, name, also: others, keys: [name, ...others].map(foldText) };
  })
  .sort((a, b) => foldText(a.name).localeCompare(foldText(b.name)));

/** Every country, sorted by name. */
export const COUNTRIES: ReadonlyArray<Country> = INDEX.map(({ code, name, also }) => ({ code, name, also }));

export function countryByCode(code: string): Country | null {
  const wanted = code.toLowerCase();
  for (const c of COUNTRIES) if (c.code === wanted) return c;
  return null;
}

/**
 * Countries that match what was typed, best first: the exact code, then names that start with the text,
 * then names with a word that starts with it, then names that contain it. An empty query returns every country.
 */
export function searchCountries(query: string): Country[] {
  const q = foldText(query);
  if (q === '') return COUNTRIES.slice();
  const ranked: Array<{ rank: number; order: number; country: Country }> = [];
  INDEX.forEach((entry, order) => {
    let rank = Infinity;
    if (entry.code === q) rank = 0;
    for (const key of entry.keys) {
      if (key === q) rank = Math.min(rank, 1);
      else if (key.indexOf(q) === 0) rank = Math.min(rank, 2);
      else if (q.length >= 2 && ` ${key}`.indexOf(` ${q}`) !== -1) rank = Math.min(rank, 3);
      else if (q.length >= 3 && key.indexOf(q) !== -1) rank = Math.min(rank, 4);
    }
    if (rank !== Infinity) ranked.push({ rank, order, country: { code: entry.code, name: entry.name, also: entry.also } });
  });
  return ranked.sort((a, b) => a.rank - b.rank || a.order - b.order).map((r) => r.country);
}

export interface FlagHit {
  id: string;
  title: string;
}

/**
 * Icon ids for one country in the given flag sets. "flag" has a 4:3 and a square drawing of every flag;
 * "circle-flags" has one round drawing.
 */
export function flagIds(country: Country, prefixes: ReadonlyArray<string>, everyShape: boolean): FlagHit[] {
  const hits: FlagHit[] = [];
  if (prefixes.indexOf('flag') !== -1) {
    hits.push({ id: `flag:${country.code}-4x3`, title: `${country.name} · 4:3` });
    if (everyShape) hits.push({ id: `flag:${country.code}-1x1`, title: `${country.name} · square` });
  }
  if (prefixes.indexOf('circle-flags') !== -1 && (everyShape || hits.length === 0)) {
    hits.push({ id: `circle-flags:${country.code}`, title: `${country.name} · circle` });
  }
  return hits;
}

/**
 * Flags for a search, from the local index. With no query: one flag per country, A to Z.
 * With a query: every shape of each matching country.
 */
export function searchFlags(query: string, prefixes: ReadonlyArray<string>, limit: number): FlagHit[] {
  const everyShape = foldText(query) !== '';
  const hits: FlagHit[] = [];
  for (const country of searchCountries(query)) {
    for (const hit of flagIds(country, prefixes, everyShape)) {
      if (hits.length >= limit) return hits;
      hits.push(hit);
    }
  }
  return hits;
}
