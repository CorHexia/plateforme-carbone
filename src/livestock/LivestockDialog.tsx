import { useState } from 'react';
import {
    Box,
    Button,
    ButtonBase,
    CircularProgress,
    Collapse,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormHelperText,
    IconButton,
    Stack,
    Tooltip,
    Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import NotesRoundedIcon from '@mui/icons-material/NotesRounded';
import { useFormContext, useFormState, useWatch } from 'react-hook-form';
import {
    SelectInput,
    TextInput,
    maxLength,
    minValue,
    required,
    ValidationError,
    useDataProvider,
    useDelete,
    useInput,
    useNotify,
    useRefresh,
    useTranslate,
    useUpdate,
    type RaRecord,
} from 'react-admin';
import { useConfirm } from '../common/confirm';
import { DecimalInput } from '../common/DecimalInput';
import { Form, FormErrorSummary } from '../common/Form';
import { FormGrid } from '../common/SectionCard';
import { YearInput } from '../common/YearInput';
import {
    CATEGORY_EMOJI,
    DEFAULT_MANURE_SYSTEM,
    LIVESTOCK_CATEGORIES,
    MANURE_SYSTEMS,
    choices,
    type LivestockCategory,
} from '../domain';
import { tint, tokens } from '../theme';

export type LivestockRow = RaRecord & {
    farm_id: string;
    year: number;
    category_code: LivestockCategory;
    head_count: number;
    manure_system: string;
    notes: string | null;
};

const tileSx = (on: boolean, compact: boolean) => ({
    flexDirection: 'column',
    gap: 0.5,
    p: compact ? 1 : 1.25,
    minHeight: compact ? 76 : 92,
    borderRadius: 3,
    border: '1.5px solid',
    borderColor: on ? 'primary.main' : tokens.border,
    bgcolor: on ? tint(tokens.primary, 8) : 'background.paper',
    boxShadow: on ? `0 0 0 3px ${tint(tokens.primary, 12)}` : 'none',
    transition: 'all 0.15s ease',
    '&:hover': { borderColor: 'primary.main', transform: 'translateY(-1px)' },
    '&.Mui-disabled': { opacity: 0.55 },
});

const tileGrid = (compact: boolean) => ({
    display: 'grid',
    gridTemplateColumns: `repeat(auto-fill, minmax(min(${compact ? 84 : 118}px, 100%), 1fr))`,
    gap: 1,
});

/** The animal categories as tiles with their emoji: one to pick, for an edited row. */
const CategoryTiles = () => {
    const translate = useTranslate();
    const { field, fieldState } = useInput({ source: 'category_code', validate: required() });
    const { setValue, getFieldState } = useFormContext();
    return (
        <Box className="ra-input ra-input-category_code" data-label={translate('resources.livestock_inventories.fields.category_code')} sx={{ mb: 2 }}>
            <Typography variant="body2" sx={{ fontWeight: 600, color: fieldState.invalid ? 'error.main' : 'text.secondary', mb: 1 }}>
                {translate('resources.livestock_inventories.fields.category_code')} *
            </Typography>
            <Box sx={tileGrid(false)}>
                {LIVESTOCK_CATEGORIES.map((code) => {
                    const on = field.value === code;
                    return (
                        <ButtonBase
                            key={code}
                            onClick={() => {
                                field.onChange(code);
                                // A fitting manure system, unless the user already chose one.
                                if (!getFieldState('manure_system').isDirty) {
                                    setValue('manure_system', DEFAULT_MANURE_SYSTEM[code], { shouldDirty: false });
                                }
                            }}
                            aria-pressed={on}
                            sx={tileSx(on, false)}
                        >
                            <Box component="span" sx={{ fontSize: 30, lineHeight: 1 }} aria-hidden>
                                {CATEGORY_EMOJI[code]}
                            </Box>
                            <Typography variant="caption" sx={{ fontWeight: on ? 800 : 600, lineHeight: 1.2, textAlign: 'center' }}>
                                {translate(`app.category_short.${code}`)}
                            </Typography>
                        </ButtonBase>
                    );
                })}
            </Box>
            {fieldState.invalid && <FormHelperText error>{translate('ra.validation.required')}</FormHelperText>}
        </Box>
    );
};

const ManureHint = () => {
    const translate = useTranslate();
    const system = useWatch({ name: 'manure_system' });
    return system ? (
        <FormHelperText sx={{ mt: -0.5, mb: 1.5, mx: 0.5 }}>{translate(`app.manure_hint.${system}`, { _: '' })}</FormHelperText>
    ) : null;
};

const Actions = ({ onClose, onDelete, deleting }: { onClose: () => void; onDelete?: () => void; deleting: boolean }) => {
    const translate = useTranslate();
    const { isSubmitting } = useFormState();
    return (
        <DialogActions sx={{ px: 3, pb: 2 }}>
            <FormErrorSummary />
            {onDelete && (
                <Button color="error" startIcon={deleting ? <CircularProgress size={16} /> : <DeleteOutlineIcon />} onClick={onDelete} disabled={deleting} sx={{ mr: 'auto' }}>
                    {translate('ra.action.delete')}
                </Button>
            )}
            <Button onClick={onClose} color="inherit">
                {translate('ra.action.cancel')}
            </Button>
            <Button type="submit" variant="contained" disabled={isSubmitting}>
                {translate('ra.action.save')}
            </Button>
        </DialogActions>
    );
};

const fail = (notify: ReturnType<typeof useNotify>) => (error: unknown) =>
    notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });

