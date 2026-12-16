// Building an export: what one row is, which columns in which order (and
// under which headings), which filters; a preview of the first rows from
// today's data; then the file, and the choice kept as a template.
import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
    Alert,
    Autocomplete,
    Box,
    Button,
    ButtonBase,
    Checkbox,
    Chip,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    IconButton,
    InputBase,
    LinearProgress,
    Radio,
    RadioGroup,
    Stack,
    Switch,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    TextField,
    Tooltip,
    Typography,
} from '@mui/material';
import ArrowBackRoundedIcon from '@mui/icons-material/ArrowBackRounded';
import ArrowDownwardRoundedIcon from '@mui/icons-material/ArrowDownwardRounded';
import ArrowUpwardRoundedIcon from '@mui/icons-material/ArrowUpwardRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import FileDownloadRoundedIcon from '@mui/icons-material/FileDownloadRounded';
import SaveRoundedIcon from '@mui/icons-material/SaveRounded';
import { Title, useCreate, useGetList, useGetOne, useLocaleState, useNotify, useTranslate, useUpdate } from 'react-admin';
import { useCompact } from '../compact/useCompact';
import { Faint, PhoneDetail, PhoneList, PhoneRow, TableFrame } from '../common/DataTable';
import { ToggleChip } from '../common/FilterBar';
import { SectionCard } from '../common/SectionCard';
import { PRACTICE_STATUSES, PROJECT_STATUSES } from '../domain';
import { formatCalendarDate, formatMoney, formatNumber } from '../lib/format';
import { tint, tokens } from '../theme';
import { readDefinition, writeDefinition, type ExportColumn, type ExportDefinition, type ExportFilters, type ExportTemplate } from './definition';
import { SharingChip } from './SharingChip';
import { isNameTaken, useExportSetup, useExportWorld, useTemplateRights } from './hooks';
import { LEVELS, levelOf, type FilterKey } from './levels';
import { assembleWorld, readTable } from './load';
import { columnLabel, type CellValue, type ColumnDef } from './registry';
import { contextFor } from './run';
import { COLUMN, catalogueOf, type Catalogue } from './sources';
import { buildTable, columnsForLevel, tablesFor, type TableColumn } from './table';

const DELIVERABLE_STATUSES = ['todo', 'in_progress', 'blocked', 'done'];
const PREVIEW_ROWS = 20;
const PHONE_PREVIEW_ROWS = 8;

const fresh = (level: string, projectId: string | null): ExportDefinition => ({
    version: 1,
    level,
    columns: levelOf(level).defaults.map((key) => ({ key })),
    filters: projectId ? { projects: [projectId] } : {},
});

/**
 * The columns on offer: the platform's, and the organization's custom project fields (the same
 * read as the preview's, kept a minute). A database without custom fields offers the platform's.
 */
const useCatalogue = () => {
    const { data, isPending, error, refetch } = useQuery({
        queryKey: ['exports', 'table', 'project_fields'],
        queryFn: () => readTable('project_fields'),
        staleTime: 60_000,
        retry: false,
    });
    const catalogue = useMemo(() => catalogueOf(data ? assembleWorld(new Map([['project_fields', data]])).projectFields : []), [data]);
    return { catalogue, isPending, error, retry: () => void refetch() };
};

/** Only the template's columns the platform still offers on its level. */
const usable = (definition: ExportDefinition, catalogue: Catalogue) => {
    const level = levelOf(definition.level);
    const columns = definition.columns.filter((column) => {
        const def = catalogue.column.get(column.key);
        return def && level.entities.includes(def.entity);
    });
    return { definition: { ...definition, level: level.key, columns }, skipped: definition.columns.length - columns.length };
};

/** A value as the preview shows it (the file keeps real numbers and dates). */
const shown = (value: CellValue, column: TableColumn, locale: string): ReactNode => {
    if (value === null || value === undefined || value === '') return <Faint />;
    if (typeof value === 'number') {
        switch (column.type) {
            case 'money':
                return formatMoney(value, locale, 2);
            case 'percent':
                return `${formatNumber(value, locale, column.digits ?? 0)} %`;
            case 'year':
                return String(value);
            default:
                return formatNumber(value, locale, column.type === 'decimal' ? 3 : 0);
        }
    }
    if (column.type === 'date' && /^\d{4}-\d{2}-\d{2}/.test(value)) return formatCalendarDate(value.slice(0, 10), locale);
    return value;
};

