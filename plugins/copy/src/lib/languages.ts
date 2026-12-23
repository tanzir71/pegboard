// Target languages for Translate. The name is what the model is asked for and what the duplicate frame is called.

export interface Language {
  /** BCP 47 tag. */
  code: string;
  name: string;
  /** What its own speakers call it. */
  native: string;
  /** True for scripts written right to left. */
  rtl?: boolean;
}

export const LANGUAGES: ReadonlyArray<Language> = [
  { code: 'af', name: 'Afrikaans', native: 'Afrikaans' },
  { code: 'sq', name: 'Albanian', native: 'Shqip' },
  { code: 'am', name: 'Amharic', native: 'አማርኛ' },
  { code: 'ar', name: 'Arabic', native: 'العربية', rtl: true },
  { code: 'ar-EG', name: 'Arabic (Egypt)', native: 'العربية (مصر)', rtl: true },
  { code: 'ar-MA', name: 'Arabic (Morocco)', native: 'العربية (المغرب)', rtl: true },
  { code: 'ar-SA', name: 'Arabic (Saudi Arabia)', native: 'العربية (السعودية)', rtl: true },
  { code: 'ar-AE', name: 'Arabic (UAE)', native: 'العربية (الإمارات)', rtl: true },
  { code: 'hy', name: 'Armenian', native: 'Հայերեն' },
  { code: 'as', name: 'Assamese', native: 'অসমীয়া' },
  { code: 'ast', name: 'Asturian', native: 'Asturianu' },
  { code: 'ay', name: 'Aymara', native: 'Aymar aru' },
  { code: 'az', name: 'Azerbaijani', native: 'Azərbaycanca' },
  { code: 'bm', name: 'Bambara', native: 'Bamanankan' },
  { code: 'ba', name: 'Bashkir', native: 'Башҡортса' },
  { code: 'eu', name: 'Basque', native: 'Euskara' },
  { code: 'be', name: 'Belarusian', native: 'Беларуская' },
  { code: 'bn', name: 'Bengali', native: 'বাংলা' },
  { code: 'bho', name: 'Bhojpuri', native: 'भोजपुरी' },
  { code: 'bs', name: 'Bosnian', native: 'Bosanski' },
  { code: 'br', name: 'Breton', native: 'Brezhoneg' },
  { code: 'bg', name: 'Bulgarian', native: 'Български' },
  { code: 'my', name: 'Burmese', native: 'မြန်မာ' },
  { code: 'ca', name: 'Catalan', native: 'Català' },
  { code: 'ceb', name: 'Cebuano', native: 'Cebuano' },
  { code: 'ny', name: 'Chichewa', native: 'Chicheŵa' },
  { code: 'zh-HK', name: 'Chinese (Hong Kong)', native: '繁體中文（香港）' },
  { code: 'zh-Hans', name: 'Chinese (Simplified)', native: '简体中文' },
  { code: 'zh-Hant', name: 'Chinese (Traditional)', native: '繁體中文' },
  { code: 'co', name: 'Corsican', native: 'Corsu' },
  { code: 'hr', name: 'Croatian', native: 'Hrvatski' },
  { code: 'cs', name: 'Czech', native: 'Čeština' },
  { code: 'da', name: 'Danish', native: 'Dansk' },
  { code: 'fa-AF', name: 'Dari', native: 'دری', rtl: true },
  { code: 'dv', name: 'Dhivehi', native: 'ދިވެހި', rtl: true },
  { code: 'nl', name: 'Dutch', native: 'Nederlands' },
  { code: 'nl-BE', name: 'Dutch (Belgium)', native: 'Nederlands (België)' },
  { code: 'dz', name: 'Dzongkha', native: 'རྫོང་ཁ' },
  { code: 'en-AU', name: 'English (Australia)', native: 'English (Australia)' },
  { code: 'en-CA', name: 'English (Canada)', native: 'English (Canada)' },
  { code: 'en-IN', name: 'English (India)', native: 'English (India)' },
  { code: 'en-GB', name: 'English (UK)', native: 'English (UK)' },
  { code: 'en-US', name: 'English (US)', native: 'English (US)' },
  { code: 'eo', name: 'Esperanto', native: 'Esperanto' },
  { code: 'et', name: 'Estonian', native: 'Eesti' },
  { code: 'ee', name: 'Ewe', native: 'Eʋegbe' },
  { code: 'fo', name: 'Faroese', native: 'Føroyskt' },
  { code: 'fj', name: 'Fijian', native: 'Na Vosa Vakaviti' },
  { code: 'fil', name: 'Filipino', native: 'Filipino' },
  { code: 'fi', name: 'Finnish', native: 'Suomi' },
  { code: 'fr', name: 'French', native: 'Français' },
  { code: 'fr-BE', name: 'French (Belgium)', native: 'Français (Belgique)' },
  { code: 'fr-CA', name: 'French (Canada)', native: 'Français (Canada)' },
  { code: 'fr-CH', name: 'French (Switzerland)', native: 'Français (Suisse)' },
  { code: 'fy', name: 'Frisian', native: 'Frysk' },
  { code: 'gl', name: 'Galician', native: 'Galego' },
  { code: 'ka', name: 'Georgian', native: 'ქართული' },
  { code: 'de', name: 'German', native: 'Deutsch' },
  { code: 'de-AT', name: 'German (Austria)', native: 'Deutsch (Österreich)' },
  { code: 'de-CH', name: 'German (Switzerland)', native: 'Deutsch (Schweiz)' },
  { code: 'el', name: 'Greek', native: 'Ελληνικά' },
  { code: 'kl', name: 'Greenlandic', native: 'Kalaallisut' },
  { code: 'gn', name: 'Guarani', native: 'Avañeʼẽ' },
  { code: 'gu', name: 'Gujarati', native: 'ગુજરાતી' },
  { code: 'ht', name: 'Haitian Creole', native: 'Kreyòl ayisyen' },
  { code: 'ha', name: 'Hausa', native: 'Hausa' },
  { code: 'haw', name: 'Hawaiian', native: 'ʻŌlelo Hawaiʻi' },
  { code: 'he', name: 'Hebrew', native: 'עברית', rtl: true },
  { code: 'hi', name: 'Hindi', native: 'हिन्दी' },
  { code: 'hmn', name: 'Hmong', native: 'Hmoob' },
  { code: 'hu', name: 'Hungarian', native: 'Magyar' },
  { code: 'is', name: 'Icelandic', native: 'Íslenska' },
  { code: 'ig', name: 'Igbo', native: 'Igbo' },
  { code: 'ilo', name: 'Ilocano', native: 'Ilokano' },
  { code: 'id', name: 'Indonesian', native: 'Bahasa Indonesia' },
  { code: 'ga', name: 'Irish', native: 'Gaeilge' },
  { code: 'it', name: 'Italian', native: 'Italiano' },
  { code: 'it-CH', name: 'Italian (Switzerland)', native: 'Italiano (Svizzera)' },
  { code: 'ja', name: 'Japanese', native: '日本語' },
  { code: 'jv', name: 'Javanese', native: 'Basa Jawa' },
  { code: 'kn', name: 'Kannada', native: 'ಕನ್ನಡ' },
  { code: 'ks', name: 'Kashmiri', native: 'کٲشُر', rtl: true },
  { code: 'kk', name: 'Kazakh', native: 'Қазақша' },
  { code: 'km', name: 'Khmer', native: 'ខ្មែរ' },
  { code: 'rw', name: 'Kinyarwanda', native: 'Ikinyarwanda' },
  { code: 'kok', name: 'Konkani', native: 'कोंकणी' },
  { code: 'ko', name: 'Korean', native: '한국어' },
  { code: 'kri', name: 'Krio', native: 'Krio' },
  { code: 'ku', name: 'Kurdish (Kurmanji)', native: 'Kurdî' },
  { code: 'ckb', name: 'Kurdish (Sorani)', native: 'کوردی', rtl: true },
  { code: 'ky', name: 'Kyrgyz', native: 'Кыргызча' },
  { code: 'lo', name: 'Lao', native: 'ລາວ' },
  { code: 'la', name: 'Latin', native: 'Latina' },
  { code: 'lv', name: 'Latvian', native: 'Latviešu' },
  { code: 'ln', name: 'Lingala', native: 'Lingála' },
  { code: 'lt', name: 'Lithuanian', native: 'Lietuvių' },
  { code: 'lg', name: 'Luganda', native: 'Luganda' },
  { code: 'lb', name: 'Luxembourgish', native: 'Lëtzebuergesch' },
  { code: 'mk', name: 'Macedonian', native: 'Македонски' },
  { code: 'mai', name: 'Maithili', native: 'मैथिली' },
  { code: 'mg', name: 'Malagasy', native: 'Malagasy' },
  { code: 'ms', name: 'Malay', native: 'Bahasa Melayu' },
  { code: 'ml', name: 'Malayalam', native: 'മലയാളം' },
  { code: 'mt', name: 'Maltese', native: 'Malti' },
  { code: 'mi', name: 'Maori', native: 'Māori' },
  { code: 'mr', name: 'Marathi', native: 'मराठी' },
  { code: 'mn', name: 'Mongolian', native: 'Монгол' },
  { code: 'sr-ME', name: 'Montenegrin', native: 'Crnogorski' },
  { code: 'ne', name: 'Nepali', native: 'नेपाली' },
  { code: 'se', name: 'Northern Sami', native: 'Davvisámegiella' },
  { code: 'nb', name: 'Norwegian', native: 'Norsk bokmål' },
  { code: 'nn', name: 'Norwegian (Nynorsk)', native: 'Norsk nynorsk' },
  { code: 'oc', name: 'Occitan', native: 'Occitan' },
  { code: 'or', name: 'Odia', native: 'ଓଡ଼ିଆ' },
  { code: 'om', name: 'Oromo', native: 'Afaan Oromoo' },
  { code: 'pap', name: 'Papiamento', native: 'Papiamentu' },
  { code: 'ps', name: 'Pashto', native: 'پښتو', rtl: true },
  { code: 'fa', name: 'Persian', native: 'فارسی', rtl: true },
  { code: 'pl', name: 'Polish', native: 'Polski' },
  { code: 'pt-BR', name: 'Portuguese (Brazil)', native: 'Português (Brasil)' },
  { code: 'pt-PT', name: 'Portuguese (Portugal)', native: 'Português (Portugal)' },
  { code: 'pa', name: 'Punjabi', native: 'ਪੰਜਾਬੀ' },
  { code: 'pa-Arab', name: 'Punjabi (Shahmukhi)', native: 'پنجابی', rtl: true },
  { code: 'qu', name: 'Quechua', native: 'Runasimi' },
  { code: 'ro', name: 'Romanian', native: 'Română' },
  { code: 'rm', name: 'Romansh', native: 'Rumantsch' },
  { code: 'ru', name: 'Russian', native: 'Русский' },
  { code: 'sm', name: 'Samoan', native: 'Gagana Sāmoa' },
  { code: 'sa', name: 'Sanskrit', native: 'संस्कृतम्' },
  { code: 'gd', name: 'Scottish Gaelic', native: 'Gàidhlig' },
  { code: 'sr', name: 'Serbian', native: 'Српски' },
  { code: 'sr-Latn', name: 'Serbian (Latin)', native: 'Srpski (latinica)' },
  { code: 'st', name: 'Sesotho', native: 'Sesotho' },
  { code: 'tn', name: 'Setswana', native: 'Setswana' },
  { code: 'sn', name: 'Shona', native: 'chiShona' },
  { code: 'sd', name: 'Sindhi', native: 'سنڌي', rtl: true },
  { code: 'si', name: 'Sinhala', native: 'සිංහල' },
  { code: 'sk', name: 'Slovak', native: 'Slovenčina' },
  { code: 'sl', name: 'Slovenian', native: 'Slovenščina' },
  { code: 'so', name: 'Somali', native: 'Soomaali' },
  { code: 'es', name: 'Spanish', native: 'Español' },
  { code: 'es-AR', name: 'Spanish (Argentina)', native: 'Español (Argentina)' },
  { code: 'es-419', name: 'Spanish (Latin America)', native: 'Español (Latinoamérica)' },
  { code: 'es-MX', name: 'Spanish (Mexico)', native: 'Español (México)' },
  { code: 'su', name: 'Sundanese', native: 'Basa Sunda' },
  { code: 'sw', name: 'Swahili', native: 'Kiswahili' },
  { code: 'sv', name: 'Swedish', native: 'Svenska' },
  { code: 'tg', name: 'Tajik', native: 'Тоҷикӣ' },
  { code: 'zgh', name: 'Tamazight', native: 'ⵜⴰⵎⴰⵣⵉⵖⵜ' },
  { code: 'ta', name: 'Tamil', native: 'தமிழ்' },
  { code: 'tt', name: 'Tatar', native: 'Татарча' },
  { code: 'te', name: 'Telugu', native: 'తెలుగు' },
  { code: 'tet', name: 'Tetum', native: 'Tetun' },
  { code: 'th', name: 'Thai', native: 'ไทย' },
  { code: 'bo', name: 'Tibetan', native: 'བོད་སྐད་' },
  { code: 'ti', name: 'Tigrinya', native: 'ትግርኛ' },
  { code: 'to', name: 'Tongan', native: 'Lea faka-Tonga' },
  { code: 'ts', name: 'Tsonga', native: 'Xitsonga' },
  { code: 'tr', name: 'Turkish', native: 'Türkçe' },
  { code: 'tk', name: 'Turkmen', native: 'Türkmençe' },
  { code: 'tw', name: 'Twi', native: 'Twi' },
  { code: 'uk', name: 'Ukrainian', native: 'Українська' },
  { code: 'ur', name: 'Urdu', native: 'اردو', rtl: true },
  { code: 'ug', name: 'Uyghur', native: 'ئۇيغۇرچە', rtl: true },
  { code: 'uz', name: 'Uzbek', native: 'Oʻzbekcha' },
  { code: 'vi', name: 'Vietnamese', native: 'Tiếng Việt' },
  { code: 'cy', name: 'Welsh', native: 'Cymraeg' },
  { code: 'wo', name: 'Wolof', native: 'Wolof' },
  { code: 'xh', name: 'Xhosa', native: 'isiXhosa' },
  { code: 'yi', name: 'Yiddish', native: 'ייִדיש', rtl: true },
  { code: 'yo', name: 'Yoruba', native: 'Yorùbá' },
  { code: 'zu', name: 'Zulu', native: 'isiZulu' },
];

