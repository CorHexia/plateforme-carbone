// Accent- and case-insensitive text, the same way public.search_producers()
// reads it, for highlighting matches and filtering on the client.

const LIGATURES: Record<string, string> = { œ: 'oe', æ: 'ae', ß: 'ss' };

const foldChar = (char: string) => {
    const lower = char.toLowerCase();
    return LIGATURES[lower] ?? lower.normalize('NFD').replace(/\p{M}/gu, '');
};

/** "Hélène Bélanger" → "helene belanger". */
export const fold = (text: string) => Array.from(text, foldChar).join('');

/** The words typed, folded: "  Bél  hé " → ["bel", "he"]. */
export const searchWords = (query: string) => fold(query).split(/\s+/).filter(Boolean);

/** True when every word appears in one of the texts. */
export const containsAll = (texts: (string | null | undefined)[], words: string[]) => {
    const haystack = fold(texts.filter(Boolean).join(' '));
    return words.every((word) => haystack.includes(word));
};

export type TextPart = { text: string; match: boolean };

/** Splits `text` into the parts that match one of the words and the rest. */
export const matchParts = (text: string, words: string[]): TextPart[] => {
    const chars = Array.from(text);
    if (words.length === 0 || chars.length === 0) return [{ text, match: false }];

    // A folded character can be longer than the original (œ → oe): remember
    // which original character each folded position comes from.
    let folded = '';
    const source: number[] = [];
    chars.forEach((char, index) => {
        const part = foldChar(char);
        folded += part;
        for (let offset = 0; offset < part.length; offset += 1) source.push(index);
    });

    const marked = new Array<boolean>(chars.length).fill(false);
    for (const word of words) {
        for (let at = folded.indexOf(word); at !== -1; at = folded.indexOf(word, at + 1)) {
            for (let position = at; position < at + word.length; position += 1) marked[source[position]] = true;
        }
    }

    const parts: TextPart[] = [];
    chars.forEach((char, index) => {
        const last = parts[parts.length - 1];
        if (last && last.match === marked[index]) last.text += char;
        else parts.push({ text: char, match: marked[index] });
    });
    return parts;
};
