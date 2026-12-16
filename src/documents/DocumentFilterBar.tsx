import { useEffect, useMemo, useState } from 'react';
import {
    Autocomplete,
    Box,
    Button,
    Chip,
    InputAdornment,
    MenuItem,
    Stack,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Tooltip,
    Typography,
} from '@mui/material';
import GridViewRoundedIcon from '@mui/icons-material/GridViewRounded';
import SearchIcon from '@mui/icons-material/Search';
import ViewListRoundedIcon from '@mui/icons-material/ViewListRounded';
import { useListContext, useStore, useTranslate } from 'react-admin';
import { PhoneFilterBar } from '../common/FilterBar';
import { useCompact } from '../compact/useCompact';
import { FILE_KINDS, SIZE_BUCKETS } from '../domain';
import { FILE_KIND_COLORS, FileKindIcon } from './fields';
import { LINK_KINDS, LINK_SOURCE, LinkOptionLine, linkGroupKey, useLinkOptions, type LinkOption } from './links';
import { useOrgList } from '../orgLists/orgLists';

export type DocumentsView = 'list' | 'cards';
export const useDocumentsView = () => useStore<DocumentsView>('documents.view', 'list');

const DATE_CHOICES = ['any', 'today', 'last_7', 'last_30', 'this_year', 'custom'] as const;
type DateChoice = (typeof DATE_CHOICES)[number];

const SORTS = [
    { key: 'newest', field: 'created_at', order: 'DESC' },
    { key: 'oldest', field: 'created_at', order: 'ASC' },
    { key: 'name_asc', field: 'title', order: 'ASC' },
    { key: 'name_desc', field: 'title', order: 'DESC' },
    { key: 'largest', field: 'size_bytes', order: 'DESC' },
    { key: 'smallest', field: 'size_bytes', order: 'ASC' },
    { key: 'document_date', field: 'document_date', order: 'DESC' },
] as const;

const localMidnight = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const daysAgo = (days: number) => {
    const date = localMidnight(new Date());
    date.setDate(date.getDate() - days);
    return date;
};
/** "2026-03-01" from a date field, as local midnight. */
const fromDateInput = (value: string) => (value ? new Date(`${value}T00:00:00`) : undefined);

const dateRange = (choice: DateChoice, from: string, to: string): { gte?: Date; lt?: Date } => {
    switch (choice) {
        case 'today':
            return { gte: daysAgo(0) };
        case 'last_7':
            return { gte: daysAgo(6) };
        case 'last_30':
            return { gte: daysAgo(29) };
        case 'this_year':
            return { gte: new Date(new Date().getFullYear(), 0, 1) };
        case 'custom': {
            const end = fromDateInput(to);
            if (end) end.setDate(end.getDate() + 1); // the last day is included
            return { gte: fromDateInput(from), lt: end };
        }
        default:
            return {};
    }
};

const asList = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : value ? [String(value)] : []);

/** The organization's own documents: linked to no producer, project, partner nor external party (a farm comes with its producer). */
const UNLINKED_FILTER = { 'producer_id@is': 'null', 'project_id@is': 'null', 'partner_id@is': 'null', 'external_party_id@is': 'null' } as const;
const LINK_FILTER_KEYS = [...LINK_KINDS.map((kind) => LINK_SOURCE[kind]), ...Object.keys(UNLINKED_FILTER)];
const UNLINKED: LinkOption = { kind: 'none', id: 'none', label: '' };

/**
 * Filters over a list of documents (a producer's tab or the whole library):
 * name, type of file, size, category, upload date or a range of dates.
 */