export const ExportBuilder = ({
    templateId,
    projectId,
    onBack,
    onSaved,
}: {
    templateId: string | null;
    projectId: string | null;
    onBack: () => void;
    onSaved: (id: string) => void;
}) => {
    const translate = useTranslate();
    const { data, isPending, error } = useGetOne<ExportTemplate>('export_templates', { id: templateId ?? '' }, { enabled: Boolean(templateId), retry: false });
    // A template is read once the custom fields are known: their columns would otherwise look gone.
    const fields = useCatalogue();
    if (fields.isPending || (templateId && isPending)) return <LinearProgress />;
    if (fields.error) {
        return (
            <Box sx={{ pt: 1 }}>
                <BackLink onBack={onBack} />
                <Alert
                    severity="error"
                    action={
                        <Button color="inherit" size="small" onClick={fields.retry}>
                            {translate('app.exports.retry')}
                        </Button>
                    }
                >
                    {translate('app.exports.load_failed')}
                </Alert>
            </Box>
        );
    }
    if (!templateId) return <BuilderForm catalogue={fields.catalogue} template={null} projectId={projectId} onBack={onBack} onSaved={onSaved} />;
    if (error || !data) {
        return (
            <Box sx={{ pt: 1 }}>
                <BackLink onBack={onBack} />
                <Alert severity="warning">{translate('app.missing.title', { _: translate('ra.page.not_found') })}</Alert>
            </Box>
        );
    }
    return <BuilderForm catalogue={fields.catalogue} template={data} projectId={projectId} onBack={onBack} onSaved={onSaved} />;
};

const BackLink = ({ onBack }: { onBack: () => void }) => {
    const translate = useTranslate();
    return (
        <Button size="small" startIcon={<ArrowBackRoundedIcon />} onClick={onBack} sx={{ mb: 1, ml: -1 }}>
            {translate('app.exports.back')}
        </Button>
    );
};

