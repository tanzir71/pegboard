// Target languages for Translate. The name is what the model is asked for and what the duplicate frame is called.

export interface Language {
  /** BCP 47 tag. */
  code: string;
  name: string;
  /** True for scripts written right to left. */
  rtl?: boolean;
}

export const LANGUAGES: ReadonlyArray<Language> = [
  { code: 'ar', name: 'Arabic', rtl: true },
  { code: 'bn', name: 'Bengali' },
  { code: 'bg', name: 'Bulgarian' },
  { code: 'ca', name: 'Catalan' },
  { code: 'zh-Hans', name: 'Chinese (Simplified)' },
  { code: 'zh-Hant', name: 'Chinese (Traditional)' },
  { code: 'hr', name: 'Croatian' },
  { code: 'cs', name: 'Czech' },
  { code: 'da', name: 'Danish' },
  { code: 'nl', name: 'Dutch' },
  { code: 'en-GB', name: 'English (UK)' },
  { code: 'en-US', name: 'English (US)' },
  { code: 'et', name: 'Estonian' },
  { code: 'fil', name: 'Filipino' },
  { code: 'fi', name: 'Finnish' },
  { code: 'fr', name: 'French' },
  { code: 'fr-CA', name: 'French (Canada)' },
  { code: 'de', name: 'German' },
  { code: 'el', name: 'Greek' },
  { code: 'he', name: 'Hebrew', rtl: true },
  { code: 'hi', name: 'Hindi' },
  { code: 'hu', name: 'Hungarian' },
  { code: 'id', name: 'Indonesian' },
  { code: 'it', name: 'Italian' },
  { code: 'ja', name: 'Japanese' },
  { code: 'ko', name: 'Korean' },
  { code: 'lv', name: 'Latvian' },
  { code: 'lt', name: 'Lithuanian' },
  { code: 'ms', name: 'Malay' },
  { code: 'nb', name: 'Norwegian' },
  { code: 'fa', name: 'Persian', rtl: true },
  { code: 'pl', name: 'Polish' },
  { code: 'pt-BR', name: 'Portuguese (Brazil)' },
  { code: 'pt-PT', name: 'Portuguese (Portugal)' },
  { code: 'ro', name: 'Romanian' },
  { code: 'ru', name: 'Russian' },
  { code: 'sr', name: 'Serbian' },
  { code: 'sk', name: 'Slovak' },
  { code: 'sl', name: 'Slovenian' },
  { code: 'es', name: 'Spanish' },
  { code: 'es-419', name: 'Spanish (Latin America)' },
  { code: 'sw', name: 'Swahili' },
  { code: 'sv', name: 'Swedish' },
  { code: 'th', name: 'Thai' },
  { code: 'tr', name: 'Turkish' },
  { code: 'uk', name: 'Ukrainian' },
  { code: 'ur', name: 'Urdu', rtl: true },
  { code: 'vi', name: 'Vietnamese' },
];

export function languageByCode(code: string): Language | null {
  for (const l of LANGUAGES) if (l.code === code) return l;
  return null;
}

/** Languages whose name or code contains the filter text, in list order. An empty filter returns all. */
export function filterLanguages(filter: string): Language[] {
  const q = filter.trim().toLowerCase();
  return LANGUAGES.filter((l) => q === '' || l.name.toLowerCase().indexOf(q) !== -1 || l.code.toLowerCase() === q);
}

/** Keep only codes that exist, in list order, without repeats. Guards against stale stored choices. */
export function cleanCodes(codes: ReadonlyArray<string>): string[] {
  return LANGUAGES.filter((l) => codes.indexOf(l.code) !== -1).map((l) => l.code);
}
