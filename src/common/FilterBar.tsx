import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
    Autocomplete,
    Badge,
    Box,
    Button,
    Checkbox,
    Chip,
    InputAdornment,
    MenuItem,
    Stack,
    TextField,
    Tooltip,
    Typography,
} from '@mui/material';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import FilterAltOffRoundedIcon from '@mui/icons-material/FilterAltOffRounded';
import SearchIcon from '@mui/icons-material/Search';
import TuneRoundedIcon from '@mui/icons-material/TuneRounded';
import { useListContext, useTranslate, type RaRecord } from 'react-admin';
import { BottomSheet } from '../compact/BottomSheet';
import { COMPACT_SEL } from '../compact/compactSx';
import { useCompact } from '../compact/useCompact';
import { tint, tokens } from '../theme';

// A list's filters, all in sight above it: a search box and pickers on the
// first line, toggles on the second with the count and a reset. On a phone
// (src/compact) everything but the search is in a sheet behind "Filtres".

export const asList = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : value ? [String(value)] : []);

export const filtersActive = (filterValues: Record<string, unknown>) =>
    Object.values(filterValues).some((value) => value !== undefined && value !== '' && !(Array.isArray(value) && value.length === 0));

/** One value of a column to show or hide: its colour's dot (if it has one), a tick once picked. */
export const ToggleChip = ({ label, color = tokens.primary, dot = true, on, onClick }: { label: string; color?: string; dot?: boolean; on: boolean; onClick: () => void }) => (
    <Chip
        onClick={onClick}
        aria-pressed={on}
        label={
            <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
                {on ? (
                    <CheckRoundedIcon sx={{ fontSize: 16, color }} />
                ) : (
                    dot && <Box component="span" aria-hidden sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: color }} />
                )}
                {label}
            </Box>
        }
        sx={{
            bgcolor: on ? tint(color, 12) : tokens.paper,
            border: `1px solid ${on ? color : tokens.border}`,
            color: 'text.primary',
            '&:hover': { bgcolor: tint(color, on ? 18 : 7) },
        }}
    />
);

/** Several toggles that pick values of one column (the provider turns a list into `in`). */
export const ToggleChips = <T extends string>({
    column,
    values,
    label,
    color,
    dot,
}: {
    column: string;
    values: readonly T[];
    label: (value: T) => string;
    color?: (value: T) => string;
    dot?: boolean;
}) => {
    const { filterValues, setFilters } = useListContext();
    const picked = asList(filterValues[column]);
    return (
        <>
            {values.map((value) => {
                const on = picked.includes(value);
                return (
                    <ToggleChip
                        key={value}
                        label={label(value)}
                        color={color?.(value)}
                        dot={dot}
                        on={on}
                        onClick={() => {
                            const next = on ? picked.filter((item) => item !== value) : [...picked, value];
                            setFilters({ ...filterValues, [column]: next.length > 0 ? next : undefined }, undefined);
                        }}
                    />
                );
            })}
        </>
    );
};

/** Between two groups of chips; on a phone, where the chips wrap in a sheet, the next group starts a line instead. */
export const ChipDivider = () => (
    <Box aria-hidden sx={{ width: '1px', height: 24, bgcolor: 'divider', mx: 0.5, [COMPACT_SEL]: { flexBasis: '100%', width: 0, height: 0, mx: 0 } }} />
);

export const OptionRow = ({ picture, title, detail }: { picture?: ReactNode; title: string; detail?: string }) => (
    <Stack direction="row" gap={1.25} alignItems="center" sx={{ minWidth: 0 }}>
        {picture}
        <Box sx={{ minWidth: 0 }}>
            <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap>
                {title}
            </Typography>
            {detail && (
                <Typography variant="caption" color="text.secondary" component="p" noWrap>
                    {detail}
                </Typography>
            )}
        </Box>
    </Stack>
);

/**
 * Several entities to filter by, ticked in a list. The field stays one line
 * high: the one picked (picture and name), or how many.
 */