export function languageByCode(code: string): Language | null {
  for (const l of LANGUAGES) if (l.code === code) return l;
  return null;
}

export function languageByName(name: string): Language | null {
  for (const l of LANGUAGES) if (l.name === name) return l;
  return null;
}

/** Lower case without accents, so "espanol" finds Español. */
const plain = (text: string): string => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/**
 * Languages found by name, own name or code. The one with exactly that code comes first, then names that begin with the text,
 * then the rest, each in list order. An empty filter returns all.
 */
export function filterLanguages(filter: string): Language[] {
  const q = plain(filter.trim());
  if (q === '') return LANGUAGES.slice();
  const rank = (l: Language): number => {
    if (l.code.toLowerCase() === q) return 0;
    if (plain(l.name).indexOf(q) === 0 || plain(l.native).indexOf(q) === 0) return 1;
    return plain(l.name).indexOf(q) !== -1 || plain(l.native).indexOf(q) !== -1 ? 2 : 3;
  };
  const out: Language[] = [];
  for (const wanted of [0, 1, 2]) for (const l of LANGUAGES) if (rank(l) === wanted) out.push(l);
  return out;
}

/** Keep only codes that exist, in list order, without repeats. Guards against stale stored choices. */
export function cleanCodes(codes: ReadonlyArray<string>): string[] {
  return LANGUAGES.filter((l) => codes.indexOf(l.code) !== -1).map((l) => l.code);
}

const RECENT = 8;

/** The recent list after a run with these languages: newest first, without repeats, kept short. */
export function addRecent(recent: ReadonlyArray<string>, used: ReadonlyArray<string>): string[] {
  return used.concat(recent.filter((c) => used.indexOf(c) === -1)).slice(0, RECENT);
}
