import { useState, type ReactNode } from 'react';
import {
    Box,
    Button,
    Chip,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    Stack,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    ToggleButton,
    ToggleButtonGroup,
    Tooltip,
    Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import { useFormState, useWatch } from 'react-hook-form';
import {
    RadioButtonGroupInput,
    SelectInput,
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
import { Link } from 'react-router-dom';
import { useConfirm } from '../common/confirm';
import { PhoneList, PhoneRow } from '../common/DataTable';
import { DecimalInput } from '../common/DecimalInput';
import { Form, FormErrorSummary } from '../common/Form';
import { useCompact } from '../compact/useCompact';
import { InlineEditSection } from '../common/InlineEditSection';
import { FormGrid, Info, InfoGrid, SectionCard } from '../common/SectionCard';
import { TriStateDot } from '../common/fields';
import { YearInput } from '../common/YearInput';
import { UploadDocumentsButton } from '../documents/UploadDocumentsButton';
import { ASSESSMENT_KINDS, TRI_STATE_COLORS, TRI_STATES, choices, type AssessmentKind, type TriState } from '../domain';
import { asNumber, type FarmPractice } from '../farmPractices/incentives';
import { PracticePicker } from '../farmPractices/PracticePicker';
import { DocumentsIcon, EmissionsIcon, NotesIcon, PartnersIcon, PracticesIcon, ProgramIcon, TeamIcon } from '../icons';
import { formatCalendarDate, formatNumber, formatPercent } from '../lib/format';
import { countedYears } from '../projects/period';
import { OptionTilesInput } from '../orgLists/OptionTiles';
import { OptionValue } from '../orgLists/orgLists';
import { PracticeChip } from '../practices/PracticeChip';
import { tokens } from '../theme';
import { FarmProjectsCard } from './FarmProjectsCard';
import { ASSESSMENT_INTENSITY, intensityKinds, intensityUnit, intensityValue, type IntensityKind } from './intensity';
import { useFarmProjects } from './useFarmProjects';

type Farm = RaRecord & {
    organization_id: string;
    producer_id: string;
    name: string;
    cooperative: string | null;
    client_type: string | null;
    decarbonization_plan: TriState | null;
    reduction_practices: TriState | null;
    production_types: string[] | null;
    notes: string | null;
};

type Assessment = RaRecord & {
    farm_id: string;
    kind: AssessmentKind;
    year: number;
    collection_year: number | null;
    total_t_co2e: number | string | null;
    intensity_kg_per_kg_milk: number | string | null;
    intensity_kg_per_kg_meat: number | string | null;
    report_status: TriState | null;
    notes: string | null;
};

/** An assessment's intensity, as the table shows it. */
const intensityText = (assessment: Assessment, kind: IntensityKind, locale: string) => {
    const value = intensityValue(assessment[ASSESSMENT_INTENSITY[kind]]);
    return value !== null ? formatNumber(value, locale, 2) : null;
};

type DocumentRow = RaRecord & { title: string; category: string; year: number | null; document_date: string | null; created_at: string; version_number: number };

/** An older document's year, filed before it could carry one: its own date, else when it was saved. */
const documentYear = (document: DocumentRow) => Number((document.document_date ?? document.created_at).slice(0, 4));

/** Links to documents, each opening its page (with its versions). */
const DocumentLinks = ({ documents }: { documents: DocumentRow[] }) => {
    const [locale] = useLocaleState();
    return (
        <Stack gap={0.5}>
            {documents.map((document) => (
                <Stack
                    key={document.id}
                    direction="row"
                    gap={1}
                    alignItems="center"
                    component={Link}
                    to={`/documents/${document.id}/show`}
                    sx={{ color: 'primary.main', textDecoration: 'none', '&:hover span:first-of-type': { textDecoration: 'underline' } }}
                >
                    <DocumentsIcon size={18} />
                    <Box component="span" sx={{ fontWeight: 600, fontSize: 14 }}>
                        {document.title}
                    </Box>
                    <Box component="span" sx={{ color: 'text.secondary', fontSize: 12.5 }}>
                        {document.document_date ? formatCalendarDate(document.document_date, locale) : ''}
                        {document.version_number > 1 ? ` · v${document.version_number}` : ''}
                    </Box>
                </Stack>
            ))}
        </Stack>
    );
};

// Coop and client, expert advisors (the farm record, edited in place) -------------------------------

const CoopView = () => {
    const farm = useRecordContext();
    if (!farm) return null;
    return (
        <InfoGrid>
            <Info label="resources.farms.fields.cooperative">{farm.cooperative}</Info>
            <Info label="resources.farms.fields.client_type">{farm.client_type ? <OptionValue list="client_types" code={farm.client_type} /> : null}</Info>
        </InfoGrid>
    );
};

/** The coop, then the client type as tiles of the organization's list (one, or none: click it again). */
const CoopInputs = () => {
    const translate = useTranslate();
    return (
        <>
            <TextInput source="cooperative" validate={maxLength(200)} helperText="app.program.coop_hint" />
            <OptionTilesInput
                list="client_types"
                source="client_type"
                single
                label={translate('resources.farms.fields.client_type')}
                helper={translate('app.program.client_type_hint')}
            />
        </>
    );
};

const ExpertsView = () => {
    const farm = useRecordContext();
    if (!farm) return null;
    return (
        <InfoGrid columns={3}>
            <Info label="resources.farms.fields.expert_agro">{farm.expert_agro}</Info>
            <Info label="resources.farms.fields.expert_crops">{farm.expert_crops}</Info>
            <Info label="resources.farms.fields.expert_dairy">{farm.expert_dairy}</Info>
        </InfoGrid>
    );
};

const ExpertsInputs = () => (
    <>
        <FormGrid columns={3}>
            <TextInput source="expert_agro" validate={maxLength(200)} />
            <TextInput source="expert_crops" validate={maxLength(200)} />
            <TextInput source="expert_dairy" validate={maxLength(200)} />
        </FormGrid>
        <Typography variant="caption" color="text.secondary">
            <TranslatedText value="app.program.experts_hint" />
        </Typography>
    </>
);

const TranslatedText = ({ value }: { value: string }) => {
    const translate = useTranslate();
    return <>{translate(value)}</>;
};

const CommentsView = () => {
    const farm = useRecordContext();
    return farm?.notes ? (
        <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
            {farm.notes}
        </Typography>
    ) : (
        <Typography variant="body2" color="text.disabled">
            —
        </Typography>
    );
};

const CommentsInputs = () => <TextInput source="notes" label="app.program.comments" multiline minRows={3} validate={maxLength(5000)} />;

// The program's two questions -------------------------------------------------------------------------

/** Oui / Non / En attente as three buttons, saved at once; read-only without the right to edit. */
const Question = ({
    question,
    value,
    editable,
    onChange,
    children,
}: {
    question: string;
    value: TriState | null;
    editable: boolean;
    onChange: (value: TriState) => void;
    children?: ReactNode;
}) => {
    const translate = useTranslate();
    return (
        <Box sx={{ p: 2, borderRadius: 3, border: `1px solid ${tokens.divider}`, bgcolor: tokens.surface }}>
            <Stack direction={{ xs: 'column', md: 'row' }} gap={1.5} alignItems={{ md: 'center' }} justifyContent="space-between">
                <Typography sx={{ fontWeight: 700 }}>{translate(question)}</Typography>
                {editable ? (
                    <ToggleButtonGroup
                        exclusive
                        size="small"
                        value={value}
                        onChange={(_event, next: TriState | null) => next && onChange(next)}
                        aria-label={translate(question)}
                    >
                        {TRI_STATES.map((state) => (
                            <ToggleButton
                                key={state}
                                value={state}
                                sx={{
                                    px: 2,
                                    gap: 0.75,
                                    '&.Mui-selected': { bgcolor: `${TRI_STATE_COLORS[state]}26`, borderColor: `${TRI_STATE_COLORS[state]}88`, color: 'text.primary' },
                                }}
                            >
                                <Box component="span" aria-hidden sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: TRI_STATE_COLORS[state] }} />
                                {translate(`app.tri_state.${state}`)}
                            </ToggleButton>
                        ))}
                    </ToggleButtonGroup>
                ) : value ? (
                    <TriStateDot value={value} />
                ) : (
                    <Typography variant="body2" color="text.secondary">
                        {translate('app.program.unanswered')}
                    </Typography>
                )}
            </Stack>
            {children && <Box sx={{ mt: 1.5 }}>{children}</Box>}
        </Box>
    );
};