export const MultiPicker = <T extends RaRecord>({
    label,
    options,
    column,
    name,
    picture,
    detail,
    count,
    width = 210,
}: {
    label: string;
    options: T[];
    /** The filter it sets: the ids picked. */
    column: string;
    name: (item: T) => string;
    picture: (item: T, size: number) => ReactNode;
    detail?: (item: T) => string | undefined;
    count: (total: number) => string;
    width?: number;
}) => {
    const { filterValues, setFilters } = useListContext();
    const ids = asList(filterValues[column]);
    return (
        <Autocomplete
            multiple
            disableCloseOnSelect
            size="small"
            options={options}
            value={options.filter((item) => ids.includes(String(item.id)))}
            getOptionLabel={name}
            isOptionEqualToValue={(option, value) => option.id === value.id}
            onChange={(_event, value) =>
                setFilters({ ...filterValues, [column]: value.length > 0 ? value.map((item) => String(item.id)) : undefined }, undefined)
            }
            renderOption={({ key, ...props }, item, { selected }) => (
                <li key={key} {...props}>
                    <Checkbox size="small" checked={selected} tabIndex={-1} sx={{ p: 0.5, mr: 0.75 }} />
                    <OptionRow picture={picture(item, 28)} title={name(item)} detail={detail?.(item)} />
                </li>
            )}
            renderTags={(value) => (
                <Stack direction="row" alignItems="center" gap={0.75} sx={{ minWidth: 0, pl: 0.5 }}>
                    {value.length === 1 && <Box sx={{ display: 'flex', flexShrink: 0 }}>{picture(value[0], 22)}</Box>}
                    <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap>
                        {value.length === 1 ? name(value[0]) : count(value.length)}
                    </Typography>
                </Stack>
            )}
            renderInput={(params) => <TextField {...params} margin="none" label={label} />}
            sx={{
                flex: 1,
                minWidth: { md: width },
                '& .MuiAutocomplete-inputRoot': { flexWrap: 'nowrap' },
                '& .MuiAutocomplete-inputRoot .MuiAutocomplete-input': { minWidth: 8 },
            }}
        />
    );
};

export type Bucket = { key: string; value: Record<string, unknown> };

/** A day typed in a date field, as local midnight. */
const localMidnight = (day: string) => new Date(`${day}T00:00:00`);
/** The local day of a date, as a date field writes it ("2026-03-01"). */
const ymd = (date: Date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
const dayOf = (iso: unknown, shift = 0) => {
    if (typeof iso !== 'string' || !iso) return '';
    const date = new Date(iso);
    date.setDate(date.getDate() + shift);
    return ymd(date);
};

/**
 * Dates picked from buckets (filters.tsx: recentBuckets, yearBuckets); with
 * `custom`, a range of days on a timestamp column, both days included. The
 * range starts as the last 30 days: the choice lives in the filters alone.
 */
export const BucketSelect = ({ label, buckets, custom, width = 170 }: { label: string; buckets: Bucket[]; custom?: string; width?: number }) => {
    const translate = useTranslate();
    const { filterValues, setFilters } = useListContext();
    const keys = [...new Set([...buckets.flatMap((bucket) => Object.keys(bucket.value)), ...(custom ? [`${custom}@gte`, `${custom}@lt`] : [])])];
    const cleared = Object.fromEntries(keys.map((key) => [key, undefined]));
    const matching = buckets.find((bucket) => Object.entries(bucket.value).every(([key, value]) => (filterValues[key] ?? undefined) === value));
    const ranged = custom && (filterValues[`${custom}@gte`] || filterValues[`${custom}@lt`]);
    const choice = matching?.key ?? (ranged ? 'custom' : 'all');
    const apply = (changes: Record<string, unknown>) => setFilters({ ...filterValues, ...cleared, ...changes }, undefined);

    const from = custom ? dayOf(filterValues[`${custom}@gte`]) : '';
    // The filter stops before the day after the last one.
    const to = custom ? dayOf(filterValues[`${custom}@lt`], -1) : '';
    const setRange = (nextFrom: string, nextTo: string) => {
        if (!custom) return;
        const end = nextTo ? localMidnight(nextTo) : undefined;
        end?.setDate(end.getDate() + 1);
        apply({ [`${custom}@gte`]: nextFrom ? localMidnight(nextFrom).toISOString() : undefined, [`${custom}@lt`]: end?.toISOString() });
    };

    return (
        <>
            <TextField
                select
                size="small"
                margin="none"
                label={label}
                value={choice}
                onChange={(event) => {
                    const picked = event.target.value;
                    if (picked === 'custom') {
                        const today = new Date();
                        setRange(ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 29)), ymd(today));
                    } else {
                        apply(buckets.find((bucket) => bucket.key === picked)?.value ?? {});
                    }
                }}
                sx={{ width: { md: width }, flexShrink: 0 }}
            >
                <MenuItem value="all">{translate('app.filters.any_date')}</MenuItem>
                {buckets.map((bucket) => (
                    <MenuItem key={bucket.key} value={bucket.key}>
                        {translate(`app.filters.${bucket.key}`)}
                    </MenuItem>
                ))}
                {custom && <MenuItem value="custom">{translate('app.filters.custom')}</MenuItem>}
            </TextField>
            {custom && choice === 'custom' && (
                <Stack direction="row" gap={1} sx={{ flexShrink: 0 }}>
                    <TextField
                        type="date"
                        size="small"
                        margin="none"
                        label={translate('app.filters.from')}
                        value={from}
                        onChange={(event) => setRange(event.target.value, to)}
                        slotProps={{ inputLabel: { shrink: true } }}
                        sx={{ width: { xs: '50%', md: 160 } }}
                    />
                    <TextField
                        type="date"
                        size="small"
                        margin="none"
                        label={translate('app.filters.to')}
                        value={to}
                        onChange={(event) => setRange(from, event.target.value)}
                        slotProps={{ inputLabel: { shrink: true } }}
                        sx={{ width: { xs: '50%', md: 160 } }}
                    />
                </Stack>
            )}
        </>
    );
};