export const DocumentFilterBar = ({
    showLinks = false,
    variant = 'documents',
}: {
    /** A "Lié à" picker: a producer, farm, project, partner or external party, or none (the organization's own). */
    showLinks?: boolean;
    /** Photos only: no file types, sizes, categories nor view switch. */
    variant?: 'documents' | 'photos';
}) => {
    const documents = variant === 'documents';
    const translate = useTranslate();
    const categories = useOrgList('document_categories');
    const phone = useCompact();
    const { filterValues, setFilters, sort, setSort, total } = useListContext();
    const [view, setView] = useDocumentsView();
    const [search, setSearch] = useState<string>(String(filterValues.q ?? ''));
    const [dateChoice, setDateChoice] = useState<DateChoice>(filterValues['created_at@gte'] ? 'custom' : 'any');
    const [from, setFrom] = useState('');
    const [to, setTo] = useState('');

    // The options load when the picker first opens, or at once when the list is already filtered by a link.
    const linkFiltered = LINK_FILTER_KEYS.some((key) => filterValues[key] !== undefined);
    const [linksWanted, setLinksWanted] = useState(false);
    const { options: linkOptions, isPending: linksPending } = useLinkOptions(showLinks && (linksWanted || linkFiltered));

    const update = (changes: Record<string, unknown>) => setFilters({ ...filterValues, ...changes }, undefined);

    useEffect(() => {
        const timer = window.setTimeout(() => {
            if (String(filterValues.q ?? '') !== search) update({ q: search.trim() || undefined });
        }, 350);
        return () => window.clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [search]);

    const applyDates = (choice: DateChoice, nextFrom: string, nextTo: string) => {
        const range = dateRange(choice, nextFrom, nextTo);
        update({ 'created_at@gte': range.gte?.toISOString(), 'created_at@lt': range.lt?.toISOString() });
    };

    const kinds = asList(filterValues.file_kind);
    const sizeKey =
        SIZE_BUCKETS.find(
            (bucket) =>
                filterValues['size_bytes@gte'] === bucket.from && filterValues['size_bytes@lt'] === bucket.below,
        )?.key ?? 'any';
    const sortKey = SORTS.find((item) => item.field === sort.field && item.order === sort.order)?.key ?? 'newest';
    const unlinked = { ...UNLINKED, label: translate('app.documents.link_filter_none'), secondary: translate('app.documents.link_filter_none_hint') };
    const allLinkOptions = useMemo(
        () => [unlinked, ...LINK_KINDS.flatMap((kind) => linkOptions[kind])],
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [linkOptions, unlinked.label],
    );
    // The farm first: the narrower choice, should a link name both a farm and its producer.
    const selectedLink = useMemo(() => {
        if (filterValues['producer_id@is'] === 'null') return allLinkOptions[0];
        for (const kind of ['farm', 'producer', 'project', 'partner', 'external_party'] as const) {
            const id = filterValues[LINK_SOURCE[kind]];
            if (id) return allLinkOptions.find((option) => option.kind === kind && option.id === String(id)) ?? null;
        }
        return null;
    }, [allLinkOptions, filterValues]);
    const active = Object.entries(filterValues).some(([, value]) => value !== undefined && value !== '');
    const reset = () => {
        setSearch('');
        setDateChoice('any');
        setFrom('');
        setTo('');
        setFilters({}, undefined);
    };

    const searchBox = (
        <TextField
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={translate(phone ? 'app.documents.search_short' : 'app.documents.search')}
            size="small"
            margin="none"
            sx={{ flex: 2, minWidth: phone ? 0 : 220 }}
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

    const linkPicker = (
        <Autocomplete
            size="small"
            options={allLinkOptions}
            value={selectedLink}
            loading={linksPending}
            onOpen={() => setLinksWanted(true)}
            groupBy={(option) => (option.kind === 'none' ? '' : translate(linkGroupKey(option)))}
            getOptionLabel={(option) => option.label}
            isOptionEqualToValue={(option, value) => option.kind === value.kind && option.id === value.id}
            onChange={(_event, option) => {
                const cleared = Object.fromEntries(LINK_FILTER_KEYS.map((key) => [key, undefined]));
                if (!option) update(cleared);
                else if (option.kind === 'none') update({ ...cleared, ...UNLINKED_FILTER });
                else update({ ...cleared, [LINK_SOURCE[option.kind]]: option.id });
            }}
            renderOption={({ key, ...props }, option) => (
                <li key={key} {...props}>
                    <LinkOptionLine option={option} />
                </li>
            )}
            noOptionsText={translate('app.documents.link_no_options')}
            loadingText={translate('ra.page.loading')}
            renderInput={(params) => <TextField {...params} margin="none" placeholder={translate('app.documents.link_filter')} />}
            // Wider than the field when it needs to be: farms read with their producer.
            slotProps={{ popper: { sx: { minWidth: 320 }, placement: 'bottom-start' } }}
            sx={{ flex: 1.5, minWidth: 220 }}
        />
    );
    const categoryPicker = (
        <TextField
            select
            size="small"
            margin="none"
            label={translate('resources.documents.fields.category')}
            value={asList(filterValues.category)[0] ?? ''}
            onChange={(event) => update({ category: event.target.value || undefined })}
            sx={{ flex: 1, minWidth: 170 }}
        >
            <MenuItem value="">{translate('app.filters.all')}</MenuItem>
            {categories.types.map((type) => {
                const kind = categories.view(type.code);
                return (
                    <MenuItem key={type.code} value={type.code}>
                        {kind.emoji} {kind.name}
                    </MenuItem>
                );
            })}
        </TextField>
    );
    const sortPicker = (
        <TextField
            select
            size="small"
            margin="none"
            label={translate('app.documents.sort')}
            value={sortKey}
            onChange={(event) => {
                const picked = SORTS.find((item) => item.key === event.target.value);
                if (picked) setSort({ field: picked.field, order: picked.order });
            }}
            sx={{ flex: 1, minWidth: 170 }}
        >
            {SORTS.map((item) => (
                <MenuItem key={item.key} value={item.key}>
                    {translate(`app.documents.sorts.${item.key}`)}
                </MenuItem>
            ))}
        </TextField>
    );
    const viewToggle = (
        <ToggleButtonGroup exclusive size="small" value={view} onChange={(_event, value) => value && setView(value)} sx={{ flexShrink: 0 }}>
            <ToggleButton value="list" aria-label={translate('app.documents.view_list')}>
                <Tooltip title={translate('app.documents.view_list')}>
                    <ViewListRoundedIcon fontSize="small" />
                </Tooltip>
            </ToggleButton>
            <ToggleButton value="cards" aria-label={translate('app.documents.view_cards')}>
                <Tooltip title={translate('app.documents.view_cards')}>
                    <GridViewRoundedIcon fontSize="small" />
                </Tooltip>
            </ToggleButton>
        </ToggleButtonGroup>
    );
    const kindChips = FILE_KINDS.map((kind) => {
        const on = kinds.includes(kind);
        return (
            <Chip
                key={kind}
                icon={<FileKindIcon kind={kind} size={18} />}
                label={translate(`app.file_kind.${kind}`)}
                variant={on ? 'filled' : 'outlined'}
                onClick={() => {
                    const next = on ? kinds.filter((item) => item !== kind) : [...kinds, kind];
                    update({ file_kind: next.length > 0 ? next : undefined });
                }}
                sx={on ? { bgcolor: `${FILE_KIND_COLORS[kind]}22`, borderColor: FILE_KIND_COLORS[kind] } : undefined}
            />
        );
    });
    const sizePicker = (
        <TextField
            select
            size="small"
            margin="none"
            label={translate('app.documents.size')}
            value={sizeKey}
            onChange={(event) => {
                const bucket = SIZE_BUCKETS.find((item) => item.key === event.target.value);
                update({ 'size_bytes@gte': bucket?.from, 'size_bytes@lt': bucket?.below });
            }}
            sx={{ width: 170 }}
        >
            <MenuItem value="any">{translate('app.filters.all')}</MenuItem>
            {SIZE_BUCKETS.map((bucket) => (
                <MenuItem key={bucket.key} value={bucket.key}>
                    {translate(`app.documents.sizes.${bucket.key}`)}
                </MenuItem>
            ))}
        </TextField>
    );
    const datePickers = (
        <>
            <TextField
                select
                size="small"
                margin="none"
                label={translate('app.documents.uploaded_on')}
                value={dateChoice}
                onChange={(event) => {
                    const choice = event.target.value as DateChoice;
                    setDateChoice(choice);
                    applyDates(choice, from, to);
                }}
                sx={{ width: 200 }}
            >
                {DATE_CHOICES.map((choice) => (
                    <MenuItem key={choice} value={choice}>
                        {translate(`app.documents.dates.${choice}`)}
                    </MenuItem>
                ))}
            </TextField>
            {dateChoice === 'custom' && (
                <>
                    <TextField
                        type="date"
                        size="small"
                        margin="none"
                        label={translate('app.filters.from')}
                        value={from}
                        onChange={(event) => {
                            setFrom(event.target.value);
                            applyDates('custom', event.target.value, to);
                        }}
                        slotProps={{ inputLabel: { shrink: true } }}
                        sx={{ width: 170 }}
                    />
                    <TextField
                        type="date"
                        size="small"
                        margin="none"
                        label={translate('app.filters.to')}
                        value={to}
                        onChange={(event) => {
                            setTo(event.target.value);
                            applyDates('custom', from, event.target.value);
                        }}
                        slotProps={{ inputLabel: { shrink: true } }}
                        sx={{ width: 170 }}
                    />
                </>
            )}
        </>
    );

    if (phone) {
        const on = new Set(
            Object.entries(filterValues)
                .filter(([key, value]) => key !== 'q' && value !== undefined && value !== '' && !(Array.isArray(value) && value.length === 0))
                // The link filter is one choice, whichever columns it sets ("Sans lien" sets three).
                .map(([key]) => (LINK_FILTER_KEYS.includes(key) ? 'link' : key.split('@')[0])),
        ).size;
        return (
            <PhoneFilterBar
                searchBox={searchBox}
                active={on}
                count={translate(documents ? 'app.documents.count' : 'app.photos.count', { smart_count: total ?? 0 })}
                onReset={reset}
            >
                {showLinks && linkPicker}
                {documents && (
                    <Stack direction="row" gap={1} flexWrap="wrap">
                        {kindChips}
                    </Stack>
                )}
                {documents && categoryPicker}
                {sortPicker}
                {documents && sizePicker}
                {datePickers}
                {documents && (
                    <Stack direction="row" alignItems="center" gap={1.5}>
                        <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>
                            {translate('app.documents.view')}
                        </Typography>
                        {viewToggle}
                    </Stack>
                )}
            </PhoneFilterBar>
        );
    }

    return (
        <Stack gap={1.5} sx={{ mb: 2 }}>
            <Stack direction={{ xs: 'column', md: 'row' }} gap={1.5} alignItems={{ md: 'center' }}>
                {searchBox}
                {showLinks && linkPicker}
                {documents && categoryPicker}
                {sortPicker}
                {documents && viewToggle}
            </Stack>

            <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center">
                {documents && kindChips}
                {documents && <Box sx={{ width: '1px', height: 24, bgcolor: 'divider', mx: 0.5, display: { xs: 'none', sm: 'block' } }} />}
                {documents && sizePicker}
                {datePickers}
                <Box sx={{ flex: 1 }} />
                <Typography variant="body2" color="text.secondary">
                    {translate(documents ? 'app.documents.count' : 'app.photos.count', { smart_count: total ?? 0 })}
                </Typography>
                {active && (
                    <Button size="small" onClick={reset}>
                        {translate('app.filters.reset')}
                    </Button>
                )}
            </Stack>
        </Stack>
    );
};