const BuilderForm = ({
    catalogue,
    template,
    projectId,
    onBack,
    onSaved,
}: {
    catalogue: Catalogue;
    template: ExportTemplate | null;
    projectId: string | null;
    onBack: () => void;
    onSaved: (id: string) => void;
}) => {
    const translate = useTranslate();
    const notify = useNotify();
    const rights = useTemplateRights();
    const setup = useExportSetup();
    const [start] = useState(() => {
        if (!template) return { definition: fresh(LEVELS[0].key, projectId), skipped: 0 };
        const read = usable(readDefinition(template.definition), catalogue);
        // From a project's page: the template, for that project only.
        if (projectId) read.definition.filters = { ...read.definition.filters, projects: [projectId] };
        return read;
    });
    const [definition, setDefinition] = useState<ExportDefinition>(start.definition);
    const [dropped, setDropped] = useState<{ count: number; level: string } | null>(null);
    const [exporting, setExporting] = useState(false);
    const [saving, setSaving] = useState<'update' | 'create' | null>(null);

    const tables = useMemo(() => tablesFor(definition), [definition]);
    const { world, isPending, error, retry } = useExportWorld(tables);
    const preview = useMemo(() => (world && definition.columns.length > 0 ? buildTable(definition, contextFor(setup, world), PREVIEW_ROWS) : null), [world, definition, setup]);
    const canChange = template ? rights.canChange(template) : false;

    const update = (next: Partial<ExportDefinition>) => setDefinition((current) => ({ ...current, ...next }));
    const setFilters = (next: Partial<ExportFilters>) => setDefinition((current) => ({ ...current, filters: { ...current.filters, ...next } }));

    // Another level keeps the columns and filters that still apply to it, and says what it left out.
    const changeLevel = (key: string) => {
        if (key === definition.level) return;
        const next = levelOf(key);
        const kept = definition.columns.filter((column) => {
            const def = catalogue.column.get(column.key);
            return def !== undefined && next.entities.includes(def.entity);
        });
        const removed = definition.columns.length - kept.length;
        const filters = Object.fromEntries(
            Object.entries(definition.filters).filter(([name]) => name === 'years' || next.filters.includes(name as FilterKey)),
        ) as ExportFilters;
        setDefinition({ ...definition, level: key, columns: kept.length > 0 ? kept : next.defaults.map((column) => ({ key: column })), filters });
        setDropped(removed > 0 && kept.length > 0 ? { count: removed, level: translate(`app.exports.level.${key}`).toLowerCase() } : null);
    };

    const exportNow = async () => {
        if (!world) return;
        setExporting(true);
        try {
            const { exportToFile } = await import('./run');
            await exportToFile({ definition, name: template?.name ?? null, setup, world });
        } catch (failure) {
            console.error(failure);
            notify('app.exports.export_failed', { type: 'error' });
        } finally {
            setExporting(false);
        }
    };

    const actions = (
        <Stack direction="row" gap={1} flexWrap="wrap" sx={{ justifyContent: { xs: 'flex-start', sm: 'flex-end' } }}>
            <Button
                variant="contained"
                startIcon={exporting ? <CircularProgress size={16} color="inherit" /> : <FileDownloadRoundedIcon />}
                disabled={exporting || !world || definition.columns.length === 0 || Boolean(preview?.unavailable)}
                onClick={exportNow}
            >
                {translate('app.exports.export')}
            </Button>
            {canChange && (
                <Button variant="outlined" startIcon={<SaveRoundedIcon />} disabled={definition.columns.length === 0} onClick={() => setSaving('update')}>
                    {translate('app.exports.save')}
                </Button>
            )}
            <Button variant={canChange ? 'text' : 'outlined'} disabled={definition.columns.length === 0} onClick={() => setSaving('create')}>
                {translate('app.exports.save_as')}
            </Button>
        </Stack>
    );

    return (
        <Box sx={{ pt: 1 }}>
            <Title title={template ? template.name : 'app.exports.new_title'} />
            <BackLink onBack={onBack} />
            <Stack direction={{ xs: 'column', md: 'row' }} gap={2} alignItems={{ md: 'flex-end' }} sx={{ mb: 2 }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
                        <Typography variant="h5" component="h1" sx={{ overflowWrap: 'anywhere' }}>
                            {template ? translate('app.exports.edit_title', { name: template.name }) : translate('app.exports.new_title')}
                        </Typography>
                        {template && <SharingChip shared={template.shared} />}
                    </Stack>
                    {template?.description && (
                        <Typography variant="body2" color="text.secondary">
                            {template.description}
                        </Typography>
                    )}
                </Box>
                {actions}
            </Stack>

            <Stack gap={2}>
                {template && !canChange && <Alert severity="info">{translate('app.exports.shared_readonly')}</Alert>}
                {start.skipped > 0 && <Alert severity="warning">{translate('app.exports.unknown_columns', { smart_count: start.skipped })}</Alert>}

                <SectionCard title="app.exports.step_level">
                    <LevelPicker value={definition.level} onChange={changeLevel} />
                </SectionCard>

                <SectionCard title="app.exports.step_columns">
                    {dropped && (
                        <Alert severity="info" onClose={() => setDropped(null)} sx={{ mb: 2 }}>
                            {translate('app.exports.dropped_columns', { smart_count: dropped.count, level: dropped.level })}
                        </Alert>
                    )}
                    <ColumnPicker catalogue={catalogue} definition={definition} onChange={(columns) => update({ columns })} />
                </SectionCard>

                <SectionCard title="app.exports.step_filters">
                    <FiltersPanel definition={definition} projects={world?.projects ?? []} onChange={setFilters} />
                </SectionCard>

                <SectionCard
                    title="app.exports.step_preview"
                    subtitle={
                        preview && !preview.unavailable
                            ? `${translate('app.exports.preview_total', { smart_count: preview.total })}${preview.total > preview.rows.length ? ` · ${translate('app.exports.preview_first', { count: preview.rows.length })}` : ''}`
                            : undefined
                    }
                >
                    <Preview
                        isPending={isPending}
                        error={error}
                        onRetry={retry}
                        hasColumns={definition.columns.length > 0}
                        table={preview}
                    />
                    <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1.5 }}>
                        {translate('app.exports.rights')}
                    </Typography>
                </SectionCard>

                <Box sx={{ pb: 2 }}>{actions}</Box>
            </Stack>

            {saving && (
                <SaveDialog
                    mode={saving}
                    template={template}
                    definition={definition}
                    onClose={() => setSaving(null)}
                    onSaved={(id) => {
                        setSaving(null);
                        notify('app.exports.saved', { type: 'success' });
                        if (id !== template?.id) onSaved(id);
                    }}
                />
            )}
        </Box>
    );
};

const LevelPicker = ({ value, onChange }: { value: string; onChange: (level: string) => void }) => {
    const translate = useTranslate();
    return (
        <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: 'repeat(4, minmax(0, 1fr))' } }} role="radiogroup">
            {LEVELS.map((level) => {
                const on = level.key === value;
                return (
                    <ButtonBase
                        key={level.key}
                        role="radio"
                        aria-checked={on}
                        onClick={() => onChange(level.key)}
                        sx={{
                            display: 'block',
                            textAlign: 'left',
                            p: 1.5,
                            borderRadius: '12px',
                            border: `1.5px solid ${on ? tokens.primary : tokens.divider}`,
                            bgcolor: on ? tint(tokens.primary, 8, tokens.paper) : 'background.paper',
                            transition: 'border-color 120ms, background-color 120ms',
                            '&:hover': { borderColor: on ? tokens.primary : tokens.borderStrong },
                        }}
                    >
                        <Typography sx={{ fontWeight: 700, fontSize: 15, color: on ? 'primary.main' : 'text.primary' }}>{translate(`app.exports.level.${level.key}`)}</Typography>
                        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25, lineHeight: 1.4 }}>
                            {translate(`app.exports.level_hint.${level.key}`)}
                        </Typography>
                    </ButtonBase>
                );
            })}
        </Box>
    );
};

