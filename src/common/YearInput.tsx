import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode, type Ref } from 'react';
import { Box, ButtonBase, IconButton, InputAdornment, Popover, TextField, type SxProps, type Theme } from '@mui/material';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import CloseIcon from '@mui/icons-material/Close';
import { FieldTitle, InputHelperText, useInput, useTranslate, type Validator } from 'react-admin';
import { tint, tokens } from '../theme';

/** The years offered, shared by YearPicker and YearInput. */
type YearWindow = {
    /** First year offered (default: twenty years ago). */
    from?: number;
    /** Last year offered (default: twenty years from now). */
    to?: number;
    /** Years offered on top of the window, e.g. a long practice's last years. */
    include?: number[];
    /** What an empty field means ("Dès le début du projet"), shown in it; the label then stays on the border. */
    placeholder?: string;
    disabled?: boolean;
    className?: string;
    sx?: SxProps<Theme>;
};

export type YearPickerProps = YearWindow & {
    value: number | null;
    onChange: (year: number | null) => void;
    onBlur?: () => void;
    label?: ReactNode;
    helperText?: ReactNode;
    error?: boolean;
    /** Required: no cross to empty it. */
    required?: boolean;
    id?: string;
    name?: string;
    inputRef?: Ref<HTMLInputElement>;
};

type Props = YearWindow & {
    source: string;
    label?: string | false;
    helperText?: string | false;
    validate?: Validator | Validator[];
};

/** How far the default window reaches on each side of this year. */
const SPAN = 20;
/** Years per row: rows start on a multiple of five (2010–2014, 2015–2019…). */
const COLUMNS = 5;
const TILE = { width: 56, height: 32, gap: 4 };
/** Six rows and a half show, so the cut row says the grid scrolls. */
const GRID_HEIGHT = 6.5 * (TILE.height + TILE.gap);

const asYear = (value: unknown): number | null => {
    if (value === null || value === undefined || value === '') return null;
    const year = Number(value);
    return Number.isInteger(year) ? year : null;
};

/**
 * The years a field offers, in order: the window, the extra years, and the
 * saved one even when it falls outside them, so an old record still shows.
 */
export const yearChoices = (from: number, to: number, include: number[] = [], value: number | null = null): number[] => {
    const years = new Set<number>(include);
    for (let year = from; year <= to; year++) years.add(year);
    if (value !== null) years.add(value);
    return [...years].sort((a, b) => a - b);
};

/** The years in rows of five, each year in its column (2012 under 2017); empty cells are null. */
export const yearRows = (years: number[]): (number | null)[][] => {
    const rows = new Map<number, (number | null)[]>();
    for (const year of years) {
        const key = Math.floor(year / COLUMNS);
        const row = rows.get(key) ?? Array<number | null>(COLUMNS).fill(null);
        row[year - key * COLUMNS] = year;
        rows.set(key, row);
    }
    return [...rows.entries()].sort(([a], [b]) => a - b).map(([, row]) => row);
};

const tileOf = (grid: HTMLElement | null, year: number) => grid?.querySelector<HTMLElement>(`[data-year="${year}"]`) ?? null;

