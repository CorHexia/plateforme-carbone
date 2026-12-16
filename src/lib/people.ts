/** Two letters for an avatar: "Ferme Tremblay inc." → "FT", "marie" → "MA". */
export const initials = (name: string | null | undefined) => {
    const words = (name ?? '').trim().split(/[\s\-–]+/).filter((word) => /\p{L}|\d/u.test(word));
    if (words.length === 0) return '?';
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return (words[0][0] + words[1][0]).toUpperCase();
};

/** Deep tones that keep white initials readable (above 4.5:1). */
const AVATAR_COLORS = ['#2f6b3a', '#2c5f96', '#9a4f1c', '#5845b3', '#22706a', '#a44a2a', '#3f6183', '#8a5a0b'];

/** The same person always gets the same colour. */
export const colorFor = (key: string | number | null | undefined) => {
    const text = String(key ?? '');
    let hash = 0;
    for (let index = 0; index < text.length; index += 1) hash = (hash * 31 + text.charCodeAt(index)) | 0;
    return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
};