const PerYearMark = () => {
    const translate = useTranslate();
    return <Chip size="small" label={translate('app.exports.per_year')} sx={{ height: 20, fontSize: 11.5, fontWeight: 600, flexShrink: 0 }} />;
};

/** A column's own mark ("archivé" for a custom field no longer offered on projects). */
const ColumnMark = ({ label }: { label: string }) => {
    const translate = useTranslate();
    return <Chip size="small" variant="outlined" label={translate(label)} sx={{ height: 20, fontSize: 11.5, fontWeight: 600, flexShrink: 0 }} />;
};

const ColumnPicker = ({
    catalogue,
    definition,
    onChange,
}: {
    catalogue: Catalogue;
    definition: ExportDefinition;
    onChange: (columns: ExportColumn[]) => void;
}) => {
    const translate = useTranslate();
    const compact = useCompact();
    const [search, setSearch] = useState('');
    const offered = columnsForLevel(levelOf(definition.level), catalogue);
    const chosen = new Set(definition.columns.map((column) => column.key));
    const needle = search.trim().toLocaleLowerCase();
    const matches = (def: ColumnDef) => !needle || columnLabel(def, translate).toLocaleLowerCase().includes(needle);
    const groups = catalogue.groups
        .map((group) => ({ group, columns: offered.filter((def) => def.group === group && matches(def)) }))
        .filter((entry) => entry.columns.length > 0);

    const toggle = (key: string) =>
        onChange(chosen.has(key) ? definition.columns.filter((column) => column.key !== key) : [...definition.columns, { key }]);
    const addAll = (columns: ColumnDef[]) => onChange([...definition.columns, ...columns.filter((def) => !chosen.has(def.key)).map((def) => ({ key: def.key }))]);
    const move = (index: number, delta: number) => {
        const next = [...definition.columns];
        const [column] = next.splice(index, 1);
        next.splice(index + delta, 0, column);
        onChange(next);
    };
    const rename = (index: number, label: string) => {
        const key = definition.columns[index].key;
        const def = catalogue.column.get(key);
        const next = [...definition.columns];
        // The heading it was given, or none when it is the column's own.
        next[index] = label.trim() === '' || (def && label === columnLabel(def, translate)) ? { key } : { key, label };
        onChange(next);
    };

    return (
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) minmax(0, 1fr)' }, alignItems: 'start' }}>
            <Box sx={{ minWidth: 0 }}>
                <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>
                    {translate('app.exports.available')}
                </Typography>
                <TextField size="small" fullWidth value={search} onChange={(event) => setSearch(event.target.value)} placeholder={translate('app.exports.search')} sx={{ mb: 1 }} />
                <Box sx={{ border: `1px solid ${tokens.divider}`, borderRadius: '12px', maxHeight: compact ? 360 : 520, overflowY: 'auto', bgcolor: 'background.paper' }}>
                    {groups.length === 0 && (
                        <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>
                            {translate('app.exports.no_match', { text: search.trim() })}
                        </Typography>
                    )}
                    {groups.map(({ group, columns }) => (
                        <Box key={group} sx={{ '& + &': { borderTop: `1px solid ${tokens.divider}` } }}>
                            <Stack direction="row" alignItems="center" gap={1} sx={{ px: 1.5, pt: 1, pb: 0.25, position: 'sticky', top: 0, bgcolor: 'background.paper', zIndex: 1 }}>
                                <Typography variant="overline" sx={{ flex: 1, minWidth: 0, fontWeight: 700, lineHeight: 1.6, color: 'text.secondary' }}>
                                    {translate(`app.exports.group.${group}`)}
                                </Typography>
                                {columns.some((def) => !chosen.has(def.key)) && (
                                    <Button size="small" onClick={() => addAll(columns)} sx={{ minWidth: 0, py: 0 }}>
                                        {translate('app.exports.add_all')}
                                    </Button>
                                )}
                            </Stack>
                            <Stack sx={{ px: 0.5, pb: 0.75 }}>
                                {columns.map((def) => (
                                    <FormControlLabel
                                        key={def.key}
                                        control={<Checkbox size="small" checked={chosen.has(def.key)} onChange={() => toggle(def.key)} />}
                                        label={
                                            <Stack direction="row" alignItems="center" gap={0.75} sx={{ minWidth: 0 }}>
                                                <Box component="span" sx={{ fontSize: 14, overflowWrap: 'anywhere' }}>
                                                    {columnLabel(def, translate)}
                                                </Box>
                                                {def.perYear && <PerYearMark />}
                                                {def.mark && <ColumnMark label={def.mark} />}
                                            </Stack>
                                        }
                                        sx={{ mx: 0, minWidth: 0, '& .MuiFormControlLabel-label': { minWidth: 0 } }}
                                    />
                                ))}
                            </Stack>
                        </Box>
                    ))}
                </Box>
            </Box>

            <Box sx={{ minWidth: 0 }}>
                <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>
                    {translate('app.exports.chosen')} · {definition.columns.length}
                </Typography>
                {definition.columns.length === 0 ? (
                    <Box sx={{ border: `1px dashed ${tokens.borderStrong}`, borderRadius: '12px', p: 2.5 }}>
                        <Typography variant="body2" color="text.secondary">
                            {translate('app.exports.none_chosen')}
                        </Typography>
                    </Box>
                ) : (
                    <Box sx={{ border: `1px solid ${tokens.divider}`, borderRadius: '12px', bgcolor: 'background.paper', '& > * + *': { borderTop: `1px solid ${tokens.divider}` } }}>
                        {definition.columns.map((column, index) => {
                            const def = catalogue.column.get(column.key);
                            // A custom field deleted while the page was open: gone from the file, and from here.
                            if (!def) return null;
                            const original = columnLabel(def, translate);
                            return (
                                <Stack key={column.key} direction="row" alignItems="center" gap={0.5} sx={{ pl: 1.5, pr: 0.5, py: 0.5, minHeight: 48 }}>
                                    <Typography variant="caption" color="text.secondary" sx={{ width: 22, flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
                                        {index + 1}
                                    </Typography>
                                    <Box sx={{ flex: 1, minWidth: 0 }}>
                                        <Tooltip title={column.label ? translate('app.exports.heading_reset', { label: original }) : translate('app.exports.heading')} placement="top-start">
                                            <InputBase
                                                fullWidth
                                                value={column.label ?? original}
                                                onChange={(event) => rename(index, event.target.value)}
                                                inputProps={{ 'aria-label': translate('app.exports.heading'), maxLength: 120 }}
                                                sx={{
                                                    fontSize: 14,
                                                    fontWeight: column.label ? 600 : 500,
                                                    '& input': { py: 0.5, px: 0.75, borderRadius: '6px' },
                                                    '& input:hover': { bgcolor: tokens.surface },
                                                    '& input:focus': { bgcolor: tokens.surface },
                                                }}
                                            />
                                        </Tooltip>
                                        <Stack direction="row" alignItems="center" gap={0.75} sx={{ px: 0.75 }}>
                                            <Typography variant="caption" color="text.secondary" noWrap>
                                                {translate(`app.exports.group.${def.group}`)}
                                            </Typography>
                                            {def.perYear && <PerYearMark />}
                                            {def.mark && <ColumnMark label={def.mark} />}
                                        </Stack>
                                    </Box>
                                    <IconButton size="small" disabled={index === 0} onClick={() => move(index, -1)} aria-label={translate('app.exports.move_up')}>
                                        <ArrowUpwardRoundedIcon fontSize="small" />
                                    </IconButton>
                                    <IconButton
                                        size="small"
                                        disabled={index === definition.columns.length - 1}
                                        onClick={() => move(index, 1)}
                                        aria-label={translate('app.exports.move_down')}
                                    >
                                        <ArrowDownwardRoundedIcon fontSize="small" />
                                    </IconButton>
                                    <IconButton size="small" onClick={() => toggle(column.key)} aria-label={translate('app.exports.remove')}>
                                        <CloseRoundedIcon fontSize="small" />
                                    </IconButton>
                                </Stack>
                            );
                        })}
                    </Box>
                )}
            </Box>
        </Box>
    );
};

type Option = { id: string; label: string };

const MultiSelect = ({ label, placeholder, options, value, onChange, loading }: { label: string; placeholder: string; options: Option[]; value: string[]; onChange: (ids: string[]) => void; loading?: boolean }) => {
    const selected = value.map((id) => options.find((option) => option.id === id) ?? { id, label: '…' });
    return (
        <Autocomplete
            multiple
            size="small"
            options={options}
            value={selected}
            loading={loading}
            onChange={(_event, next) => onChange(next.map((option) => option.id))}
            isOptionEqualToValue={(option, current) => option.id === current.id}
            getOptionLabel={(option) => option.label}
            filterSelectedOptions
            renderInput={(params) => <TextField {...params} label={label} placeholder={value.length === 0 ? placeholder : undefined} />}
            sx={{ minWidth: 0 }}
        />
    );
};

const StatusChips = ({ label, codes, group, value, onChange }: { label: string; codes: readonly string[]; group: string; value: string[]; onChange: (codes: string[]) => void }) => {
    const translate = useTranslate();
    return (
        <Box sx={{ minWidth: 0 }}>
            <Typography variant="caption" color="text.secondary" component="div" sx={{ mb: 0.75, fontWeight: 600 }}>
                {label}
            </Typography>
            <Stack direction="row" gap={0.75} flexWrap="wrap">
                <ToggleChip label={translate('app.exports.filters.any_status')} dot={false} on={value.length === 0} onClick={() => onChange([])} />
                {codes.map((code) => (
                    <ToggleChip
                        key={code}
                        label={translate(`${group}.${code}`)}
                        on={value.includes(code)}
                        onClick={() => onChange(value.includes(code) ? value.filter((entry) => entry !== code) : [...value, code])}
                    />
                ))}
            </Stack>
        </Box>
    );
};

const FiltersPanel = ({
    definition,
    projects,
    onChange,
}: {
    definition: ExportDefinition;
    projects: { id: string; code: string | null; name: string }[];
    onChange: (filters: Partial<ExportFilters>) => void;
}) => {
    const translate = useTranslate();
    const level = levelOf(definition.level);
    const { filters } = definition;
    const applies = (key: FilterKey) => level.filters.includes(key);
    const partners = useGetList<{ id: string; name: string }>('partners', { pagination: { page: 1, perPage: 1000 }, sort: { field: 'name', order: 'ASC' } }, { enabled: applies('partners') });
    const practices = useGetList<{ id: string; code: string; name: string }>(
        'practices',
        { pagination: { page: 1, perPage: 1000 }, sort: { field: 'code', order: 'ASC' } },
        { enabled: applies('practices') },
    );
    const perYear = definition.columns.some((column) => COLUMN.get(column.key)?.perYear);
    const thisYear = new Date().getFullYear();
    const projectOptions = [...projects]
        .sort((a, b) => (a.code ?? a.name).localeCompare(b.code ?? b.name, 'fr', { numeric: true }))
        .map((project) => ({ id: project.id, label: project.code ? `${project.code} · ${project.name}` : project.name }));

    return (
        <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) minmax(0, 1fr)' }, alignItems: 'start' }}>
            <MultiSelect
                label={translate('app.exports.filters.projects')}
                placeholder={translate('app.exports.filters.all_projects')}
                options={projectOptions}
                value={filters.projects ?? []}
                onChange={(ids) => onChange({ projects: ids })}
                loading={projects.length === 0}
            />
            <MultiSelect
                label={translate('app.exports.filters.partners')}
                placeholder={translate('app.exports.filters.all_partners')}
                options={(partners.data ?? []).map((partner) => ({ id: String(partner.id), label: partner.name }))}
                value={filters.partners ?? []}
                onChange={(ids) => onChange({ partners: ids })}
                loading={partners.isPending}
            />
            <StatusChips
                label={translate('app.exports.filters.project_statuses')}
                codes={PROJECT_STATUSES}
                group="app.project_status"
                value={filters.projectStatuses ?? []}
                onChange={(codes) => onChange({ projectStatuses: codes })}
            />
            {applies('withdrawn') && (
                <FormControlLabel
                    control={<Switch checked={filters.withdrawn !== false} onChange={(event) => onChange({ withdrawn: event.target.checked ? undefined : false })} />}
                    label={
                        <Box>
                            <Typography sx={{ fontSize: 14, fontWeight: 600 }}>{translate('app.exports.filters.withdrawn')}</Typography>
                            <Typography variant="caption" color="text.secondary">
                                {translate('app.exports.filters.withdrawn_hint')}
                            </Typography>
                        </Box>
                    }
                    sx={{ mx: 0, alignItems: 'flex-start', '& .MuiSwitch-root': { mt: -0.5 } }}
                />
            )}
            {applies('practices') && (
                <MultiSelect
                    label={translate('app.exports.filters.practices')}
                    placeholder={translate('app.exports.filters.all_practices')}
                    options={(practices.data ?? []).map((practice) => ({ id: String(practice.id), label: `${practice.code} · ${practice.name}` }))}
                    value={filters.practices ?? []}
                    onChange={(ids) => onChange({ practices: ids })}
                    loading={practices.isPending}
                />
            )}
            {applies('practiceStatuses') && (
                <StatusChips
                    label={translate('app.exports.filters.practice_statuses')}
                    codes={PRACTICE_STATUSES}
                    group="app.practice_status"
                    value={filters.practiceStatuses ?? []}
                    onChange={(codes) => onChange({ practiceStatuses: codes })}
                />
            )}
            {applies('deliverableStatuses') && (
                <StatusChips
                    label={translate('app.exports.filters.deliverable_statuses')}
                    codes={DELIVERABLE_STATUSES}
                    group="app.exports.deliverable_status"
                    value={filters.deliverableStatuses ?? []}
                    onChange={(codes) => onChange({ deliverableStatuses: codes })}
                />
            )}
            {perYear && (
                <Box sx={{ minWidth: 0 }}>
                    <Typography variant="caption" color="text.secondary" component="div" sx={{ fontWeight: 600 }}>
                        {translate('app.exports.filters.years')}
                    </Typography>
                    <RadioGroup
                        row
                        value={filters.years ? 'range' : 'auto'}
                        onChange={(event) => onChange({ years: event.target.value === 'range' ? { from: thisYear, to: thisYear + 4 } : null })}
                    >
                        <FormControlLabel value="auto" control={<Radio size="small" />} label={translate('app.exports.filters.years_auto')} />
                        <FormControlLabel value="range" control={<Radio size="small" />} label={translate('app.exports.filters.years_range')} />
                    </RadioGroup>
                    {filters.years && (
                        <Stack direction="row" gap={1.5} sx={{ mt: 1 }}>
                            {(['from', 'to'] as const).map((end) => (
                                <TextField
                                    key={end}
                                    size="small"
                                    type="number"
                                    label={translate(`app.exports.filters.years_${end}`)}
                                    value={filters.years![end]}
                                    onChange={(event) => {
                                        const year = Number(event.target.value);
                                        if (!Number.isInteger(year) || year < 1990 || year > 2100) return;
                                        const next = { ...filters.years!, [end]: year };
                                        onChange({ years: { from: Math.min(next.from, next.to), to: Math.max(next.from, next.to) } });
                                    }}
                                    inputProps={{ min: 1990, max: 2100, step: 1 }}
                                    sx={{ width: 120 }}
                                />
                            ))}
                        </Stack>
                    )}
                </Box>
            )}
        </Box>
    );
};