/** The words apply once typing pauses, onto the filters as they are then (a reset in the meantime must not come back). */
const useSearchFilter = () => {
    const { filterValues, setFilters } = useListContext();
    const [search, setSearch] = useState<string>(String(filterValues.q ?? ''));
    const latest = useRef({ filterValues, setFilters });
    latest.current = { filterValues, setFilters };

    useEffect(() => {
        const timer = window.setTimeout(() => {
            const { filterValues: values, setFilters: apply } = latest.current;
            const words = search.trim();
            if (String(values.q ?? '') !== words) apply({ ...values, q: words || undefined }, undefined);
        }, 350);
        return () => window.clearTimeout(timer);
    }, [search]);

    // Cleared from elsewhere (a reset): the box empties too.
    useEffect(() => {
        if (!filterValues.q) setSearch((current) => (current.trim() ? '' : current));
    }, [filterValues.q]);

    return [search, setSearch] as const;
};

export const FilterBar = ({
    placeholder,
    fields,
    toggles,
    count,
    action,
    tools,
}: {
    placeholder: string;
    /** Pickers next to the search box (in a sheet on a phone, with the chips). */
    fields: ReactNode;
    /** Chips on the second line. */
    toggles: ReactNode;
    /** "12 producteurs" */
    count: string;
    /** At the end of the first line (the create button). */
    action?: ReactNode;
    /** At the end of the second line (columns, export). */
    tools?: ReactNode;
}) => {
    const translate = useTranslate();
    const phone = useCompact();
    const { filterValues, setFilters, isPending } = useListContext();
    const [search, setSearch] = useSearchFilter();
    const active = filtersActive(filterValues);

    const searchBox = (
        <TextField
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={placeholder}
            size="small"
            margin="none"
            sx={{ flex: 1.4, minWidth: { md: 200 } }}
            slotProps={{
                input: {
                    startAdornment: (
                        <InputAdornment position="start">
                            <SearchIcon fontSize="small" />
                        </InputAdornment>
                    ),
                },
            }}
        />
    );

    const summary = (
        <>
            <Typography variant="body2" color="text.secondary" sx={{ visibility: isPending ? 'hidden' : 'visible', whiteSpace: 'nowrap' }}>
                {count}
            </Typography>
            {active && (
                <Button
                    size="small"
                    onClick={() => {
                        setSearch('');
                        setFilters({}, undefined);
                    }}
                >
                    {translate('app.filters.reset')}
                </Button>
            )}
            {tools}
        </>
    );

    if (phone) {
        // Every filter but the search in a sheet: the list starts right under the box.
        const toggled = new Set(Object.keys(filterValues).filter((key) => key !== 'q' && filtersActive({ [key]: filterValues[key] })).map((key) => key.split('@')[0])).size;
        return (
            <PhoneFilterBar
                searchBox={searchBox}
                active={toggled}
                count={count}
                countHidden={isPending}
                onReset={() => {
                    setSearch('');
                    setFilters({}, undefined);
                }}
                action={action}
            >
                <Stack gap={1.5}>{fields}</Stack>
                <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center" sx={{ '& .MuiChip-root': { height: 36, borderRadius: 18 } }}>
                    {toggles}
                </Stack>
            </PhoneFilterBar>
        );
    }

    // Each line wraps within its own part: the create button and the count
    // keep their places at the end.
    return (
        <Stack gap={1.5} sx={{ mb: 2 }}>
            <Stack direction="row" gap={1.5} alignItems="flex-start">
                <Stack direction="row" gap={1.5} alignItems="center" flexWrap="wrap" sx={{ flex: 1, minWidth: 0 }}>
                    {searchBox}
                    {fields}
                </Stack>
                {action && <Box sx={{ flexShrink: 0, display: 'flex', alignItems: 'center', minHeight: 40 }}>{action}</Box>}
            </Stack>
            <Stack direction="row" gap={1} alignItems="center">
                <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center" sx={{ flex: 1, minWidth: 0 }}>
                    {toggles}
                </Stack>
                <Stack direction="row" gap={0.5} alignItems="center" sx={{ flexShrink: 0 }}>
                    {summary}
                </Stack>
            </Stack>
        </Stack>
    );
};