/**
 * The farm's approach: a decarbonization plan, and reduction practices. As in
 * the workbook, the practices are only followed once the answer is yes (or
 * pending): answering yes asks which practices, right here.
 */
const ApproachCard = () => {
    const farm = useRecordContext<Farm>();
    const translate = useTranslate();
    const confirm = useConfirm();
    const notify = useNotify();
    const refresh = useRefresh();
    const [update] = useUpdate();
    const [picking, setPicking] = useState(false);
    const { canAccess: canEdit = false } = useCanAccess({ resource: 'farms', action: 'edit', record: farm });
    const { data: practices = [] } = useGetList<FarmPractice>(
        'farm_practices',
        { filter: { farm_id: farm?.id }, pagination: { page: 1, perPage: 500 }, sort: { field: 'created_at', order: 'ASC' } },
        { enabled: Boolean(farm) },
    );
    const { data: plans = [] } = useGetList<DocumentRow>(
        'documents',
        { filter: { farm_id: farm?.id, category: 'decarbonization_plan' }, pagination: { page: 1, perPage: 20 }, sort: { field: 'created_at', order: 'DESC' } },
        { enabled: Boolean(farm) },
    );
    if (!farm) return null;

    const save = async (source: 'decarbonization_plan' | 'reduction_practices', value: TriState) => {
        if (source === 'reduction_practices' && value === 'no' && practices.length > 0) {
            if (!(await confirm(translate('app.program.confirm_no_practices', { smart_count: practices.length }), { confirm: 'app.common.continue' }))) return;
        }
        update(
            'farms',
            { id: farm.id, data: { [source]: value }, previousData: farm },
            {
                mutationMode: 'pessimistic',
                onSuccess: () => {
                    notify('app.inline.saved', { type: 'success' });
                    refresh();
                    // Yes, and nothing chosen yet: which ones?
                    if (source === 'reduction_practices' && value !== 'no' && practices.length === 0) setPicking(true);
                },
                onError: (error) => notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' }),
            },
        );
    };

    const followsPractices = farm.reduction_practices === 'yes' || farm.reduction_practices === 'pending';
    return (
        <SectionCard title="app.program.approach" icon={<ProgramIcon />}>
            <Stack gap={1.5}>
                <Question
                    question="app.program.question_plan"
                    value={farm.decarbonization_plan}
                    editable={canEdit}
                    onChange={(value) => save('decarbonization_plan', value)}
                >
                    {farm.decarbonization_plan === 'yes' && (
                        <Stack direction={{ xs: 'column', sm: 'row' }} gap={1.5} alignItems={{ sm: 'center' }} justifyContent="space-between">
                            {plans.length > 0 ? (
                                <DocumentLinks documents={plans} />
                            ) : (
                                <Typography variant="body2" color="text.secondary">
                                    {translate('app.program.no_plan_document')}
                                </Typography>
                            )}
                            <UploadDocumentsButton
                                producerId={farm.producer_id}
                                organizationId={farm.organization_id}
                                farmId={String(farm.id)}
                                initialCategory="decarbonization_plan"
                                label="app.program.attach_plan"
                                variant="outlined"
                                size="small"
                                icon={<AttachFileIcon />}
                            />
                        </Stack>
                    )}
                </Question>
                <Question
                    question="app.program.question_practices"
                    value={farm.reduction_practices}
                    editable={canEdit}
                    onChange={(value) => save('reduction_practices', value)}
                >
                    {farm.reduction_practices === 'no' && (
                        <Typography variant="body2" color="text.secondary">
                            {translate('app.program.practices_no')}
                        </Typography>
                    )}
                    {followsPractices && (
                        <Stack gap={1.25}>
                            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700 }}>
                                {translate('app.farm_practices.chosen')}
                            </Typography>
                            {practices.length === 0 ? (
                                <Typography variant="body2" color="text.secondary">
                                    {translate('app.farm_practices.none_chosen')}
                                </Typography>
                            ) : (
                                <Stack direction="row" gap={1} flexWrap="wrap">
                                    {practices.map((practice) => (
                                        <Box
                                            key={practice.id}
                                            component={Link}
                                            to={`/farms/${farm.id}/show/practices?practice=${practice.id}`}
                                            sx={{
                                                px: 1,
                                                py: 0.5,
                                                borderRadius: 2,
                                                border: `1px solid ${tokens.divider}`,
                                                bgcolor: 'background.paper',
                                                textDecoration: 'none',
                                                color: 'inherit',
                                                // Never wider than the card: on a phone a long name ("Améliorer la santé et le bien-être des animaux")
                                                // goes on two lines in its box, where it used to push the whole page sideways.
                                                minWidth: 0,
                                                maxWidth: '100%',
                                                '& .MuiTypography-noWrap': { whiteSpace: 'normal' },
                                            }}
                                        >
                                            <PracticeChip practice={practice.practice} size="small" tooltip={false} />
                                        </Box>
                                    ))}
                                </Stack>
                            )}
                            <Stack direction="row" gap={1} flexWrap="wrap">
                                {canEdit && (
                                    <Button variant="contained" size="small" startIcon={<PracticesIcon size={18} />} onClick={() => setPicking(true)}>
                                        {translate('app.farm_practices.choose')}
                                    </Button>
                                )}
                                {practices.length > 0 && (
                                    <Button size="small" component={Link} to={`/farms/${farm.id}/show/practices`}>
                                        {translate('app.farm_practices.see_tracking')}
                                    </Button>
                                )}
                            </Stack>
                        </Stack>
                    )}
                </Question>
            </Stack>
            {picking && <PracticePicker farm={farm} onClose={() => setPicking(false)} />}
        </SectionCard>
    );
};