/** The open grid of years: opens on `start`, arrows move, digits jump ("2031"), Enter picks. */
const YearGrid = ({ id, years, value, start, thisYear, onPick }: { id: string; years: number[]; value: number | null; start: number; thisYear: number; onPick: (year: number) => void }) => {
    const gridRef = useRef<HTMLDivElement>(null);
    const typed = useRef({ text: '', at: 0 });

    // Focus the year it opens on, its row in the middle. Runs before the
    // popover's focus trap, which then leaves the focus where it is.
    useEffect(() => {
        const grid = gridRef.current;
        const tile = tileOf(grid, start);
        if (!grid || !tile) return;
        tile.focus({ preventScroll: true });
        grid.scrollTop = tile.offsetTop - (grid.clientHeight - tile.offsetHeight) / 2;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const moveTo = (year: number | undefined) => {
        const tile = year === undefined ? null : tileOf(gridRef.current, year);
        if (!tile) return;
        tile.focus({ preventScroll: true });
        tile.scrollIntoView({ block: 'nearest' });
    };

    const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const current = Number((document.activeElement as HTMLElement | null)?.dataset.year);
        const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -COLUMNS, ArrowDown: COLUMNS }[event.key];
        if (step !== undefined) {
            event.preventDefault();
            if (Number.isInteger(current)) moveTo(years.find((year) => year === current + step));
        } else if (event.key === 'Home' || event.key === 'End') {
            event.preventDefault();
            moveTo(event.key === 'Home' ? years[0] : years[years.length - 1]);
        } else if (/^\d$/.test(event.key)) {
            const now = Date.now();
            const text = (now - typed.current.at < 1000 ? typed.current.text : '') + event.key;
            typed.current = { text, at: now };
            moveTo(years.find((year) => String(year).startsWith(text)));
        }
    };

    return (
        <Box
            ref={gridRef}
            id={id}
            role="listbox"
            onKeyDown={handleKeyDown}
            sx={{
                position: 'relative', // the tiles' offsetTop is measured from here
                display: 'grid',
                gridTemplateColumns: `repeat(${COLUMNS}, ${TILE.width}px)`,
                gap: `${TILE.gap}px`,
                maxHeight: GRID_HEIGHT,
                overflowY: 'auto',
                p: 1,
            }}
        >
            {yearRows(years).flatMap((row) =>
                row.map((year, column) => {
                    if (year === null) return <Box key={`empty-${row.find((cell) => cell !== null)}-${column}`} />;
                    const selected = year === value;
                    const current = year === thisYear;
                    return (
                        <ButtonBase
                            key={year}
                            data-year={year}
                            role="option"
                            aria-selected={selected}
                            tabIndex={year === start ? 0 : -1}
                            onClick={() => onPick(year)}
                            sx={{
                                height: TILE.height,
                                borderRadius: `${TILE.height / 2}px`,
                                fontSize: 14.5,
                                fontVariantNumeric: 'tabular-nums',
                                fontWeight: selected || current ? 700 : 500,
                                color: selected ? 'primary.contrastText' : current ? tokens.primary : tokens.text,
                                bgcolor: selected ? 'primary.main' : 'transparent',
                                border: `1px solid ${current && !selected ? tokens.primary : 'transparent'}`,
                                '&:hover': { bgcolor: selected ? 'primary.dark' : tint(tokens.primary, 10) },
                                '&.Mui-focusVisible': { outline: `2px solid ${tokens.primary}`, outlineOffset: 1 },
                            }}
                        >
                            {year}
                        </ButtonBase>
                    );
                }),
            )}
        </Box>
    );
};

/**
 * A year picked from a grid of tiles instead of typed, so "20278" cannot
 * happen. Twenty years back and ahead by default, in rows of five, scrolled
 * to the chosen year (or this one). Gives a number, or null when an optional
 * year is emptied with the cross. Works outside a form (the upload dialog);
 * inside a react-admin form use YearInput.
 */