/**
 * A list's filters on a phone: the search box and a "Filtres" button (with how
 * many are on), then the count and a reset; the filters themselves are in a
 * sheet the button opens, so the list starts right under the box.
 */
export const PhoneFilterBar = ({
    searchBox,
    active,
    count,
    countHidden = false,
    onReset,
    action,
    children,
}: {
    searchBox: ReactNode;
    /** How many filters are on (the search aside). */
    active: number;
    count: string;
    countHidden?: boolean;
    onReset: () => void;
    action?: ReactNode;
    children: ReactNode;
}) => {
    const translate = useTranslate();
    const [open, setOpen] = useState(false);
    return (
        <Stack gap={0.75} sx={{ mb: 1.5 }}>
            <Stack direction="row" gap={1} alignItems="center">
                <Box sx={{ flex: 1, minWidth: 0, display: 'flex', '& > *': { flex: 1, minWidth: 0 } }}>{searchBox}</Box>
                <Button
                    variant="outlined"
                    color="inherit"
                    onClick={() => setOpen(true)}
                    aria-label={translate('app.filters.title')}
                    startIcon={
                        <Badge badgeContent={active} color="primary">
                            <TuneRoundedIcon fontSize="small" />
                        </Badge>
                    }
                    sx={{
                        flexShrink: 0,
                        height: 40,
                        px: 1.5,
                        bgcolor: active > 0 ? tint(tokens.primary, 8, tokens.paper) : tokens.paper,
                        borderColor: active > 0 ? tokens.primary : tokens.border,
                        boxShadow: 'none',
                    }}
                >
                    {translate('app.filters.title')}
                </Button>
                {action}
            </Stack>
            <Stack direction="row" alignItems="center" gap={1} sx={{ minHeight: 30, px: 0.25 }}>
                <Typography variant="body2" color="text.secondary" sx={{ visibility: countHidden ? 'hidden' : 'visible', whiteSpace: 'nowrap' }}>
                    {count}
                </Typography>
                <Box sx={{ flex: 1 }} />
                {active > 0 && (
                    <Button size="small" onClick={onReset}>
                        {translate('app.filters.reset')}
                    </Button>
                )}
            </Stack>
            <BottomSheet
                open={open}
                onClose={() => setOpen(false)}
                title={translate('app.filters.title')}
                subtitle={countHidden ? undefined : count}
                actions={
                    <>
                        <Button color="inherit" onClick={onReset} disabled={active === 0}>
                            {translate('app.filters.reset')}
                        </Button>
                        <Button variant="contained" onClick={() => setOpen(false)} sx={{ px: 3 }}>
                            {translate('app.compact.done')}
                        </Button>
                    </>
                }
            >
                <Stack gap={2} sx={{ pt: 1.5, '& .MuiTextField-root, & .MuiAutocomplete-root': { width: '100% !important', minWidth: '0 !important', flex: 'none' } }}>
                    {children}
                </Stack>
            </BottomSheet>
        </Stack>
    );
};

/**
 * A list tool (react-admin's columns or export button) as its icon alone, its
 * name on hover. The name stays in the button for screen readers.
 */
export const IconTool = ({ title, children }: { title: string; children: ReactNode }) => (
    <Tooltip title={title}>
        <Box
            component="span"
            sx={{
                display: 'inline-flex',
                '& .MuiButton-root': { minWidth: 0, px: 1, fontSize: 0, lineHeight: 0, height: 32 },
                '& .MuiButton-startIcon': { m: 0 },
            }}
        >
            {children}
        </Box>
    </Tooltip>
);

/** Nothing passes the filters: say so, and offer to clear them. */
export const NoMatch = ({ title, body }: { title: string; body: string }) => {
    const translate = useTranslate();
    const { setFilters } = useListContext();
    return (
        <Box sx={{ p: { xs: 3, md: 5 }, textAlign: 'center' }}>
            <Box sx={{ display: 'inline-grid', placeItems: 'center', width: 56, height: 56, borderRadius: 4, bgcolor: tokens.surface, mb: 1.5 }}>
                <FilterAltOffRoundedIcon color="action" />
            </Box>
            <Typography variant="h6">{translate(title)}</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 2 }}>
                {translate(body)}
            </Typography>
            <Button variant="outlined" onClick={() => setFilters({}, undefined)}>
                {translate('app.filters.reset')}
            </Button>
        </Box>
    );
};