// Carbon assessments: the reference, then one row per project year -----------------------------------

const SaveButton = () => {
    const translate = useTranslate();
    const { isSubmitting } = useFormState();
    return (
        <Button type="submit" variant="contained" disabled={isSubmitting}>
            {translate('ra.action.save')}
        </Button>
    );
};

/** Shows how this year compares with the reference while the total is typed. */
const VersusReference = ({ reference }: { reference: number | null }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const [kind, total] = useWatch({ name: ['kind', 'total_t_co2e'] });
    if (kind !== 'follow_up' || reference === null || total === null || total === undefined || total === '') return null;
    const change = (Number(total) - reference) / reference;
    return (
        <Typography variant="body2" sx={{ mb: 1, fontWeight: 700, color: change <= 0 ? 'success.main' : 'error.main' }}>
            {change > 0 ? '+' : ''}
            {formatPercent(change, locale)} {translate('app.program.versus_reference')} ({formatNumber(reference, locale, 0)} t)
        </Typography>
    );
};

const AssessmentDialog = ({
    farmId,
    row,
    defaults,
    reference,
    kinds,
    onClose,
}: {
    farmId: RaRecord['id'];
    row: Assessment | null;
    defaults: Partial<Assessment>;
    reference: number | null;
    /** The intensities the farm is followed by: per kg of corrected milk, of meat. */
    kinds: IntensityKind[];
    onClose: () => void;
}) => {
    const translate = useTranslate();
    const notify = useNotify();
    const [create] = useCreate();
    const [update] = useUpdate();

    const handleSubmit = (values: Record<string, unknown>) =>
        new Promise<void>((resolve) => {
            const done = {
                onSuccess: () => {
                    notify(row ? 'ra.notification.updated' : 'ra.notification.created', { type: 'success', messageArgs: { smart_count: 1 } });
                    onClose();
                    resolve();
                },
                onError: (error: unknown) => {
                    notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });
                    resolve();
                },
            };
            if (row) update('farm_carbon_assessments', { id: row.id, data: values, previousData: row }, { mutationMode: 'pessimistic', ...done });
            else create('farm_carbon_assessments', { data: { ...values, farm_id: farmId } }, done);
        });

    return (
        <Dialog open onClose={onClose} fullWidth maxWidth="sm">
            <Form record={row ?? defaults} onSubmit={handleSubmit} resource="farm_carbon_assessments">
                <DialogTitle>{translate(row ? 'app.program.edit_assessment' : 'app.program.add_assessment')}</DialogTitle>
                <DialogContent>
                    <RadioButtonGroupInput source="kind" choices={choices(ASSESSMENT_KINDS, 'app.assessment_kind')} validate={required()} sx={{ mt: 0 }} />
                    <FormGrid>
                        <YearInput source="year" validate={required()} helperText="app.program.year_hint" />
                        <YearInput source="collection_year" helperText="app.program.collection_hint" />
                    </FormGrid>
                    <FormGrid>
                        <DecimalInput source="total_t_co2e" unit="t CO₂e" validate={minValue(0)} helperText="app.program.total_hint" />
                        {kinds.map((kind) => (
                            <DecimalInput
                                key={kind}
                                source={ASSESSMENT_INTENSITY[kind]}
                                unit={translate(intensityUnit(kind))}
                                validate={minValue(0)}
                                helperText={kind === 'milk' ? 'app.program.intensity_hint' : 'app.program.intensity_meat_hint'}
                            />
                        ))}
                    </FormGrid>
                    <VersusReference reference={reference} />
                    <SelectInput source="report_status" choices={choices(TRI_STATES, 'app.tri_state')} emptyText="—" helperText="app.program.report_hint" />
                    <TextInput source="notes" multiline minRows={2} validate={maxLength(2000)} />
                </DialogContent>
                <DialogActions sx={{ px: 3, pb: 2 }}>
                    <FormErrorSummary />
                    <Button onClick={onClose} color="inherit">
                        {translate('ra.action.cancel')}
                    </Button>
                    <SaveButton />
                </DialogActions>
            </Form>
        </Dialog>
    );
};

