import { useState } from 'react';
import {
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    Tooltip,
    Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import { useFormState } from 'react-hook-form';
import {
    TextInput,
    maxLength,
    minValue,
    required,
    useCanAccess,
    useCreate,
    useDelete,
    useGetList,
    useLocaleState,
    useNotify,
    useRecordContext,
    useRefresh,
    useTranslate,
    useUpdate,
    type RaRecord,
} from 'react-admin';
import { AddAnotherSwitch, SavedChips, useAddAnother } from '../common/AddAnother';
import { useConfirm } from '../common/confirm';
import { PhoneList, PhoneRow } from '../common/DataTable';
import { DecimalInput } from '../common/DecimalInput';
import { Form, FormErrorSummary } from '../common/Form';
import { FormGrid, SectionCard } from '../common/SectionCard';
import { YearInput } from '../common/YearInput';
import { useCompact } from '../compact/useCompact';
import { FARM_INPUT_FIELDS } from '../domain';
import { InputsIcon } from '../icons';
import { formatNumber } from '../lib/format';
import { useSuggestedYears } from './suggestedYear';

type InputsRow = RaRecord & { farm_id: string; year: number; notes: string | null } & Record<string, number | null>;

const GROUPS = [
    { key: 'nitrogen', emoji: '🌱', fields: ['synthetic_n_kg', 'organic_n_kg'] },
    { key: 'amendments', emoji: '🪨', fields: ['urea_t', 'limestone_t', 'dolomite_t'] },
    { key: 'fuels', emoji: '⛽', fields: ['diesel_l', 'gasoline_l', 'propane_l'] },
] as const;

const unitOf = (source: string) => FARM_INPUT_FIELDS.find((field) => field.source === source)?.unit ?? '';

const SaveActions = ({ onClose, addAnother }: { onClose: () => void; addAnother?: { on: boolean; set: (on: boolean) => void } }) => {
    const translate = useTranslate();
    const { isSubmitting } = useFormState();
    return (
        <DialogActions sx={{ px: 3, pb: 2 }}>
            <FormErrorSummary />
            {addAnother && <AddAnotherSwitch checked={addAnother.on} onChange={addAnother.set} label="app.inputs.add_another" />}
            <Button onClick={onClose} color="inherit">
                {translate('ra.action.cancel')}
            </Button>
            <Button type="submit" variant="contained" disabled={isSubmitting}>
                {translate('ra.action.save')}
            </Button>
        </DialogActions>
    );
};

/** The first year after this one that has no inputs yet. */
const nextFreeYear = (year: number, taken: Set<number>) => {
    let next = year + 1;
    while (taken.has(next) && next < 2100) next += 1;
    return next;
};

/** Adds a year's inputs (or edits them). Also opened from the estimate dialog, to add a year on the spot. */
export const InputsDialog = ({
    farmId,
    row,
    defaultYear,
    takenYears,
    onClose,
}: {
    farmId: string;
    row: InputsRow | null;
    defaultYear: number;
    /** The years that already have inputs: the next one proposed skips them. */
    takenYears: number[];
    onClose: () => void;
}) => {
    const translate = useTranslate();
    const notify = useNotify();
    const refresh = useRefresh();
    const [create] = useCreate();
    const [update] = useUpdate();
    const [addAnother, setAddAnother] = useAddAnother('farm_inputs');
    // Years saved since the dialog opened, and the fresh form for the next one.
    const [saved, setSaved] = useState<number[]>([]);
    const [start, setStart] = useState({ round: 0, year: defaultYear });

    const handleSubmit = (values: Record<string, unknown>) =>
        new Promise<void>((resolve) => {
            // An emptied quantity is zero: the column does not take null.
            const cleaned = Object.fromEntries(
                Object.entries(values).map(([key, value]) =>
                    FARM_INPUT_FIELDS.some((field) => field.source === key) && (value === null || value === '') ? [key, 0] : [key, value],
                ),
            );
            const done = {
                onSuccess: () => {
                    notify(row ? 'ra.notification.updated' : 'ra.notification.created', { type: 'success', messageArgs: { smart_count: 1 } });
                    refresh();
                    if (!row && addAnother) {
                        const year = Number(cleaned.year);
                        setSaved((years) => [...years, year]);
                        setStart((current) => ({ round: current.round + 1, year: nextFreeYear(year, new Set([...takenYears, ...saved, year])) }));
                    } else onClose();
                    resolve();
                },
                onError: (error: unknown) => {
                    notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });
                    resolve();
                },
            };
            if (row) update('farm_inputs', { id: row.id, data: cleaned, previousData: row }, { mutationMode: 'pessimistic', ...done });
            else create('farm_inputs', { data: { ...cleaned, farm_id: farmId } }, done);
        });

    return (
        <Dialog open onClose={onClose} fullWidth maxWidth="md">
            <Form key={start.round} record={row ?? { year: start.year }} onSubmit={handleSubmit} resource="farm_inputs">
                <DialogTitle>{translate(row ? 'app.inputs.edit' : 'app.inputs.add')}</DialogTitle>
                <DialogContent>
                    <SavedChips labels={saved.map(String)} />
                    <FormGrid columns={3}>
                        <YearInput source="year" validate={required()} />
                    </FormGrid>
                    {GROUPS.map((group) => (
                        <Box key={group.key} sx={{ mt: 1 }}>
                            <Typography variant="body2" sx={{ fontWeight: 700, mb: 0.5 }}>
                                <span aria-hidden>{group.emoji}</span> {translate(`app.inputs.group.${group.key}`)}
                            </Typography>
                            <FormGrid columns={3}>
                                {group.fields.map((source) => (
                                    <DecimalInput key={source} source={source} unit={unitOf(source)} validate={minValue(0)} />
                                ))}
                            </FormGrid>
                        </Box>
                    ))}
                    <TextInput source="notes" multiline minRows={2} validate={maxLength(2000)} />
                    <Typography variant="caption" color="text.secondary">
                        {translate('app.inputs.hint')}
                    </Typography>
                </DialogContent>
                <SaveActions onClose={onClose} addAnother={row ? undefined : { on: addAnother, set: setAddAnother }} />
            </Form>
        </Dialog>
    );
};

