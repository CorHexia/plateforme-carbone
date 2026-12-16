// Provinces and territories of Canada, states of the United States: suggested
// by the address fields and recognized however they are typed ("qc", "quebec").
// Other countries' regions are typed freely. Postal codes are checked and
// tidied for Canada, the United States and France.
import { intlLocale } from '../lib/format';
import { matchRank, searchKey } from './match';

export type Region = { code: string; fr: string; en: string };

const region = (code: string, fr: string, en = fr): Region => ({ code, fr, en });

const CANADA = [
    region('AB', 'Alberta'),
    region('BC', 'Colombie-Britannique', 'British Columbia'),
    region('PE', 'Île-du-Prince-Édouard', 'Prince Edward Island'),
    region('MB', 'Manitoba'),
    region('NB', 'Nouveau-Brunswick', 'New Brunswick'),
    region('NS', 'Nouvelle-Écosse', 'Nova Scotia'),
    region('NU', 'Nunavut'),
    region('ON', 'Ontario'),
    region('QC', 'Québec', 'Quebec'),
    region('SK', 'Saskatchewan'),
    region('NL', 'Terre-Neuve-et-Labrador', 'Newfoundland and Labrador'),
    region('NT', 'Territoires du Nord-Ouest', 'Northwest Territories'),
    region('YT', 'Yukon'),
];

const UNITED_STATES = [
    region('AL', 'Alabama'), region('AK', 'Alaska'), region('AZ', 'Arizona'), region('AR', 'Arkansas'),
    region('CA', 'Californie', 'California'), region('NC', 'Caroline du Nord', 'North Carolina'),
    region('SC', 'Caroline du Sud', 'South Carolina'), region('CO', 'Colorado'), region('CT', 'Connecticut'),
    region('ND', 'Dakota du Nord', 'North Dakota'), region('SD', 'Dakota du Sud', 'South Dakota'), region('DE', 'Delaware'),
    region('DC', 'District de Columbia', 'District of Columbia'), region('FL', 'Floride', 'Florida'),
    region('GA', 'Géorgie', 'Georgia'), region('HI', 'Hawaï', 'Hawaii'), region('ID', 'Idaho'), region('IL', 'Illinois'),
    region('IN', 'Indiana'), region('IA', 'Iowa'), region('KS', 'Kansas'), region('KY', 'Kentucky'),
    region('LA', 'Louisiane', 'Louisiana'), region('ME', 'Maine'), region('MD', 'Maryland'), region('MA', 'Massachusetts'),
    region('MI', 'Michigan'), region('MN', 'Minnesota'), region('MS', 'Mississippi'), region('MO', 'Missouri'),
    region('MT', 'Montana'), region('NE', 'Nebraska'), region('NV', 'Nevada'), region('NH', 'New Hampshire'),
    region('NJ', 'New Jersey'), region('NY', 'New York'), region('NM', 'Nouveau-Mexique', 'New Mexico'), region('OH', 'Ohio'),
    region('OK', 'Oklahoma'), region('OR', 'Oregon'), region('PA', 'Pennsylvanie', 'Pennsylvania'),
    region('RI', 'Rhode Island'), region('TN', 'Tennessee'), region('TX', 'Texas'), region('UT', 'Utah'),
    region('VT', 'Vermont'), region('VA', 'Virginie', 'Virginia'), region('WV', 'Virginie-Occidentale', 'West Virginia'),
    region('WA', 'Washington'), region('WI', 'Wisconsin'), region('WY', 'Wyoming'),
];

const REGIONS: Record<string, Region[]> = { CA: CANADA, US: UNITED_STATES };

export const regionName = (item: Region, locale: string) => (locale === 'en' ? item.en : item.fr);

/** The country's provinces or states in alphabetical order; none for the other countries. */
export const regionsOf = (country: string | null | undefined, locale: string): Region[] => {
    const list = country ? REGIONS[country] : undefined;
    if (!list) return [];
    const collator = new Intl.Collator(intlLocale(locale));
    return [...list].sort((a, b) => collator.compare(regionName(a, locale), regionName(b, locale)));
};

const regionKeys = (item: Region) => [searchKey(item.fr), searchKey(item.en)];

/** The province or state named (in either language) or abbreviated by `text`. */
export const findRegion = (country: string | null | undefined, text: string | null | undefined): Region | undefined => {
    const typed = searchKey(text ?? '');
    if (!typed || !country) return undefined;
    return REGIONS[country]?.find((item) => item.code.toLowerCase() === typed || regionKeys(item).includes(typed));
};

/** The regions matching what was typed (name or code), best matches first. */
export const filterRegions = (regions: Region[], query: string): Region[] => {
    const typed = searchKey(query);
    if (!typed) return regions;
    const rank = (item: Region) => {
        if (item.code.toLowerCase() === typed) return 0;
        const ranks = regionKeys(item)
            .map((key) => matchRank(key, typed))
            .filter((value) => value >= 0);
        return ranks.length ? Math.min(...ranks) : -1;
    };
    return regions
        .map((item, index) => ({ item, index, rank: rank(item) }))
        .filter((entry) => entry.rank >= 0)
        .sort((a, b) => a.rank - b.rank || a.index - b.index)
        .map((entry) => entry.item);
};

// Letters D, F, I, O, Q and U are never used; W and Z never come first.
const CANADIAN_POSTAL_CODE = /^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z] ?\d[ABCEGHJ-NPRSTV-Z]\d$/;

const POSTAL_CODES: Record<string, { pattern: RegExp; example: string }> = {
    CA: { pattern: CANADIAN_POSTAL_CODE, example: 'J2R 1B5' },
    US: { pattern: /^\d{5}(-\d{4})?$/, example: '05401' },
    FR: { pattern: /^\d{5}$/, example: '75008' },
};

/** Upper case, single spaces; Canadian codes as "A1A 1A1" ("j2r1b5" → "J2R 1B5"). */
export const tidyPostalCode = (country: string | null | undefined, value: string) => {
    const text = value.trim().replace(/\s+/g, ' ').toUpperCase();
    const compact = text.replace(/ /g, '');
    return country === 'CA' && compact.length === 6 ? `${compact.slice(0, 3)} ${compact.slice(3)}` : text;
};

/** An example of the country's format when `value` does not follow it; undefined when it does (or is unchecked). */
export const postalCodeMismatch = (country: string | null | undefined, value: string): string | undefined => {
    const format = country ? POSTAL_CODES[country] : undefined;
    return format && !format.pattern.test(tidyPostalCode(country, value)) ? format.example : undefined;
};

// The first letter of a Canadian postal code is the province's (X: Nunavut for X0A–X0C, else the Northwest Territories).
const POSTAL_PROVINCES: Record<string, string> = {
    A: 'NL', B: 'NS', C: 'PE', E: 'NB', G: 'QC', H: 'QC', J: 'QC', K: 'ON', L: 'ON', M: 'ON', N: 'ON', P: 'ON',
    R: 'MB', S: 'SK', T: 'AB', V: 'BC', Y: 'YT',
};

/** The province of a well-formed Canadian postal code. */
export const provinceOfPostalCode = (value: string): Region | undefined => {
    const code = tidyPostalCode('CA', value);
    if (!CANADIAN_POSTAL_CODE.test(code)) return undefined;
    const province = code[0] === 'X' ? (/^X0[ABC]/.test(code) ? 'NU' : 'NT') : POSTAL_PROVINCES[code[0]];
    return CANADA.find((item) => item.code === province);
};