/** Edits one category of animals for one year. */
const LivestockEditDialog = ({ row, onClose }: { row: LivestockRow; onClose: () => void }) => {
    const translate = useTranslate();
    const confirm = useConfirm();
    const notify = useNotify();
    const refresh = useRefresh();
    const [update] = useUpdate();
    const [remove, { isPending: deleting }] = useDelete();

    const handleSubmit = (values: Record<string, unknown>) =>
        new Promise<void>((resolve) =>
            update(
                'livestock_inventories',
                { id: row.id, data: values, previousData: row },
                {
                    mutationMode: 'pessimistic',
                    onSuccess: () => {
                        notify('ra.notification.updated', { type: 'success', messageArgs: { smart_count: 1 } });
                        refresh();
                        onClose();
                        resolve();
                    },
                    onError: (error: unknown) => {
                        fail(notify)(error);
                        resolve();
                    },
                },
            ),
        );

    const handleDelete = async () => {
        if (!(await confirm(translate('app.livestock.confirm_delete'), { confirm: 'ra.action.delete', danger: true }))) return;
        remove(
            'livestock_inventories',
            { id: row.id, previousData: row },
            {
                mutationMode: 'pessimistic',
                onSuccess: () => {
                    notify('ra.notification.deleted', { type: 'success', messageArgs: { smart_count: 1 } });
                    refresh();
                    onClose();
                },
                onError: fail(notify),
            },
        );
    };

    return (
        <Dialog open onClose={onClose} fullWidth maxWidth="md">
            <Form record={row} onSubmit={handleSubmit} resource="livestock_inventories">
                <DialogTitle>{translate('app.livestock.edit')}</DialogTitle>
                <DialogContent>
                    <CategoryTiles />
                    <FormGrid>
                        <YearInput source="year" validate={required()} />
                        <DecimalInput
                            source="head_count"
                            unit={translate('app.livestock.heads_unit')}
                            validate={[required(), minValue(0)]}
                            helperText="app.livestock.head_count_hint"
                        />
                    </FormGrid>
                    <SelectInput source="manure_system" choices={choices(MANURE_SYSTEMS, 'app.manure_system')} validate={required()} helperText={false} />
                    <ManureHint />
                    <TextInput source="notes" multiline minRows={2} validate={maxLength(2000)} />
                </DialogContent>
                <Actions onClose={onClose} onDelete={handleDelete} deleting={deleting} />
            </Form>
        </Dialog>
    );
};

// Adding: several categories for one year at once ------------------------------------------

type BatchItem = { head_count?: number | null; manure_system?: string | null; notes?: string | null };
type BatchValues = { year: number | null; picked: LivestockCategory[]; items: Partial<Record<LivestockCategory, BatchItem>> };

/** The categories a year already holds, which the database takes once each. */
const takenIn = (existing: LivestockRow[], year: unknown) =>
    new Set(existing.filter((row) => row.year === Number(year)).map((row) => row.category_code));

const inOrder = (codes: Iterable<LivestockCategory>) => {
    const set = new Set(codes);
    return LIVESTOCK_CATEGORIES.filter((code) => set.has(code));
};

