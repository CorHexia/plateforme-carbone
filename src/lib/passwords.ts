// Temporary passwords an admin can read out or text to a colleague: two farm
// words around eight digits, in two groups, e.g. "Grange-4821-7365-Verger".
// 32 × 10 000 × 10 000 × 32 ≈ 10^11 combinations (about 37 bits): still weak
// for a lasting password, enough for one that opens nothing but the screen
// where the colleague chooses their own, and that stops working after three
// days (migration 20261130140300).

const WORDS = [
    'Prairie', 'Grange', 'Silo', 'Verger', 'Sillon', 'Recolte', 'Tracteur', 'Paturage',
    'Boise', 'Ruisseau', 'Semence', 'Fourrage', 'Etable', 'Moisson', 'Erable', 'Luzerne',
    'Avoine', 'Orge', 'Canola', 'Soya', 'Mais', 'Trefle', 'Rucher', 'Bergerie',
    'Laiterie', 'Jachere', 'Rigole', 'Cloture', 'Fenil', 'Charrue', 'Herse', 'Javelle',
];

/** A whole number from 0 to size - 1, each as likely as the others (a plain remainder leans to the low ones). */
const randomIndex = (size: number) => {
    const limit = Math.floor(0x1_0000_0000 / size) * size;
    const values = new Uint32Array(1);
    do {
        crypto.getRandomValues(values);
    } while (values[0] >= limit);
    return values[0] % size;
};

const fourDigits = () => String(randomIndex(10_000)).padStart(4, '0');

export const generateTemporaryPassword = () =>
    `${WORDS[randomIndex(WORDS.length)]}-${fourDigits()}-${fourDigits()}-${WORDS[randomIndex(WORDS.length)]}`;

/** A password someone chooses for themselves. */
export const MIN_PASSWORD_LENGTH = 10;

/** A temporary password, generated or typed by an admin: the database refuses a shorter one. */
export const MIN_TEMPORARY_PASSWORD_LENGTH = 14;
