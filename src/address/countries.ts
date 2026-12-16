// Every country, named in the app's language by the browser (Intl.DisplayNames):
// no list of names to translate or keep up to date.
import { intlLocale } from '../lib/format';
import { matchRank, searchKey } from './match';

// ISO 3166-1 alpha-2, plus XK (Kosovo, in common use).
export const COUNTRY_CODES = (
    'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ ' +
    'CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR ' +
    'GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO ' +
    'JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR ' +
    'MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO ' +
    'RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV ' +
    'TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW'
).split(' ');

/** First in the list, in this order: the program is Canadian. */
export const PINNED_COUNTRIES = ['CA', 'US', 'FR'];

const displayNames = new Map<string, Intl.DisplayNames>();

/** "US" → "États-Unis" in French, "United States" in English; an unknown code stays as is. */
export const countryName = (code: string | null | undefined, locale: string): string => {
    if (!code) return '';
    const tag = intlLocale(locale);
    let names = displayNames.get(tag);
    if (!names) {
        names = new Intl.DisplayNames([tag], { type: 'region' });
        displayNames.set(tag, names);
    }
    try {
        const name = names.of(code) ?? code;
        return name.charAt(0).toLocaleUpperCase(tag) + name.slice(1); // "la Réunion" → "La Réunion"
    } catch {
        return code;
    }
};

/** The pinned countries, then the others in alphabetical order; a code outside the list (old data) is kept. */
export const countryCodes = (locale: string, current?: string | null): string[] => {
    const collator = new Intl.Collator(intlLocale(locale));
    const others = COUNTRY_CODES.filter((code) => !PINNED_COUNTRIES.includes(code));
    if (current && !COUNTRY_CODES.includes(current)) others.push(current);
    return [...PINNED_COUNTRIES, ...others.sort((a, b) => collator.compare(countryName(a, locale), countryName(b, locale)))];
};

// The names in both languages, compared as search keys: "etats", "united"
// and "us" all find États-Unis.
const keyCache = new Map<string, string[]>();
const countryKeys = (code: string) => {
    let keys = keyCache.get(code);
    if (!keys) {
        keys = [searchKey(countryName(code, 'fr')), searchKey(countryName(code, 'en'))];
        keyCache.set(code, keys);
    }
    return keys;
};

const countryRank = (code: string, typed: string) => {
    if (code.toLowerCase() === typed) return 0;
    const ranks = countryKeys(code)
        .map((key) => matchRank(key, typed))
        .filter((rank) => rank >= 0);
    return ranks.length ? Math.min(...ranks) : -1;
};

/**
 * The countries matching what was typed: the pinned ones that match stay on
 * top (under them runs the list's separator), then the best matches.
 */
export const filterCountries = (codes: string[], query: string): string[] => {
    const typed = searchKey(query);
    if (!typed) return codes;
    const pinned = (code: string) => (PINNED_COUNTRIES.includes(code) ? 0 : 1);
    return codes
        .map((code, index) => ({ code, index, rank: countryRank(code, typed) }))
        .filter((item) => item.rank >= 0)
        .sort((a, b) => pinned(a.code) - pinned(b.code) || a.rank - b.rank || a.index - b.index)
        .map((item) => item.code);
};

/** "CA" → 🇨🇦 (two regional indicator letters). */
export const flagEmoji = (code: string) =>
    /^[A-Z]{2}$/.test(code) ? String.fromCodePoint(...Array.from(code, (letter) => 0x1f1e6 + letter.charCodeAt(0) - 65)) : '';

let flagsDrawn: boolean | undefined;

/** Windows has no flag emoji (it draws two grey letters): flags are left out there. */
export const canShowFlags = () => {
    if (flagsDrawn !== undefined) return flagsDrawn;
    flagsDrawn = false;
    const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    if (!context) return flagsDrawn;
    context.canvas.width = context.canvas.height = 20;
    context.font = '16px sans-serif';
    context.textBaseline = 'top';
    context.fillText(flagEmoji('CA'), 0, 0);
    const pixels = context.getImageData(0, 0, 20, 20).data;
    for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] > 0 && (pixels[i] !== pixels[i + 1] || pixels[i + 1] !== pixels[i + 2])) {
            flagsDrawn = true; // a coloured pixel: a real flag
            break;
        }
    }
    return flagsDrawn;
};