/** Fertilisers, amendments and fuels, per year: the N2O and CO2 side of the farm. */
export const FarmInputsPanel = () => {
    const farm = useRecordContext();
    const translate = useTranslate();
    const confirm = useConfirm();
    const notify = useNotify();
    const refresh = useRefresh();
    const [locale] = useLocaleState();
    const [editing, setEditing] = useState<InputsRow | null | undefined>(undefined);
    const [remove] = useDelete();
    const { canAccess } = useCanAccess({ resource: 'farm_inputs', action: 'create' });
    const { data: rows = [] } = useGetList<InputsRow>(
        'farm_inputs',
        { filter: { farm_id: farm?.id }, pagination: { page: 1, perPage: 100 }, sort: { field: 'year', order: 'DESC' } },
        { enabled: Boolean(farm) },
    );
    const suggestedYears = useSuggestedYears(farm?.id);
    const phone = useCompact();
    if (!farm) return null;

    const handleDelete = async (row: InputsRow) => {
        if (!(await confirm(translate('app.inputs.confirm_delete', { year: row.year }), { confirm: 'ra.action.delete', danger: true }))) return;
        remove('farm_inputs', { id: row.id, previousData: row }, { mutationMode: 'pessimistic', onSuccess: () => refresh(), onError: () => notify('app.errors.not_allowed', { type: 'error' }) });
    };

    const rowActions = (row: InputsRow) => (
        <>
            <Tooltip title={translate('ra.action.edit')}>
                <IconButton size="small" onClick={() => setEditing(row)} aria-label={translate('ra.action.edit')}>
                    <EditOutlinedIcon fontSize="small" />
                </IconButton>
            </Tooltip>
            <Tooltip title={translate('ra.action.delete')}>
                <IconButton size="small" color="error" onClick={() => handleDelete(row)} aria-label={translate('ra.action.delete')}>
                    <DeleteOutlineIcon fontSize="small" />
                </IconButton>
            </Tooltip>
        </>
    );

    return (
        <SectionCard
            title="app.tabs.inputs"
            icon={<InputsIcon />}
            subtitle={translate('app.inputs.subtitle')}
            action={
                canAccess && (
                    <Button variant="contained" startIcon={<AddIcon />} onClick={() => setEditing(null)}>
                        {translate('app.inputs.add')}
                    </Button>
                )
            }
        >
            {rows.length === 0 ? (
                <Box sx={{ py: 5, textAlign: 'center' }}>
                    <Typography sx={{ fontSize: 32, lineHeight: 1 }} aria-hidden>
                        🌱 🪨 ⛽
                    </Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
                        {translate('app.inputs.empty')}
                    </Typography>
                </Box>
            ) : phone ? (
                // A phone: one line per year, only the inputs it has, nothing to scroll sideways.
                <PhoneList>
                    {rows.map((row) => (
                        <PhoneRow
                            key={row.id}
                            main={<Box sx={{ fontWeight: 800, fontSize: 15 }}>{row.year}</Box>}
                            details={FARM_INPUT_FIELDS.filter((field) => Number(row[field.source])).map((field) => (
                                <span key={field.source}>
                                    {translate(`app.inputs.short.${field.source}`)}{' '}
                                    <Box component="span" sx={{ color: 'text.primary', fontWeight: 600 }}>
                                        {formatNumber(Number(row[field.source]), locale, 2)}
                                    </Box>{' '}
                                    {field.unit}
                                </span>
                            ))}
                            end={canAccess ? rowActions(row) : undefined}
                        />
                    ))}
                </PhoneList>
            ) : (
                <Box sx={{ overflowX: 'auto' }}>
                    <Table size="small">
                        <TableHead>
                            <TableRow>
                                <TableCell>{translate('resources.farm_inputs.fields.year')}</TableCell>
                                {FARM_INPUT_FIELDS.map((field) => (
                                    <TableCell key={field.source} align="right">
                                        {translate(`app.inputs.short.${field.source}`)} ({field.unit})
                                    </TableCell>
                                ))}
                                <TableCell />
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {rows.map((row) => (
                                <TableRow key={row.id} hover>
                                    <TableCell sx={{ fontWeight: 800 }}>{row.year}</TableCell>
                                    {FARM_INPUT_FIELDS.map((field) => (
                                        <TableCell key={field.source} align="right" sx={{ fontVariantNumeric: 'tabular-nums', color: Number(row[field.source]) ? 'text.primary' : 'text.disabled' }}>
                                            {Number(row[field.source]) ? formatNumber(Number(row[field.source]), locale, 2) : '—'}
                                        </TableCell>
                                    ))}
                                    <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                                        {canAccess && rowActions(row)}
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </Box>
            )}
            {editing !== undefined && (
                <InputsDialog
                    farmId={String(farm.id)}
                    row={editing}
                    defaultYear={suggestedYears.inputs}
                    takenYears={rows.map((row) => Number(row.year))}
                    onClose={() => setEditing(undefined)}
                />
            )}
        </SectionCard>
    );
};
