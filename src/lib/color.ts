/** Relative luminance of a #rrggbb colour (WCAG 2.1). */
const luminance = (hex: string) => {
    const channels = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255);
    const [r, g, b] = channels.map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

export const isHexColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);

/** White or near-black text, whichever reads better on the colour. */
export const textOn = (hex: string) => {
    if (!isHexColor(hex)) return '#ffffff';
    const background = luminance(hex);
    const onWhite = 1.05 / (background + 0.05);
    const onDark = (background + 0.05) / 0.0625; // #17251b, the app's text colour
    return onWhite >= onDark ? '#ffffff' : '#17251b';
};
