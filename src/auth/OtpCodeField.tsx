import { useState, type ChangeEvent, type FocusEvent, type Ref, type SyntheticEvent } from 'react';
import { Box, keyframes } from '@mui/material';
import { COMPACT_SEL } from '../compact/compactSx';
import { tint, tokens } from '../theme';

export const OTP_LENGTH = 6;

const blink = keyframes`
    50% { opacity: 0; }
`;

const SIZES = {
    large: { width: '3.2rem', narrow: '2.8rem', height: '3.7rem', fontSize: '1.5rem', radius: '12px' },
    small: { width: '2.8rem', narrow: '2.4rem', height: '3rem', fontSize: '1.2rem', radius: '8px' },
};

type OtpCodeFieldProps = {
    value: string;
    onChange: (code: string) => void;
    label: string;
    /** Keeps focus (and the phone keyboard) but ignores edits. */
    busy?: boolean;
    inputRef?: Ref<HTMLInputElement>;
    size?: keyof typeof SIZES;
};

// One real input laid over six painted boxes. A focus jump
// per digit makes iOS reset the keyboard to letters after every digit, or close it.
export const OtpCodeField = ({ value, onChange, label, busy = false, inputRef, size = 'large' }: OtpCodeFieldProps) => {
    const [focused, setFocused] = useState(false);
    const s = SIZES[size];
    const active = Math.min(value.length, OTP_LENGTH - 1);

    const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
        if (busy) return;
        const digits = event.target.value.replace(/\D/g, '');
        // A whole code pasted or autofilled over a partial one replaces it.
        onChange(digits.length - value.length >= OTP_LENGTH ? digits.slice(-OTP_LENGTH) : digits.slice(0, OTP_LENGTH));
    };

    // The boxes fill left to right, so the caret always stays at the end.
    const caretToEnd = (element: HTMLInputElement) => {
        const end = element.value.length;
        if (element.selectionStart !== end || element.selectionEnd !== end) element.setSelectionRange(end, end);
    };

    return (
        <Box sx={{ position: 'relative', display: 'flex', gap: 1, opacity: busy ? 0.6 : 1, transition: 'opacity 0.2s' }}>
            {Array.from({ length: OTP_LENGTH }, (_, index) => {
                const current = focused && index === active;
                return (
                    <Box
                        key={index}
                        aria-hidden
                        sx={{
                            width: s.width,
                            height: s.height,
                            [COMPACT_SEL]: { width: s.narrow },
                            // Narrower where six boxes do not fit (a 320 px phone): never past the edge.
                            flexShrink: 1,
                            minWidth: 0,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            borderRadius: s.radius,
                            fontSize: s.fontSize,
                            fontWeight: 800,
                            fontVariantNumeric: 'tabular-nums',
                            color: 'text.primary',
                            bgcolor: current ? tokens.paper : tokens.surfaceSunken,
                            border: '1px solid',
                            borderColor: current ? 'primary.main' : tokens.border,
                            boxShadow: current ? `0 4px 12px ${tint(tokens.primary, 14)}` : 'none',
                            transition: 'all 0.2s',
                        }}
                    >
                        {value[index] ??
                            (current && (
                                <Box
                                    component="span"
                                    sx={{ width: '2px', height: '1.2em', bgcolor: 'primary.main', animation: `${blink} 1s step-end infinite` }}
                                />
                            ))}
                    </Box>
                );
            })}
            <Box
                component="input"
                ref={inputRef}
                value={value}
                onChange={handleChange}
                onFocus={(event: FocusEvent<HTMLInputElement>) => {
                    setFocused(true);
                    caretToEnd(event.currentTarget);
                }}
                onBlur={() => setFocused(false)}
                onSelect={(event: SyntheticEvent<HTMLInputElement>) => caretToEnd(event.currentTarget)}
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="one-time-code"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                aria-label={label}
                sx={{
                    position: 'absolute',
                    inset: 0,
                    width: '100%',
                    height: '100%',
                    m: 0,
                    p: 0,
                    border: 0,
                    outline: 0,
                    background: 'transparent',
                    // Invisible but not opacity 0: iOS hides the long-press Paste menu on fully transparent inputs.
                    color: 'transparent',
                    caretColor: 'transparent',
                    // Under 16px, iOS Safari zooms the page on focus.
                    fontSize: '16px',
                    cursor: 'text',
                    '&::selection': { background: 'transparent' },
                    '&:-webkit-autofill': { opacity: 0 },
                    '&:autofill': { opacity: 0 },
                }}
            />
        </Box>
    );
};