type Row = { key: string; kind: AssessmentKind; year: number; assessment: Assessment | null };

/**
 * The "Bilan carbone - Réf" and "Bilans carbone - Projet" columns: the
 * reference, then one row per year of the farm's projects, filled or
 * waiting to be, each with its GHG reports and its change from the reference.
 */
const AssessmentsCard = () => {
    const farm = useRecordContext<Farm>();
    const translate = useTranslate();
    const confirm = useConfirm();
    const notify = useNotify();
    const refresh = useRefresh();
    const [locale] = useLocaleState();
    const [editing, setEditing] = useState<{ row: Assessment | null; defaults: Partial<Assessment> } | null>(null);
    const [remove] = useDelete();
    const [update] = useUpdate();
    const { canAccess } = useCanAccess({ resource: 'farm_carbon_assessments', action: 'create' });
    const { enrollments } = useFarmProjects(farm?.id);
    const phone = useCompact();
    const { data: rows = [] } = useGetList<Assessment>(
        'farm_carbon_assessments',
        { filter: { farm_id: farm?.id }, pagination: { page: 1, perPage: 200 }, sort: { field: 'year', order: 'ASC' } },
        { enabled: Boolean(farm) },
    );
    const { data: reports = [] } = useGetList<DocumentRow>(
        'documents',
        { filter: { farm_id: farm?.id, category: 'ghg_report' }, pagination: { page: 1, perPage: 200 }, sort: { field: 'document_date', order: 'ASC' } },
        { enabled: Boolean(farm) },
    );
    if (!farm) return null;

    // Per kg of corrected milk for a dairy farm, per kg of meat for beef (and any already entered).
    const kinds = intensityKinds(farm.production_types, rows);

    // The years the farm's current projects ask for (2027 … 2031), and their reference year.
    const active = enrollments.filter((row) => row.status !== 'withdrawn');
    const projectYears = [...new Set(active.flatMap((row) => countedYears(row.project)))];
    const references = rows.filter((row) => row.kind === 'reference').sort((a, b) => b.year - a.year);
    const reference = references[0];
    const referenceTotal = reference?.total_t_co2e != null ? asNumber(reference.total_t_co2e) : null;

    const table: Row[] = [
        ...references.map((assessment) => ({ key: String(assessment.id), kind: 'reference' as const, year: assessment.year, assessment })),
        // No reference yet: the row the project's reference year asks for.
        ...(references.length === 0
            ? [{ key: 'reference', kind: 'reference' as const, year: active[0]?.project?.reference_year ?? new Date().getFullYear() - 1, assessment: null }]
            : []),
        ...[...new Set([...projectYears, ...rows.filter((row) => row.kind === 'follow_up').map((row) => row.year)])]
            .sort((a, b) => a - b)
            .map((year) => {
                const assessment = rows.find((row) => row.kind === 'follow_up' && row.year === year) ?? null;
                return { key: assessment ? String(assessment.id) : `y${year}`, kind: 'follow_up' as const, year, assessment };
            }),
    ];

    // A report filed under a year belongs to that row; an older one, by its date, to the row or its collection year.
    const reportsFor = (row: Row) => {
        const years = new Set([row.year, row.assessment?.collection_year].filter((year): year is number => year != null));
        return reports.filter((document) => (document.year != null ? document.year === row.year : years.has(documentYear(document))));
    };

    const markReceived = (row: Row) => () => {
        if (row.assessment) {
            if (row.assessment.report_status !== 'yes') {
                update('farm_carbon_assessments', { id: row.assessment.id, data: { report_status: 'yes' }, previousData: row.assessment }, { mutationMode: 'pessimistic', onSuccess: () => refresh() });
            }
        } else {
            setEditing({ row: null, defaults: { kind: row.kind, year: row.year, collection_year: row.year, report_status: 'yes' } });
        }
    };

    // Enter (or change) the year's figures, attach its GHG report, delete it.
    const rowActions = (row: Row) => {
        const assessment = row.assessment;
        return (
            <Stack direction="row" alignItems="center">
                {assessment ? (
                    <IconButton size="small" onClick={() => setEditing({ row: assessment, defaults: {} })} aria-label={translate('ra.action.edit')}>
                        <EditOutlinedIcon sx={{ fontSize: 17 }} />
                    </IconButton>
                ) : (
                    <Button
                        size="small"
                        onClick={() => setEditing({ row: null, defaults: { kind: row.kind, year: row.year, collection_year: row.year } })}
                    >
                        {translate('app.program.enter')}
                    </Button>
                )}
                <UploadDocumentsButton
                    producerId={farm.producer_id}
                    organizationId={farm.organization_id}
                    farmId={String(farm.id)}
                    initialCategory="ghg_report"
                    year={row.year}
                    label="app.program.attach_report"
                    iconOnly
                    icon={<AttachFileIcon sx={{ fontSize: 17 }} />}
                    onUploaded={(filed) => filed === row.year && markReceived(row)()}
                />
                {assessment && (
                    <IconButton
                        size="small"
                        aria-label={translate('ra.action.delete')}
                        onClick={async () => {
                            const question = translate('app.program.confirm_delete_assessment', { year: assessment.year });
                            if (!(await confirm(question, { confirm: 'ra.action.delete', danger: true }))) return;
                            remove(
                                'farm_carbon_assessments',
                                { id: assessment.id, previousData: assessment },
                                {
                                    mutationMode: 'pessimistic',
                                    onSuccess: () => refresh(),
                                    onError: (error) =>
                                        notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' }),
                                },
                            );
                        }}
                    >
                        <DeleteOutlineIcon sx={{ fontSize: 17 }} />
                    </IconButton>
                )}
            </Stack>
        );
    };

    return (
        <SectionCard
            title="app.program.assessments"
            icon={<EmissionsIcon />}
            subtitle={translate('app.program.assessments_hint')}
            action={
                canAccess ? (
                    <Button variant="outlined" startIcon={<AddIcon />} onClick={() => setEditing({ row: null, defaults: { kind: 'follow_up' } })}>
                        {translate('app.program.add_assessment')}
                    </Button>
                ) : null
            }
        >
            {phone ? (
                <PhoneList>
                    {table.map((row) => {
                        const assessment = row.assessment;
                        const total = assessment?.total_t_co2e != null ? asNumber(assessment.total_t_co2e) : null;
                        const change = row.kind === 'follow_up' && total !== null && referenceTotal ? (total - referenceTotal) / referenceTotal : null;
                        const documents = reportsFor(row);
                        return (
                            <PhoneRow
                                key={row.key}
                                main={
                                    <Stack direction="row" alignItems="center" gap={1}>
                                        <Chip
                                            size="small"
                                            label={translate(`app.assessment_kind.${row.kind}`)}
                                            color={row.kind === 'reference' ? 'primary' : 'default'}
                                            variant={row.kind === 'reference' ? 'filled' : 'outlined'}
                                        />
                                        <Box sx={{ fontWeight: 800, fontSize: 15 }}>{row.year}</Box>
                                    </Stack>
                                }
                                details={
                                    assessment ? (
                                        <>
                                            <Box component="span" sx={{ color: 'text.primary', fontWeight: 600, whiteSpace: 'nowrap' }}>
                                                {total !== null ? `${formatNumber(total, locale, 1)} t CO₂e` : '—'}
                                                {change !== null && (
                                                    <Box component="span" sx={{ ml: 0.75, fontWeight: 800, color: change <= 0 ? 'success.main' : 'error.main' }}>
                                                        {change > 0 ? '+' : ''}
                                                        {formatPercent(change, locale)}
                                                    </Box>
                                                )}
                                            </Box>
                                            {kinds.map((kind) => {
                                                const value = intensityText(assessment, kind, locale);
                                                return value !== null ? (
                                                    <span key={kind}>
                                                        {value} {translate(intensityUnit(kind))}
                                                    </span>
                                                ) : null;
                                            })}
                                            {assessment.collection_year != null && (
                                                <span>
                                                    {translate('resources.farm_carbon_assessments.fields.collection_year')} {assessment.collection_year}
                                                </span>
                                            )}
                                            <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
                                                <TriStateDot value={assessment.report_status} />
                                                {assessment.notes && <span title={assessment.notes}>💬</span>}
                                            </Box>
                                            {documents.length > 0 && (
                                                <Box sx={{ flexBasis: '100%' }}>
                                                    <DocumentLinks documents={documents} />
                                                </Box>
                                            )}
                                        </>
                                    ) : (
                                        <Box component="span" sx={{ fontStyle: 'italic' }}>
                                            {translate('app.program.to_enter')}
                                        </Box>
                                    )
                                }
                                end={canAccess ? rowActions(row) : undefined}
                            />
                        );
                    })}
                </PhoneList>
            ) : (
                <Box sx={{ overflowX: 'auto', border: `1px solid ${tokens.divider}`, borderRadius: 2.5 }}>
                    <Table size="small" sx={{ minWidth: 860 }}>
                        <TableHead>
                            <TableRow sx={{ bgcolor: tokens.surface }}>
                                <TableCell>{translate('resources.farm_carbon_assessments.fields.kind')}</TableCell>
                                <TableCell>{translate('resources.farm_carbon_assessments.fields.year')}</TableCell>
                                <TableCell>{translate('resources.farm_carbon_assessments.fields.collection_year')}</TableCell>
                                <TableCell align="right">{translate('resources.farm_carbon_assessments.fields.total_t_co2e')}</TableCell>
                                {kinds.map((kind) => (
                                    <TableCell key={kind} align="right">
                                        {translate(`resources.farm_carbon_assessments.fields.${ASSESSMENT_INTENSITY[kind]}`)}
                                    </TableCell>
                                ))}
                                <TableCell>{translate('resources.farm_carbon_assessments.fields.report_status')}</TableCell>
                                <TableCell padding="checkbox" />
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {table.map((row) => {
                                const assessment = row.assessment;
                                const total = assessment?.total_t_co2e != null ? asNumber(assessment.total_t_co2e) : null;
                                const change = row.kind === 'follow_up' && total !== null && referenceTotal ? (total - referenceTotal) / referenceTotal : null;
                                const documents = reportsFor(row);
                                return (
                                    <TableRow key={row.key} hover sx={{ opacity: assessment ? 1 : 0.85 }}>
                                        <TableCell>
                                            <Chip
                                                size="small"
                                                label={translate(`app.assessment_kind.${row.kind}`)}
                                                color={row.kind === 'reference' ? 'primary' : 'default'}
                                                variant={row.kind === 'reference' ? 'filled' : 'outlined'}
                                            />
                                        </TableCell>
                                        <TableCell sx={{ fontWeight: 800 }}>{row.year}</TableCell>
                                        {assessment ? (
                                            <>
                                                <TableCell>{assessment.collection_year ?? '—'}</TableCell>
                                                <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                                                    {total !== null ? `${formatNumber(total, locale, 1)} t CO₂e` : '—'}
                                                    {change !== null && (
                                                        <Tooltip title={translate('app.program.versus_reference')}>
                                                            <Box component="span" sx={{ ml: 1, fontWeight: 800, color: change <= 0 ? 'success.main' : 'error.main' }}>
                                                                {change > 0 ? '+' : ''}
                                                                {formatPercent(change, locale)}
                                                            </Box>
                                                        </Tooltip>
                                                    )}
                                                </TableCell>
                                                {kinds.map((kind) => (
                                                    <TableCell key={kind} align="right">
                                                        {intensityText(assessment, kind, locale) ?? '—'}
                                                    </TableCell>
                                                ))}
                                                <TableCell>
                                                    <Stack gap={0.5}>
                                                        <Box>
                                                            <TriStateDot value={assessment.report_status} />
                                                            {assessment.notes && (
                                                                <Tooltip title={assessment.notes}>
                                                                    <Box component="span" sx={{ ml: 1, cursor: 'help' }}>
                                                                        💬
                                                                    </Box>
                                                                </Tooltip>
                                                            )}
                                                        </Box>
                                                        {documents.length > 0 && <DocumentLinks documents={documents} />}
                                                    </Stack>
                                                </TableCell>
                                            </>
                                        ) : (
                                            <TableCell colSpan={3 + kinds.length} sx={{ color: 'text.secondary', fontStyle: 'italic' }}>
                                                {translate('app.program.to_enter')}
                                            </TableCell>
                                        )}
                                        <TableCell padding="checkbox" sx={{ whiteSpace: 'nowrap' }}>
                                            {canAccess && rowActions(row)}
                                        </TableCell>
                                    </TableRow>
                                );
                            })}
                        </TableBody>
                    </Table>
                </Box>
            )}
            {kinds.length > 0 && (
                <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1 }}>
                    {kinds
                        .map((kind) => `${translate(`resources.farm_carbon_assessments.fields.${ASSESSMENT_INTENSITY[kind]}`)} : ${translate(intensityUnit(kind))}`)
                        .join(' · ')}
                </Typography>
            )}
            {editing && (
                <AssessmentDialog
                    farmId={farm.id}
                    row={editing.row}
                    defaults={editing.defaults}
                    reference={referenceTotal}
                    kinds={kinds}
                    onClose={() => {
                        setEditing(null);
                        refresh();
                    }}
                />
            )}
        </SectionCard>
    );
};

/** The program's dashboard row for one farm (the "Tableau de bord" sheet), as a tab. */
export const FarmProgramPanel = () => {
    const farm = useRecordContext();
    if (!farm) return null;
    return (
        <Stack gap={2.5}>
            <ApproachCard />
            <FarmProjectsCard />
            <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'repeat(2, minmax(0, 1fr))' }, alignItems: 'start' }}>
                <InlineEditSection title="app.program.coop" icon={<PartnersIcon />} view={<CoopView />} form={<CoopInputs />} resource="farms" fields={['cooperative', 'client_type']} />
                <InlineEditSection title="app.program.experts" icon={<TeamIcon />} view={<ExpertsView />} form={<ExpertsInputs />} resource="farms" fields={['expert_agro', 'expert_crops', 'expert_dairy']} />
            </Box>
            <AssessmentsCard />
            <InlineEditSection title="app.program.comments" icon={<NotesIcon />} view={<CommentsView />} form={<CommentsInputs />} resource="farms" fields={['notes']} />
        </Stack>
    );
};