export const YearPicker = ({
    value,
    onChange,
    onBlur,
    label,
    helperText,
    error,
    required = false,
    id,
    name,
    inputRef,
    from,
    to,
    include,
    placeholder,
    disabled,
    className,
    sx,
}: YearPickerProps) => {
    const translate = useTranslate();
    const autoId = useId();
    const fieldId = id ?? autoId;
    const thisYear = new Date().getFullYear();
    const years = yearChoices(from ?? thisYear - SPAN, to ?? thisYear + SPAN, include, value);
    const start = value ?? (years.includes(thisYear) ? thisYear : years[Math.floor(years.length / 2)]);
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const open = anchor !== null;
    const gridId = `${fieldId}-years`;

    const openFrom = (node: HTMLElement) => {
        if (!disabled) setAnchor(node.closest<HTMLElement>('.MuiInputBase-root') ?? node);
    };
    const close = () => {
        setAnchor(null);
        onBlur?.();
    };
    const pick = (year: number | null) => {
        onChange(year);
        close();
    };

    // Opens on mouse down, like MUI's selects: on an empty field the focus
    // lifts the label, which would pass under the pointer before mouse up
    // and swallow the click.
    const handleMouseDown = (event: MouseEvent<HTMLElement>) => {
        if (event.button !== 0 || (event.target as HTMLElement).closest('button')) return;
        event.preventDefault();
        event.currentTarget.querySelector('input')?.focus(); // where the focus returns when the grid closes
        openFrom(event.currentTarget);
    };
    const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(event.key)) {
            event.preventDefault();
            openFrom(event.currentTarget);
        }
    };
    const handleClear = (event: MouseEvent) => {
        event.stopPropagation();
        pick(null);
    };

    return (
        <>
            <TextField
                id={fieldId}
                name={name}
                inputRef={inputRef}
                value={value ?? ''}
                // The focus is in the grid while it is open: keep the field highlighted, its label up.
                focused={open || undefined}
                disabled={disabled}
                className={className}
                // A long label resting in the field stops before the arrow (and the cross) instead of running under it.
                sx={[{ '& .MuiInputLabel-root:not(.MuiInputLabel-shrink)': { maxWidth: `calc(100% - ${!required && value !== null ? 80 : 56}px)` } }, ...(Array.isArray(sx) ? sx : [sx])]}
                label={label}
                placeholder={placeholder}
                error={error}
                helperText={helperText}
                slotProps={{
                    // With a placeholder the label sits on the border from the start: the placeholder has the field to itself.
                    inputLabel: placeholder ? { shrink: true } : undefined,
                    htmlInput: {
                        readOnly: true,
                        role: 'combobox',
                        'aria-haspopup': 'listbox',
                        'aria-expanded': open,
                        'aria-controls': open ? gridId : undefined,
                        onKeyDown: handleKeyDown,
                        style: { cursor: disabled ? 'default' : 'pointer', caretColor: 'transparent' },
                    },
                    input: {
                        onMouseDown: handleMouseDown,
                        sx: { cursor: disabled ? 'default' : 'pointer' },
                        endAdornment: (
                            <InputAdornment position="end" sx={{ ml: 0, gap: 0.25 }}>
                                {!required && value !== null && !disabled && (
                                    <IconButton size="small" onClick={handleClear} aria-label={translate('ra.action.clear_input_value')} sx={{ p: 0.25 }}>
                                        <CloseIcon sx={{ fontSize: 18 }} />
                                    </IconButton>
                                )}
                                <ArrowDropDownIcon
                                    sx={{
                                        color: disabled ? 'action.disabled' : 'action.active',
                                        mr: -0.75,
                                        pointerEvents: 'none',
                                        transform: open ? 'rotate(180deg)' : 'none',
                                        transition: 'transform 150ms',
                                    }}
                                />
                            </InputAdornment>
                        ),
                    },
                }}
            />
            <Popover
                open={open}
                anchorEl={anchor}
                onClose={close}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
                transformOrigin={{ vertical: 'top', horizontal: 'left' }}
                slotProps={{ paper: { sx: { mt: 0.5, borderRadius: 3 } } }}
            >
                <YearGrid id={gridId} years={years} value={value} start={start} thisYear={thisYear} onPick={pick} />
            </Popover>
        </>
    );
};

/** YearPicker in a react-admin form: the field `source`, its label, hint and validation. */
export const YearInput = ({ source, label, helperText, validate, className, ...rest }: Props) => {
    const { field, fieldState, id, isRequired } = useInput({ source, validate });
    const { invalid, error } = fieldState;
    return (
        <YearPicker
            {...rest}
            id={id}
            name={field.name}
            inputRef={field.ref}
            value={asYear(field.value)}
            onChange={field.onChange}
            onBlur={field.onBlur}
            required={isRequired}
            className={`ra-input ra-input-${source}${className ? ` ${className}` : ''}`}
            label={label === false ? undefined : <FieldTitle label={label} source={source} isRequired={isRequired} />}
            error={invalid}
            helperText={helperText !== false || invalid ? <InputHelperText error={error?.message} helperText={helperText} /> : null}
        />
    );
};