/** Tiles to tick several categories; the ones the year already holds are greyed out. */
const PickTiles = ({ existing }: { existing: LivestockRow[] }) => {
    const translate = useTranslate();
    const { setValue, getValues } = useFormContext();
    const year = useWatch({ name: 'year' });
    const taken = takenIn(existing, year);
    const { field, fieldState } = useInput({
        source: 'picked',
        defaultValue: [],
        validate: (value: unknown, values: Record<string, unknown>) => {
            const picked = Array.isArray(value) ? (value as LivestockCategory[]) : [];
            if (picked.length === 0) return 'app.livestock.pick_one';
            if (picked.some((code) => takenIn(existing, values.year).has(code))) return { message: 'app.livestock.already_error', args: { year: values.year } };
            return undefined;
        },
    });
    const picked: LivestockCategory[] = Array.isArray(field.value) ? field.value : [];

    const toggle = (code: LivestockCategory) => {
        if (picked.includes(code)) {
            field.onChange(picked.filter((item) => item !== code));
            return;
        }
        // A fitting manure system to start from; values typed earlier come back.
        if (!getValues(`items.${code}.manure_system`)) setValue(`items.${code}.manure_system`, DEFAULT_MANURE_SYSTEM[code]);
        field.onChange(inOrder([...picked, code]));
    };

    return (
        <Box className="ra-input ra-input-picked" data-label={translate('resources.livestock_inventories.fields.category_code')} sx={{ mb: 2 }}>
            <Typography variant="body2" sx={{ fontWeight: 600, color: fieldState.invalid ? 'error.main' : 'text.secondary', mb: 1 }}>
                {translate('app.livestock.pick_hint')}
            </Typography>
            <Box sx={tileGrid(true)}>
                {LIVESTOCK_CATEGORIES.map((code) => {
                    const on = picked.includes(code);
                    const clash = taken.has(code);
                    return (
                        <ButtonBase
                            key={code}
                            onClick={() => toggle(code)}
                            disabled={clash && !on}
                            aria-pressed={on}
                            sx={[tileSx(on, true), clash && on ? { borderColor: 'error.main', boxShadow: 'none' } : {}]}
                        >
                            <Box component="span" sx={{ fontSize: 24, lineHeight: 1 }} aria-hidden>
                                {CATEGORY_EMOJI[code]}
                            </Box>
                            <Typography variant="caption" sx={{ fontWeight: on ? 800 : 600, lineHeight: 1.2, textAlign: 'center' }}>
                                {translate(`app.category_short.${code}`)}
                            </Typography>
                            {clash && (
                                <Typography variant="caption" sx={{ fontSize: 10.5, lineHeight: 1.1, color: on ? 'error.main' : 'text.secondary' }}>
                                    {translate('app.livestock.already')}
                                </Typography>
                            )}
                        </ButtonBase>
                    );
                })}
            </Box>
            {fieldState.invalid && fieldState.error?.message && (
                <FormHelperText error>
                    <ValidationError error={fieldState.error.message} />
                </FormHelperText>
            )}
        </Box>
    );
};