const Preview = ({
    isPending,
    error,
    onRetry,
    hasColumns,
    table,
}: {
    isPending: boolean;
    error: unknown;
    onRetry: () => void;
    hasColumns: boolean;
    table: ReturnType<typeof buildTable> | null;
}) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const compact = useCompact();
    if (!hasColumns) return <Typography color="text.secondary">{translate('app.exports.preview_columns')}</Typography>;
    if (error) {
        return (
            <Alert
                severity="error"
                action={
                    <Button color="inherit" size="small" onClick={onRetry}>
                        {translate('app.exports.retry')}
                    </Button>
                }
            >
                {translate('app.exports.load_failed')}
            </Alert>
        );
    }
    if (isPending || !table) return <LinearProgress />;
    if (table.unavailable) return <Alert severity="info">{translate('app.exports.level_unavailable')}</Alert>;
    if (table.rows.length === 0) return <Typography color="text.secondary">{translate('app.exports.preview_empty')}</Typography>;

    if (compact) {
        // A phone never scrolls sideways: each row lists its columns as "heading value".
        return (
            <PhoneList>
                {table.rows.slice(0, PHONE_PREVIEW_ROWS).map((row, index) => (
                    <PhoneRow
                        key={index}
                        main={<Typography sx={{ fontWeight: 600, fontSize: 14.5, overflowWrap: 'anywhere' }}>{shown(row[0], table.columns[0], locale)}</Typography>}
                        details={table.columns.slice(1).map((column, position) => (
                            <PhoneDetail key={`${column.key}:${position}`} label={column.header}>
                                {shown(row[position + 1], column, locale)}
                            </PhoneDetail>
                        ))}
                    />
                ))}
            </PhoneList>
        );
    }

    return (
        <TableFrame minWidth={Math.max(table.columns.length * 150, 600)}>
            <TableHead>
                <TableRow>
                    {table.columns.map((column, index) => (
                        <TableCell key={`${column.key}:${index}`} className={index === 0 ? 'pinned' : column.type === 'text' || column.type === 'date' ? undefined : 'num'} sx={{ width: 150 }}>
                            {column.header}
                        </TableCell>
                    ))}
                </TableRow>
            </TableHead>
            <TableBody>
                {table.rows.map((row, rowIndex) => (
                    <TableRow key={rowIndex}>
                        {row.map((value, index) => {
                            const column = table.columns[index];
                            return (
                                <TableCell
                                    key={index}
                                    className={index === 0 ? 'pinned' : column.type === 'text' || column.type === 'date' ? undefined : 'num'}
                                    sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                                    title={typeof value === 'string' ? value : undefined}
                                >
                                    {shown(value, column, locale)}
                                </TableCell>
                            );
                        })}
                    </TableRow>
                ))}
            </TableBody>
        </TableFrame>
    );
};

