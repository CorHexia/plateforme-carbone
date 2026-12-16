import { useEffect, useState, type ReactNode } from 'react';
import { InputAdornment, TextField, type SxProps, type Theme } from '@mui/material';
import { useLocaleState } from 'react-admin';
import { parseDecimal } from './DecimalInput';

type Props = {
    value: number | null;
    onChange: (value: number | null) => void;
    label?: ReactNode;
    unit?: ReactNode;
    integer?: boolean;
    allowNegative?: boolean;
    helperText?: ReactNode;
    size?: 'small' | 'medium';
    sx?: SxProps<Theme>;
};

const SPACES = /[\s  ]/g;

/** The same typing rules as DecimalInput, outside a react-admin form. */
export const NumberTextField = ({ value, onChange, label, unit, integer = false, allowNegative = false, helperText, size, sx }: Props) => {
    const [locale] = useLocaleState();
    const separator = locale === 'en' ? '.' : ',';
    const toText = (number: number | null) => (number === null ? '' : String(number).replace('.', separator));
    const [text, setText] = useState(() => toText(value));

    useEffect(() => {
        if (parseDecimal(text) !== value) setText(toText(value));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [value, separator]);

    const allowed = integer ? (allowNegative ? /^-?\d*$/ : /^\d*$/) : allowNegative ? /^-?\d*([.,]\d*)?$/ : /^\d*([.,]\d*)?$/;

    return (
        <TextField
            value={text}
            label={label}
            size={size}
            sx={sx}
            helperText={helperText}
            onChange={(event) => {
                const raw = event.target.value.replace(SPACES, '');
                if (!allowed.test(raw)) return;
                setText(raw);
                onChange(parseDecimal(raw));
            }}
            onBlur={() => setText(toText(parseDecimal(text)))}
            slotProps={{
                htmlInput: { inputMode: integer ? 'numeric' : 'decimal', autoComplete: 'off' },
                input: unit ? { endAdornment: <InputAdornment position="end">{unit}</InputAdornment> } : undefined,
                // A label resting inside the field would run into the unit: keep it on the border.
                inputLabel: unit ? { shrink: true } : undefined,
            }}
        />
    );
};