/** One picked category: its head count and manure system on one line, a note if wanted. */
const BatchLine = ({ code, onRemove }: { code: LivestockCategory; onRemove: () => void }) => {
    const translate = useTranslate();
    const base = `items.${code}`;
    const system = useWatch({ name: `${base}.manure_system` });
    const note = useWatch({ name: `${base}.notes` });
    const [notesOpen, setNotesOpen] = useState(Boolean(note));
    return (
        <Box
            sx={{
                p: 1.25,
                pl: 1.5,
                borderRadius: 2.5,
                border: `1px solid ${tokens.divider}`,
                bgcolor: tokens.surface,
                '& .MuiFormControl-root': { m: 0 },
            }}
        >
            <Box
                sx={{
                    display: 'grid',
                    gridTemplateColumns: { xs: 'minmax(0, 1fr) auto', sm: 'minmax(130px, 0.9fr) minmax(120px, 0.8fr) minmax(0, 1.6fr) auto' },
                    columnGap: 1.5,
                    rowGap: 1,
                    alignItems: 'start',
                }}
            >
                <Stack direction="row" alignItems="center" gap={1} sx={{ minWidth: 0, minHeight: 40, pt: { sm: 0.5 } }}>
                    <Box component="span" sx={{ fontSize: 24, lineHeight: 1 }} aria-hidden>
                        {CATEGORY_EMOJI[code]}
                    </Box>
                    <Typography variant="body2" sx={{ fontWeight: 700, lineHeight: 1.2 }}>
                        {translate(`app.category_short.${code}`)}
                    </Typography>
                </Stack>
                <Stack direction="row" sx={{ gridColumn: { xs: 2, sm: 4 }, gridRow: 1, pt: { sm: 0.5 } }}>
                    <Tooltip title={translate('resources.livestock_inventories.fields.notes')}>
                        <IconButton
                            size="small"
                            onClick={() => setNotesOpen((open) => !open)}
                            aria-pressed={notesOpen}
                            color={notesOpen || note ? 'primary' : 'default'}
                        >
                            <NotesRoundedIcon fontSize="small" />
                        </IconButton>
                    </Tooltip>
                    <Tooltip title={translate('app.livestock.unpick')}>
                        <IconButton size="small" onClick={onRemove}>
                            <CloseIcon fontSize="small" />
                        </IconButton>
                    </Tooltip>
                </Stack>
                <Box sx={{ gridColumn: { xs: '1 / -1', sm: 2 }, minWidth: 0 }}>
                    <DecimalInput
                        source={`${base}.head_count`}
                        label="resources.livestock_inventories.fields.head_count"
                        unit={translate('app.livestock.heads_unit')}
                        validate={[required(), minValue(0)]}
                        helperText={false}
                    />
                </Box>
                <Box sx={{ gridColumn: { xs: '1 / -1', sm: 3 }, minWidth: 0 }}>
                    <SelectInput
                        source={`${base}.manure_system`}
                        label="resources.livestock_inventories.fields.manure_system"
                        choices={choices(MANURE_SYSTEMS, 'app.manure_system')}
                        validate={required()}
                        helperText={system ? translate(`app.manure_hint.${system}`, { _: '' }) || false : false}
                    />
                </Box>
            </Box>
            <Collapse in={notesOpen} unmountOnExit>
                <TextInput source={`${base}.notes`} label="resources.livestock_inventories.fields.notes" multiline minRows={1} validate={maxLength(2000)} helperText={false} sx={{ mt: 1.25 }} />
            </Collapse>
        </Box>
    );
};

const BatchLines = () => {
    const { setValue } = useFormContext();
    const picked: LivestockCategory[] = useWatch({ name: 'picked' }) ?? [];
    if (picked.length === 0) return null;
    return (
        <Stack gap={1} sx={{ mb: 1 }}>
            {picked.map((code) => (
                <BatchLine
                    key={code}
                    code={code}
                    onRemove={() =>
                        setValue(
                            'picked',
                            picked.filter((item) => item !== code),
                            { shouldValidate: false, shouldDirty: true },
                        )
                    }
                />
            ))}
        </Stack>
    );
};

/** Fills the form from the latest year before the chosen one: same animals, same manure. */
const CopyPreviousYear = ({ existing }: { existing: LivestockRow[] }) => {
    const translate = useTranslate();
    const { setValue, getValues } = useFormContext();
    const year = Number(useWatch({ name: 'year' }));
    const earlier = existing.filter((row) => row.year < year);
    if (!Number.isFinite(year) || earlier.length === 0) return null;
    const from = Math.max(...earlier.map((row) => row.year));
    const taken = takenIn(existing, year);
    const source = earlier.filter((row) => row.year === from && !taken.has(row.category_code));
    if (source.length === 0) return null;

    const copy = () => {
        for (const row of source) {
            setValue(`items.${row.category_code}`, { head_count: Number(row.head_count), manure_system: row.manure_system, notes: getValues(`items.${row.category_code}.notes`) ?? null });
        }
        const picked: LivestockCategory[] = getValues('picked') ?? [];
        setValue('picked', inOrder([...picked, ...source.map((row) => row.category_code)]), { shouldDirty: true, shouldValidate: true });
    };

    return (
        <Tooltip title={translate('app.livestock.copy_hint', { year: from })}>
            <Button size="small" startIcon={<ContentCopyRoundedIcon />} onClick={copy} sx={{ alignSelf: 'center', whiteSpace: 'nowrap' }}>
                {translate('app.livestock.copy_from', { year: from })}
            </Button>
        </Tooltip>
    );
};

