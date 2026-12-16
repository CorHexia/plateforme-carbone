import { useEffect, useState, type ChangeEvent, type ReactNode } from 'react';
import { InputAdornment, TextField, type SxProps, type Theme } from '@mui/material';
import { FieldTitle, InputHelperText, useInput, useLocaleState, type Validator } from 'react-admin';

type Props = {
    source: string;
    label?: string | false;
    helperText?: string | false;
    validate?: Validator | Validator[];
    defaultValue?: number | null;
    /** Whole numbers only (head counts, years). */
    integer?: boolean;
    /** Allows a minus sign (longitude, temperatures). */
    allowNegative?: boolean;
    /** Shown at the end of the field: "ha", "°C", "kg N". */
    unit?: ReactNode;
    placeholder?: string;
    disabled?: boolean;
    autoFocus?: boolean;
    className?: string;
    sx?: SxProps<Theme>;
};

const SPACES = /[\s  ]/g;

/** "1 250,5" or "1250.5" → 1250.5; an empty field (or a lone "-" or ",") is null. */
export const parseDecimal = (text: string): number | null => {
    const cleaned = text.replace(SPACES, '').replace(',', '.');
    if (cleaned === '' || cleaned === '-' || cleaned === '.' || cleaned === '-.') return null;
    const value = Number(cleaned);
    return Number.isFinite(value) ? value : null;
};

const asNumber = (value: unknown): number | null => {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
};

/**
 * A number typed as text. Native number fields fight the user: in French the
 * comma is refused or resets the field, a cleared field snaps back to 0, the
 * scroll wheel changes the value. Here the text is kept as typed (comma or
 * point), the form receives a number, and an empty field is null.
 */
export const DecimalInput = ({
    source,
    label,
    helperText,
    validate,
    defaultValue,
    integer = false,
    allowNegative = false,
    unit,
    placeholder,
    disabled,
    autoFocus,
    className,
    sx,
}: Props) => {
    const [locale] = useLocaleState();
    const separator = locale === 'en' ? '.' : ',';
    const { field, fieldState, id, isRequired } = useInput({ source, validate, defaultValue });

    const toText = (value: unknown) => {
        const number = asNumber(value);
        return number === null ? '' : String(number).replace('.', separator);
    };
    const [text, setText] = useState(() => toText(field.value));

    // Follow changes made outside the field (form reset, another record) and
    // the language: the separator changes with it.
    useEffect(() => {
        if (parseDecimal(text) !== asNumber(field.value)) setText(toText(field.value));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [field.value]);
    useEffect(() => {
        setText(toText(field.value));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [separator]);

    const allowed = integer
        ? allowNegative ? /^-?\d*$/ : /^\d*$/
        : allowNegative ? /^-?\d*([.,]\d*)?$/ : /^\d*([.,]\d*)?$/;

    const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
        const raw = event.target.value.replace(SPACES, '');
        if (!allowed.test(raw)) return; // the keystroke is ignored, the text stays
        setText(raw);
        field.onChange(parseDecimal(raw));
    };

    const handleBlur = () => {
        setText(toText(parseDecimal(text))); // "12," becomes "12"
        field.onBlur();
    };

    const { invalid, error } = fieldState;
    return (
        <TextField
            id={id}
            name={field.name}
            inputRef={field.ref}
            value={text}
            onChange={handleChange}
            onBlur={handleBlur}
            disabled={disabled}
            autoFocus={autoFocus}
            placeholder={placeholder}
            className={`ra-input ra-input-${source}${className ? ` ${className}` : ''}`}
            sx={sx}
            label={label === false ? undefined : <FieldTitle label={label} source={source} isRequired={isRequired} />}
            error={invalid}
            helperText={helperText !== false || invalid ? <InputHelperText error={error?.message} helperText={helperText} /> : null}
            slotProps={{
                htmlInput: { inputMode: integer ? 'numeric' : 'decimal', autoComplete: 'off' },
                input: unit ? { endAdornment: <InputAdornment position="end">{unit}</InputAdornment> } : undefined,
                // A label resting inside an empty field would run into the unit: keep it on the border.
                inputLabel: unit ? { shrink: true } : undefined,
            }}
        />
    );
};
