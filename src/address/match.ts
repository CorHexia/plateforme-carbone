import { fold } from '../search/text';

/**
 * Text as the address suggestions compare it: no accents, case, hyphens or
 * apostrophes, and "St"/"Ste" read as "Saint"/"Sainte".
 * "St-Jean-sur-Richelieu" and "saint jean sur richelieu" give the same key.
 */
export const searchKey = (text: string) =>
    fold(text)
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
        .replace(/\bste\b/g, 'sainte')
        .replace(/\bst\b/g, 'saint');

/** 0 the same, 1 starts with what was typed, 2 a word starts with it, 3 contains it, -1 no match. */
export const matchRank = (key: string, typed: string) => {
    if (key === typed) return 0;
    if (key.startsWith(typed)) return 1;
    if (key.includes(` ${typed}`)) return 2;
    return key.includes(typed) ? 3 : -1;
};