const SaveDialog = ({
    mode,
    template,
    definition,
    onClose,
    onSaved,
}: {
    mode: 'update' | 'create';
    template: ExportTemplate | null;
    definition: ExportDefinition;
    onClose: () => void;
    onSaved: (id: string) => void;
}) => {
    const translate = useTranslate();
    const notify = useNotify();
    const rights = useTemplateRights();
    const [create] = useCreate();
    const [update] = useUpdate();
    const editing = mode === 'update' && template !== null;
    const [name, setName] = useState(editing ? template.name : template ? translate('app.exports.copy_name', { name: template.name }) : '');
    const [description, setDescription] = useState(editing ? (template.description ?? '') : (template?.description ?? ''));
    const [shared, setShared] = useState(editing ? template.shared : false);
    const [problem, setProblem] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    // Someone else's shared template stays shared: making it personal would hand it to nobody (the database refuses).
    const shareLocked = editing && template.shared && template.created_by !== rights.userId;

    const save = async () => {
        if (!name.trim()) {
            setProblem(translate('ra.validation.required'));
            return;
        }
        setBusy(true);
        setProblem(null);
        const data = { name: name.trim(), description: description.trim() || null, shared: rights.canShare ? shared : editing ? template.shared : false, definition: writeDefinition(definition) };
        try {
            if (editing) {
                await update('export_templates', { id: template.id, data, previousData: template }, { mutationMode: 'pessimistic', returnPromise: true });
                onSaved(template.id);
            } else {
                const created = await create('export_templates', { data: { ...data, organization_id: rights.organizationId } }, { returnPromise: true });
                onSaved(String((created as { id: string }).id));
            }
        } catch (error) {
            if (isNameTaken(error)) setProblem(translate('app.exports.name_taken'));
            else notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });
        } finally {
            setBusy(false);
        }
    };

    return (
        <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="sm">
            <DialogTitle>{translate('app.exports.save_title')}</DialogTitle>
            <DialogContent>
                <Stack gap={2} sx={{ pt: 1 }}>
                    <TextField
                        autoFocus
                        required
                        label={translate('app.exports.name')}
                        value={name}
                        onChange={(event) => {
                            setName(event.target.value);
                            setProblem(null);
                        }}
                        error={Boolean(problem)}
                        helperText={problem ?? ' '}
                        inputProps={{ maxLength: 120 }}
                        onKeyDown={(event) => {
                            if (event.key === 'Enter') void save();
                        }}
                    />
                    <TextField
                        label={translate('app.exports.description')}
                        value={description}
                        onChange={(event) => setDescription(event.target.value)}
                        multiline
                        minRows={2}
                        inputProps={{ maxLength: 1000 }}
                    />
                    {rights.canShare ? (
                        <FormControlLabel
                            control={<Switch checked={shared} disabled={shareLocked} onChange={(event) => setShared(event.target.checked)} />}
                            label={
                                <Box>
                                    <Typography sx={{ fontSize: 14, fontWeight: 600 }}>{translate('app.exports.share')}</Typography>
                                    <Typography variant="caption" color="text.secondary">
                                        {translate(shared ? 'app.exports.share_hint' : 'app.exports.personal_hint')}
                                    </Typography>
                                </Box>
                            }
                            sx={{ mx: 0, alignItems: 'flex-start', '& .MuiSwitch-root': { mt: -0.5 } }}
                        />
                    ) : (
                        <Typography variant="body2" color="text.secondary">
                            {translate(editing && template.shared ? 'app.exports.share_hint' : 'app.exports.personal_hint')}
                        </Typography>
                    )}
                </Stack>
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose} disabled={busy}>
                    {translate('app.exports.cancel')}
                </Button>
                <Button variant="contained" onClick={save} disabled={busy} startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <SaveRoundedIcon />}>
                    {translate('app.exports.save')}
                </Button>
            </DialogActions>
        </Dialog>
    );
};