const BatchActions = ({ onClose }: { onClose: () => void }) => {
    const translate = useTranslate();
    const { isSubmitting } = useFormState();
    const picked: LivestockCategory[] = useWatch({ name: 'picked' }) ?? [];
    return (
        <DialogActions sx={{ px: 3, pb: 2 }}>
            <FormErrorSummary />
            <Button onClick={onClose} color="inherit" disabled={isSubmitting}>
                {translate('ra.action.cancel')}
            </Button>
            <Button type="submit" variant="contained" disabled={isSubmitting} startIcon={isSubmitting ? <CircularProgress size={16} color="inherit" /> : undefined}>
                {picked.length > 1 ? translate('app.livestock.save_count', { smart_count: picked.length }) : translate('ra.action.save')}
            </Button>
        </DialogActions>
    );
};

/**
 * Adds the animals of one year: tick every category the farm keeps, then type
 * each one's head count and manure system on its own line. One save creates
 * them all. If some fail, the saved ones leave the form and the others stay.
 */
const LivestockBatchDialog = ({ farmId, existing, defaultYear, onClose }: { farmId: string; existing: LivestockRow[]; defaultYear: number; onClose: () => void }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const refresh = useRefresh();
    const dataProvider = useDataProvider();
    const [start, setStart] = useState<{ round: number; record: BatchValues }>({ round: 0, record: { year: defaultYear, picked: [], items: {} } });

    const handleSubmit = async (raw: Record<string, unknown>) => {
        const values = raw as BatchValues;
        const year = Number(values.year);
        const failed: LivestockCategory[] = [];
        let saved = 0;
        let lastError: unknown = null;
        for (const code of inOrder(values.picked ?? [])) {
            const item = values.items?.[code] ?? {};
            try {
                await dataProvider.create('livestock_inventories', {
                    data: {
                        farm_id: farmId,
                        year,
                        category_code: code,
                        head_count: item.head_count,
                        manure_system: item.manure_system || DEFAULT_MANURE_SYSTEM[code],
                        notes: item.notes?.trim() ? item.notes.trim() : null,
                    },
                });
                saved += 1;
            } catch (error) {
                failed.push(code);
                lastError = error;
            }
        }
        if (saved > 0) refresh();
        if (failed.length === 0) {
            notify('app.livestock.created', { type: 'success', messageArgs: { smart_count: saved } });
            onClose();
            return;
        }
        notify('app.livestock.partly_saved', {
            type: 'error',
            messageArgs: {
                categories: failed.map((code) => translate(`app.category_short.${code}`)).join(', '),
                error: lastError instanceof Error ? lastError.message : translate('ra.notification.http_error'),
            },
        });
        setStart((current) => ({ round: current.round + 1, record: { year, picked: failed, items: values.items ?? {} } }));
    };

    return (
        // Held at the top: picking a category adds a line, and a centred dialog would slide the tiles under the pointer.
        <Dialog open onClose={onClose} fullWidth maxWidth="md" sx={{ '& .MuiDialog-container': { alignItems: 'flex-start' } }}>
            <Form key={start.round} record={start.record} onSubmit={handleSubmit} resource="livestock_inventories">
                <DialogTitle>{translate('app.livestock.add')}</DialogTitle>
                <DialogContent>
                    <Stack direction="row" flexWrap="wrap" columnGap={2} rowGap={0.5} alignItems="flex-start" sx={{ mb: 1 }}>
                        <Box sx={{ width: 160 }}>
                            <YearInput source="year" validate={required()} helperText={false} />
                        </Box>
                        <Box sx={{ pt: 1 }}>
                            <CopyPreviousYear existing={existing} />
                        </Box>
                    </Stack>
                    <PickTiles existing={existing} />
                    <BatchLines />
                </DialogContent>
                <BatchActions onClose={onClose} />
            </Form>
        </Dialog>
    );
};

type Props = {
    farmId: string;
    /** The row to edit; without one the dialog adds rows. */
    row?: LivestockRow | null;
    /** The farm's rows: a category is taken once per year. */
    existing: LivestockRow[];
    defaultYear: number;
    onClose: () => void;
};

/** Adds animals (several categories at once) or edits one row. */
export const LivestockDialog = ({ farmId, row, existing, defaultYear, onClose }: Props) =>
    row ? <LivestockEditDialog row={row} onClose={onClose} /> : <LivestockBatchDialog farmId={farmId} existing={existing} defaultYear={defaultYear} onClose={onClose} />;

