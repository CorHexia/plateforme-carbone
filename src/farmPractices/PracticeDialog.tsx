import { useRef, useState, type ReactNode } from 'react';
import {
    Box,
    Button,
    Chip,
    Dialog,
    DialogActions,
    DialogContent,
    IconButton,
    LinearProgress,
    Stack,
    Tab,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    Tabs,
    Tooltip,
    Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import CloseIcon from '@mui/icons-material/Close';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import {
    RecordContextProvider,
    ReferenceManyField,
    useCanAccess,
    useCreate,
    useDelete,
    useGetList,
    useLocaleState,
    useNotify,
    usePermissions,
    useRefresh,
    useTranslate,
    useUpdate,
    type RaRecord,
} from 'react-admin';
import { Link } from 'react-router-dom';
import { useConfirm } from '../common/confirm';
import { Col, PhoneList, PhoneRow, TableFrame, widthOf, type Width } from '../common/DataTable';
import { TriStateDot } from '../common/fields';
import { Info, InfoGrid } from '../common/SectionCard';
import { useCompact } from '../compact/useCompact';
import { DocumentsPhoneList, DocumentsTable } from '../documents/DocumentsGrid';
import { UploadDocumentsButton } from '../documents/UploadDocumentsButton';
import type { PracticeStatus } from '../domain';
import { ProjectsIcon } from '../icons';
import { formatNumber, formatPercent } from '../lib/format';
import { countedYears } from '../projects/period';
import { PracticeChip } from '../practices/PracticeChip';
import { INTENSITY_DIGITS, PRACTICE_INTENSITY, intensityKinds, intensityUnit, intensityValue } from '../program/intensity';
import { tokens } from '../theme';
import { FarmPracticeDialog } from './FarmPracticeDialog';
import { asNumber, estimatedTotal, followedYears, observedTotal, type FarmPractice, type PracticeYear } from './incentives';
import { NotesThread } from './NotesThread';
import { PracticeStatusChip, PracticeSteps } from './parts';
import { YearDialog } from './YearDialog';

type TabKey = 'years' | 'details' | 'notes' | 'documents';

type ProofDocument = RaRecord & {
    title: string;
    year: number | null;
    document_date: string | null;
    created_at: string;
};

/** The year a proof is for: the one it was filed under, else (older proofs) the year of its date. */
const proofYear = (proof: ProofDocument) => proof.year ?? Number((proof.document_date ?? proof.created_at).slice(0, 4));

const Dash = () => (
    <Box component="span" sx={{ color: 'text.disabled' }}>
        —
    </Box>
);

// Suivi annuel -------------------------------------------------------------------------------------

const Figure = ({ label, value, caption, children }: { label: string; value: ReactNode; caption?: ReactNode; children?: ReactNode }) => (
    <Box
        sx={{
            p: 1.75,
            borderRadius: 2.5,
            bgcolor: tokens.surface,
            border: `1px solid ${tokens.divider}`,
            minWidth: 0,
        }}
    >
        <Typography variant="caption" color="text.secondary" component="div" sx={{ fontWeight: 600 }}>
            {label}
        </Typography>
        <Typography component="div" sx={{ fontSize: 20, fontWeight: 800, lineHeight: 1.35 }}>
            {value}
        </Typography>
        {children}
        {caption && (
            <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.25 }}>
                {caption}
            </Typography>
        )}
    </Box>
);

/** Where the practice stands: estimated against observed, and the years that earned the adoption incentive. */
const YearFigures = ({ practice }: { practice: FarmPractice }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const estimated = estimatedTotal(practice);
    const observed = observedTotal(practice);
    const ratio = estimated > 0 ? observed / estimated : null;
    const eligible = (practice.years ?? [])
        .filter((row) => row.adoption_eligible === 'yes')
        .map((row) => row.year)
        .sort((a, b) => a - b);
    const tonnes = (value: number) => (
        <>
            {formatNumber(value, locale, 1)}
            <Box component="span" sx={{ fontSize: 13, fontWeight: 600, color: 'text.secondary', ml: 0.5 }}>
                t CO₂e
            </Box>
        </>
    );
    return (
        <Box
            sx={{
                display: 'grid',
                gap: 1.5,
                gridTemplateColumns: {
                    xs: 'minmax(0, 1fr)',
                    sm: 'repeat(3, minmax(0, 1fr))',
                },
                mb: 2.5,
            }}
        >
            <Figure
                label={translate('app.farm_practices.estimated_total')}
                value={practice.estimated_total_t != null ? tonnes(estimated) : '—'}
                caption={
                    practice.estimated_reduction_t != null && practice.duration_years
                        ? translate('app.farm_practices.per_year_times', {
                              yearly: formatNumber(asNumber(practice.estimated_reduction_t), locale, 2),
                              years: translate('app.farm_practices.years', {
                                  smart_count: practice.duration_years,
                              }),
                          })
                        : undefined
                }
            />
            <Figure
                label={translate('app.farm_practices.observed_total')}
                value={tonnes(observed)}
                caption={
                    ratio !== null
                        ? translate('app.farm_practices.of_estimate', {
                              pct: formatPercent(ratio, locale),
                          })
                        : undefined
                }
            >
                {ratio !== null && (
                    <LinearProgress
                        variant="determinate"
                        value={Math.min(100, ratio * 100)}
                        aria-label={translate('app.farm_practices.observed_total')}
                        sx={{
                            mt: 0.75,
                            height: 6,
                            borderRadius: 3,
                            bgcolor: tokens.surfaceSunken,
                            '& .MuiLinearProgress-bar': { borderRadius: 3 },
                        }}
                    />
                )}
            </Figure>
            <Figure
                label={translate('resources.farm_practice_years.fields.adoption_eligible')}
                value={
                    eligible.length > 0
                        ? translate('app.farm_practices.adoption_years', {
                              smart_count: eligible.length,
                          })
                        : '—'
                }
                caption={eligible.length > 0 ? eligible.join(', ') : translate('app.farm_practices.eligible_none')}
            />
        </Box>
    );
};

/**
 * The year table's columns on a computer, in px: squeezed in a window under
 * 1200 px, at ease in the dialog's full width. Fixed, so the titles and the
 * rows line up whatever a cell holds. Each set adds up to a little less than
 * the room there is (a scroll bar may take 17 px of it); what is left over is
 * shared out between the columns.
 */
const YEAR_COLUMNS = {
    year: { xs: 56, lg: 70 },
    reduction: { xs: 98, lg: 150 },
    proof: { xs: 120, lg: 150 },
    advisor: { xs: 96, lg: 128 },
    eligible: { xs: 108, lg: 176 },
    thirdParty: { xs: 100, lg: 132 },
    thirdPartyProof: { xs: 94, lg: 122 },
    actions: { xs: 94, lg: 100 },
} satisfies Record<string, Width>;

/** What the year table adds to the shared frame: rows of one height, tighter gaps in a narrow window, the third party set apart by a line. */
const YEAR_TABLE = {
    '& .MuiTable-root .MuiTableCell-root': { px: { xs: 0.75, lg: 1.25 } },
    '& .MuiTable-root .MuiTableCell-body': { height: 46, py: 0.5 },
    '& .MuiTable-root .MuiTableCell-root:first-of-type': { pl: { xs: 1.5, lg: 2 } },
    '& .MuiTable-root .MuiTableCell-root.num': { pr: { xs: 1.5, lg: 3 } },
    '& .MuiTable-root .MuiTableCell-root.third': { borderLeft: `1px solid ${tokens.divider}`, pl: { xs: 1.25, lg: 2 } },
    '& .MuiTable-root .MuiTableCell-root.actions': { pl: 0, pr: 1, textAlign: 'right', whiteSpace: 'nowrap' },
};

/** A column title explained by its (i): the icon never leaves the title's last word for a line of its own. */
const HintedHead = ({ label, hint }: { label: string; hint: string }) => {
    const cut = label.lastIndexOf(' ') + 1;
    return (
        // describeChild: the hint is read after the title, it does not replace it.
        <Tooltip title={hint} describeChild>
            <Box component="span" tabIndex={0} sx={{ cursor: 'help' }}>
                {label.slice(0, cut)}
                <Box component="span" sx={{ whiteSpace: 'nowrap' }}>
                    {label.slice(cut)}
                    <InfoOutlinedIcon aria-hidden sx={{ fontSize: 14, ml: 0.5, verticalAlign: '-2.5px' }} />
                </Box>
            </Box>
        </Tooltip>
    );
};

/**
 * The sheet's year columns for one practice, one row per year: every year of
 * its project (or of its duration), the same columns on every row. A year not
 * filled in yet offers "Ajouter"; a filled one, edit and delete. The years
 * before the practice was in place read "not in place yet".
 */
const YearsTable = ({ practice, canEdit }: { practice: FarmPractice; canEdit: boolean }) => {
    const translate = useTranslate();
    const confirm = useConfirm();
    const phone = useCompact();
    const notify = useNotify();
    const refresh = useRefresh();
    const [locale] = useLocaleState();
    const [remove] = useDelete();
    const [create] = useCreate();
    const [update] = useUpdate();
    const [editing, setEditing] = useState<{
        row: PracticeYear | null;
        year: number | null;
    } | null>(null);
    const { data: proofs = [] } = useGetList<ProofDocument>('documents', {
        filter: { farm_practice_id: practice.id, category: 'proof' },
        pagination: { page: 1, perPage: 200 },
        sort: { field: 'document_date', order: 'ASC' },
    });
    const projectYears = countedYears(practice.project);
    const recorded = new Map((practice.years ?? []).map((row) => [row.year, row]));
    // A proof filed under a year outside the project still gets its row, so it is never hidden.
    const allYears = [...new Set([...followedYears(practice, projectYears), ...recorded.keys(), ...proofs.map(proofYear)])].sort((a, b) => a - b);
    // The third party's answers: information only, so set apart from the eligibility by a line.
    const thirdParty = (row: PracticeYear | null) => row?.third_party_verified != null || row?.third_party_proof != null;
    const columns = Object.entries(YEAR_COLUMNS).filter(([key]) => canEdit || key !== 'actions');
    const failed = (error: unknown) => notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });

    // A proof saved for a year: that year's proof is received.
    const proofReceived = (year: number | null) => {
        if (year == null) return;
        const row = recorded.get(year);
        if (!row)
            create(
                'farm_practice_years',
                {
                    data: { farm_practice_id: practice.id, year, proof_received: 'yes' },
                },
                { onSuccess: () => refresh(), onError: failed },
            );
        else if (row.proof_received !== 'yes') {
            update(
                'farm_practice_years',
                { id: row.id, data: { proof_received: 'yes' }, previousData: row },
                {
                    mutationMode: 'pessimistic',
                    onSuccess: () => refresh(),
                    onError: failed,
                },
            );
        }
    };

    const proofLinks = (year: number) =>
        proofs
            .filter((proof) => proofYear(proof) === year)
            .map((proof) => (
                <Tooltip key={proof.id} title={proof.title}>
                    <IconButton size="small" component={Link} to={`/documents/${proof.id}/show`} aria-label={proof.title}>
                        <DescriptionOutlinedIcon sx={{ fontSize: 18 }} />
                    </IconButton>
                </Tooltip>
            ));

    const attach = (year: number) =>
        canEdit && (
            <UploadDocumentsButton
                producerId={practice.producer_id}
                organizationId={practice.organization_id}
                farmId={practice.farm_id}
                farmPracticeId={String(practice.id)}
                initialCategory="proof"
                year={year}
                label="app.farm_practices.attach_proof"
                iconOnly
                icon={<AttachFileIcon sx={{ fontSize: 18 }} />}
                onUploaded={proofReceived}
            />
        );

    const deleteYear = async (row: PracticeYear) => {
        if (!(await confirm(translate('app.farm_practices.confirm_delete_year', { year: row.year }), { confirm: 'ra.action.delete', danger: true }))) return;
        remove(
            'farm_practice_years',
            { id: row.id, previousData: row },
            {
                mutationMode: 'pessimistic',
                onSuccess: () => refresh(),
                onError: failed,
            },
        );
    };

    // A year's follow-up: change or delete it once filled, else fill it.
    const yearActions = (row: PracticeYear | null, year: number) =>
        row ? (
            <>
                <Tooltip title={translate('app.farm_practices.edit_year_hint', { year })}>
                    <IconButton size="small" onClick={() => setEditing({ row, year })} aria-label={translate('app.farm_practices.edit_year_hint', { year })}>
                        <EditOutlinedIcon sx={{ fontSize: 18 }} />
                    </IconButton>
                </Tooltip>
                <Tooltip title={translate('app.farm_practices.delete_year_hint', { year })}>
                    <IconButton size="small" onClick={() => deleteYear(row)} aria-label={translate('app.farm_practices.delete_year_hint', { year })}>
                        <DeleteOutlineIcon sx={{ fontSize: 18 }} />
                    </IconButton>
                </Tooltip>
            </>
        ) : (
            <Button size="small" startIcon={<AddIcon />} onClick={() => setEditing({ row: null, year })} aria-label={translate('app.farm_practices.fill_year_hint', { year })}>
                {translate('app.farm_practices.fill_year')}
            </Button>
        );

    return (
        <>
            {allYears.length === 0 ? (
                <Box
                    sx={{
                        py: 4,
                        textAlign: 'center',
                        border: `1px dashed ${tokens.divider}`,
                        borderRadius: 2.5,
                    }}
                >
                    <Typography variant="body2" color="text.secondary">
                        {translate('app.farm_practices.no_years')}
                    </Typography>
                    {canEdit && (
                        <Button variant="outlined" size="small" startIcon={<AddIcon />} onClick={() => setEditing({ row: null, year: null })} sx={{ mt: 1.5 }}>
                            {translate('app.farm_practices.add_year')}
                        </Button>
                    )}
                </Box>
            ) : phone ? (
                // A phone: one line per year, its marks under it, nothing to scroll sideways.
                <PhoneList>
                    {allYears.map((year) => {
                        const row = recorded.get(year) ?? null;
                        const before = practice.implemented_year != null && year < practice.implemented_year;
                        const field = (key: string) => translate(`resources.farm_practice_years.fields.${key}`);
                        return (
                            <PhoneRow
                                key={year}
                                main={
                                    <Stack direction="row" alignItems="baseline" gap={1.25}>
                                        <Box sx={{ fontWeight: 800, fontSize: 15, color: !row && before ? 'text.secondary' : 'text.primary' }}>{year}</Box>
                                        {!row && before ? (
                                            <Box component="span" sx={{ fontSize: 13, color: 'text.secondary' }}>
                                                {translate('app.farm_practices.not_in_place')}
                                            </Box>
                                        ) : (
                                            <Box component="span" sx={{ fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap' }}>
                                                {row?.reduction_t != null ? `${formatNumber(asNumber(row.reduction_t), locale, 2)} t` : <Dash />}
                                                {row?.reduction_pct != null && (
                                                    <Box component="span" sx={{ color: 'text.secondary', fontWeight: 500, ml: 0.75 }}>
                                                        ({formatNumber(asNumber(row.reduction_pct), locale, 1)} %)
                                                    </Box>
                                                )}
                                            </Box>
                                        )}
                                    </Stack>
                                }
                                details={
                                    !row && before ? (
                                        proofLinks(year).length > 0 ? <Box sx={{ display: 'inline-flex' }}>{proofLinks(year)}</Box> : undefined
                                    ) : (
                                        <>
                                            <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
                                                {field('proof_received')} <TriStateDot value={row?.proof_received} />
                                                <Box component="span" sx={{ display: 'inline-flex' }}>
                                                    {proofLinks(year)}
                                                    {attach(year)}
                                                </Box>
                                            </Box>
                                            <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
                                                {field('advisor_verified')} <TriStateDot value={row?.advisor_verified} />
                                            </Box>
                                            <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
                                                {field('adoption_eligible')} <TriStateDot value={row?.adoption_eligible} />
                                            </Box>
                                            {thirdParty(row) && (
                                                <>
                                                    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
                                                        {field('third_party_verified')} <TriStateDot value={row?.third_party_verified} />
                                                    </Box>
                                                    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
                                                        {field('third_party_proof')} <TriStateDot value={row?.third_party_proof} />
                                                    </Box>
                                                </>
                                            )}
                                            {row?.notes && <Box sx={{ flexBasis: '100%', color: 'text.primary', whiteSpace: 'pre-wrap' }}>💬 {row.notes}</Box>}
                                        </>
                                    )
                                }
                                end={canEdit && !(!row && before) ? yearActions(row, year) : undefined}
                            />
                        );
                    })}
                </PhoneList>
            ) : (
                <TableFrame minWidth={widthOf(columns.map(([, width]) => width))} sx={YEAR_TABLE}>
                    <colgroup>
                        {columns.map(([key, width]) => (
                            <Col key={key} width={width} />
                        ))}
                    </colgroup>
                    <TableHead>
                        <TableRow>
                            <TableCell>{translate('resources.farm_practice_years.fields.year')}</TableCell>
                            <TableCell className="num">{translate('resources.farm_practice_years.fields.reduction_t')}</TableCell>
                            <TableCell>{translate('resources.farm_practice_years.fields.proof_received')}</TableCell>
                            <TableCell>{translate('resources.farm_practice_years.fields.advisor_verified')}</TableCell>
                            <TableCell>
                                <HintedHead label={translate('resources.farm_practice_years.fields.adoption_eligible')} hint={translate('app.farm_practices.eligibility_auto')} />
                            </TableCell>
                            <TableCell className="third">
                                <HintedHead label={translate('resources.farm_practice_years.fields.third_party_verified')} hint={translate('app.farm_practices.third_party_intro')} />
                            </TableCell>
                            <TableCell>{translate('resources.farm_practice_years.fields.third_party_proof')}</TableCell>
                            {canEdit && <TableCell className="actions" />}
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {allYears.map((year) => {
                            const row = recorded.get(year) ?? null;
                            const before = practice.implemented_year != null && year < practice.implemented_year;
                            if (!row && before) {
                                return (
                                    <TableRow key={year} sx={{ bgcolor: tokens.surface }}>
                                        <TableCell sx={{ fontWeight: '800 !important', color: 'text.secondary' }}>{year}</TableCell>
                                        <TableCell colSpan={6} sx={{ color: 'text.secondary' }}>
                                            <Stack direction="row" alignItems="center" gap={1}>
                                                <TriStateDot value="na" />
                                                <span>{translate('app.farm_practices.not_in_place')}</span>
                                                {proofLinks(year)}
                                            </Stack>
                                        </TableCell>
                                        {canEdit && <TableCell className="actions" />}
                                    </TableRow>
                                );
                            }
                            return (
                                <TableRow key={year} hover>
                                    <TableCell sx={{ fontWeight: '800 !important' }}>{year}</TableCell>
                                    <TableCell className="num" sx={{ whiteSpace: 'nowrap' }}>
                                        {row?.reduction_t != null ? `${formatNumber(asNumber(row.reduction_t), locale, 2)} t` : <Dash />}
                                        {row?.reduction_pct != null && (
                                            <Box component="span" sx={{ color: 'text.secondary', ml: 0.75 }}>
                                                ({formatNumber(asNumber(row.reduction_pct), locale, 1)} %)
                                            </Box>
                                        )}
                                    </TableCell>
                                    <TableCell>
                                        {/* The answer on the left, the proofs and the paper clip on the right: both line up from one year to the next. */}
                                        <Stack direction="row" alignItems="center" gap={0.5}>
                                            <TriStateDot value={row?.proof_received} />
                                            <Box sx={{ ml: 'auto', display: 'inline-flex', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                                                {proofLinks(year)}
                                                {attach(year)}
                                            </Box>
                                        </Stack>
                                    </TableCell>
                                    <TableCell>
                                        <TriStateDot value={row?.advisor_verified} />
                                    </TableCell>
                                    <TableCell>
                                        <TriStateDot value={row?.adoption_eligible} />
                                        {row?.notes && (
                                            <Tooltip title={row.notes}>
                                                <Box component="span" sx={{ ml: 1, cursor: 'help' }}>
                                                    💬
                                                </Box>
                                            </Tooltip>
                                        )}
                                    </TableCell>
                                    <TableCell className="third">
                                        <TriStateDot value={row?.third_party_verified} />
                                    </TableCell>
                                    <TableCell>
                                        <TriStateDot value={row?.third_party_proof} />
                                    </TableCell>
                                    {canEdit && <TableCell className="actions">{yearActions(row, year)}</TableCell>}
                                </TableRow>
                            );
                        })}
                    </TableBody>
                </TableFrame>
            )}
            {editing && (
                <YearDialog
                    practice={practice}
                    row={editing.row}
                    year={editing.year}
                    onClose={() => {
                        setEditing(null);
                        refresh();
                    }}
                />
            )}
        </>
    );
};

// Détails -------------------------------------------------------------------------------------------

const Group = ({ title, children }: { title: string; children: ReactNode }) => {
    const translate = useTranslate();
    return (
        <Box>
            <Typography variant="overline" color="text.secondary" component="h3" sx={{ display: 'block', lineHeight: 1.8, mb: 0.75 }}>
                {translate(title)}
            </Typography>
            <InfoGrid columns={3}>{children}</InfoGrid>
        </Box>
    );
};

/** The plan, grouped: when, how much, where (field practices only), and the support around it. */
const DetailsPanel = ({ practice }: { practice: FarmPractice }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const inFields = practice.practice?.scope === 'fields' || Boolean(practice.fields) || practice.area_ha != null;
    return (
        <Stack gap={2.5} divider={<Box sx={{ borderTop: `1px solid ${tokens.divider}` }} />}>
            {practice.practice?.description && (
                <Typography variant="body2" color="text.secondary">
                    {practice.practice.description}
                </Typography>
            )}
            <Group title="app.farm_practices.group_when">
                <Info label="resources.farm_practices.fields.planned_year">{practice.planned_year}</Info>
                <Info label="resources.farm_practices.fields.implemented_year">{practice.implemented_year}</Info>
                <Info label="resources.farm_practices.fields.duration_years">
                    {practice.duration_years
                        ? translate('app.farm_practices.years', {
                              smart_count: practice.duration_years,
                          })
                        : null}
                </Info>
            </Group>
            <Group title="app.farm_practices.estimated">
                <Info label="resources.farm_practices.fields.estimated_reduction_t">
                    {practice.estimated_reduction_t != null
                        ? `${formatNumber(asNumber(practice.estimated_reduction_t), locale, 2)} ${translate('app.units.t_co2e')}`
                        : null}
                </Info>
                <Info label="resources.farm_practices.fields.estimated_reduction_pct">
                    {practice.estimated_reduction_pct != null ? `${formatNumber(asNumber(practice.estimated_reduction_pct), locale, 1)} %` : null}
                </Info>
                <Info label="app.farm_practices.estimated_total">
                    {practice.estimated_total_t != null ? `${formatNumber(estimatedTotal(practice), locale, 1)} t CO₂e` : null}
                </Info>
                {/* Emission intensity: per kg of corrected milk, of meat, as the farm's productions call for. */}
                {intensityKinds(practice.farm?.production_types, [practice], PRACTICE_INTENSITY).map((kind) => {
                    const cut = intensityValue(practice[PRACTICE_INTENSITY[kind]]);
                    return (
                        <Info key={kind} label={`resources.farm_practices.fields.${PRACTICE_INTENSITY[kind]}`}>
                            {cut !== null ? `${formatNumber(cut, locale, INTENSITY_DIGITS)} ${translate(intensityUnit(kind))}` : null}
                        </Info>
                    );
                })}
            </Group>
            {inFields && (
                <Group title="app.farm_practices.group_fields">
                    <Info label="resources.farm_practices.fields.fields">{practice.fields}</Info>
                    <Info label="resources.farm_practices.fields.area_ha">
                        {practice.area_ha != null ? `${formatNumber(asNumber(practice.area_ha), locale, 2)} ha` : null}
                    </Info>
                </Group>
            )}
            <Group title="app.farm_practices.group_support">
                <Info label="resources.farm_practices.fields.follow_up">
                    <TriStateDot value={practice.follow_up} />
                </Info>
                <Info label="resources.farm_practices.fields.cost_level">
                    {practice.cost_level ? translate(`app.cost_level.${practice.cost_level}`) : null}
                </Info>
                <Info label="resources.farm_practices.fields.subsidy">
                    <TriStateDot value={practice.subsidy} />
                </Info>
                <Info label="resources.farm_practices.fields.performance_eligible">
                    <TriStateDot value={practice.performance_eligible} />
                </Info>
            </Group>
        </Stack>
    );
};

// The dialog -------------------------------------------------------------------------------------------

const TabLabel = ({ label, count }: { label: string; count?: number }) => (
    <Stack direction="row" alignItems="center" gap={0.75} component="span">
        <span>{label}</span>
        {count ? (
            <Box
                component="span"
                sx={{
                    minWidth: 20,
                    height: 20,
                    px: 0.75,
                    borderRadius: 10,
                    bgcolor: tokens.surfaceSunken,
                    color: 'text.secondary',
                    fontSize: 12,
                    fontWeight: 700,
                    lineHeight: '20px',
                    textAlign: 'center',
                }}
            >
                {count}
            </Box>
        ) : null}
    </Stack>
);

const PracticeContent = ({ practice, onClose, phone }: { practice: FarmPractice; onClose: () => void; phone: boolean }) => {
    const translate = useTranslate();
    const confirm = useConfirm();
    const notify = useNotify();
    const refresh = useRefresh();
    const [tab, setTab] = useState<TabKey>('years');
    const [editing, setEditing] = useState(false);
    const [update] = useUpdate();
    const [remove] = useDelete();
    const { canAccess: canEdit = false } = useCanAccess({
        resource: 'farm_practices',
        action: 'edit',
    });
    // Notes are the team's working notes: partner users do not read them (RLS), so no tab either.
    const { permissions } = usePermissions<string[]>();
    const readsNotes = Array.isArray(permissions) && permissions.some((permission) => permission.startsWith('producers.read'));
    const counting = {
        pagination: { page: 1, perPage: 1 },
        sort: { field: 'created_at', order: 'DESC' as const },
    };
    const { total: notes } = useGetList('farm_practice_notes', { filter: { farm_practice_id: practice.id }, ...counting }, { enabled: readsNotes });
    const { total: documents } = useGetList('documents', {
        filter: { farm_practice_id: practice.id },
        ...counting,
    });

    const failed = (error: unknown) => notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });
    const setStatus = (status: PracticeStatus) => {
        if (status === practice.status) return;
        // Back to planned or in progress: it is not in place, so no actual year (the database
        // would otherwise move it back to implemented).
        const data = (status === 'planned' || status === 'in_progress') && practice.implemented_year != null ? { status, implemented_year: null } : { status };
        update(
            'farm_practices',
            { id: practice.id, data, previousData: practice },
            {
                mutationMode: 'pessimistic',
                onSuccess: () => refresh(),
                onError: failed,
            },
        );
    };
    const removePractice = async () => {
        const question = translate('app.farm_practices.confirm_delete', { code: practice.practice?.code ?? '' });
        if (!(await confirm(question, { confirm: 'app.farm_practices.remove', danger: true }))) return;
        remove(
            'farm_practices',
            { id: practice.id, previousData: practice },
            {
                mutationMode: 'pessimistic',
                onSuccess: () => {
                    notify('app.farm_practices.deleted', { type: 'success' });
                    onClose();
                    refresh();
                },
                onError: failed,
            },
        );
    };

    const header = (
        <Box sx={{ px: { xs: 2, sm: 3 }, pt: { xs: 2, sm: 2.5 } }}>
            <Stack direction="row" alignItems="flex-start" gap={1}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Stack direction="row" alignItems="center" gap={1.25} sx={{ minWidth: 0 }}>
                        <Box sx={{ flexShrink: 0, display: 'inline-flex' }}>
                            <PracticeChip practice={practice.practice} withName={false} tooltip={false} />
                        </Box>
                        <Typography id="practice-dialog-title" variant="h6" component="h2" sx={{ fontWeight: 800, lineHeight: 1.25, minWidth: 0 }}>
                            {practice.practice?.name}
                        </Typography>
                    </Stack>
                    <Stack direction="row" gap={0.75} flexWrap="wrap" sx={{ mt: 1 }}>
                        {practice.farm && (
                            <Chip
                                size="small"
                                variant="outlined"
                                label={`🏡 ${practice.farm.name}`}
                                component={Link}
                                to={`/farms/${practice.farm_id}/show/practices`}
                                clickable
                            />
                        )}
                        {practice.project ? (
                            <Chip
                                size="small"
                                variant="outlined"
                                icon={<ProjectsIcon size={16} />}
                                label={practice.project.code ? `${practice.project.code} · ${practice.project.name}` : practice.project.name}
                                component={Link}
                                to={`/projects/${practice.project_id}/show`}
                                clickable
                            />
                        ) : (
                            <Chip size="small" label={translate('app.farm_practices.no_project')} />
                        )}
                        <PracticeStatusChip status={practice.status} />
                    </Stack>
                </Box>
                {canEdit &&
                    (phone ? (
                        <IconButton onClick={() => setEditing(true)} aria-label={translate('app.farm_practices.edit')} sx={{ mt: -0.5 }}>
                            <EditOutlinedIcon />
                        </IconButton>
                    ) : (
                        <Button variant="outlined" size="small" startIcon={<EditOutlinedIcon />} onClick={() => setEditing(true)} sx={{ flexShrink: 0 }}>
                            {translate('app.inline.edit')}
                        </Button>
                    ))}
                <IconButton onClick={onClose} aria-label={translate('ra.action.close')} sx={{ mt: -0.5, mr: -1 }}>
                    <CloseIcon />
                </IconButton>
            </Stack>

            <Box
                sx={{
                    mt: 2,
                    px: 1.5,
                    py: 1.25,
                    borderRadius: 2.5,
                    bgcolor: tokens.surface,
                    border: `1px solid ${tokens.divider}`,
                }}
            >
                <PracticeSteps status={practice.status} onChange={canEdit ? setStatus : undefined} />
                {canEdit && (
                    <Stack direction="row" alignItems="center" columnGap={1} flexWrap="wrap" sx={{ mt: 0.5 }}>
                        <Typography variant="caption" color="text.secondary" sx={{ flex: '1 1 180px' }}>
                            {translate('app.farm_practices.steps_hint')}
                        </Typography>
                        <Button
                            size="small"
                            color={practice.status === 'abandoned' ? 'primary' : 'inherit'}
                            onClick={() => setStatus(practice.status === 'abandoned' ? 'planned' : 'abandoned')}
                        >
                            {translate(practice.status === 'abandoned' ? 'app.farm_practices.resume' : 'app.farm_practices.abandon')}
                        </Button>
                    </Stack>
                )}
            </Box>
        </Box>
    );

    const tabBar = (
        <Tabs
            value={tab}
            onChange={(_event, value: TabKey) => setTab(value)}
            variant={phone ? 'fullWidth' : 'scrollable'}
            allowScrollButtonsMobile
            // A phone: every tab in sight, their words on two lines if need be.
            sx={{ mb: '-1px', ...(phone ? { '& .MuiTab-root': { minWidth: 0, px: 0.5, fontSize: 13.5, lineHeight: 1.2, whiteSpace: 'normal' } } : {}) }}
        >
            <Tab value="years" label={translate('app.farm_practices.yearly')} />
            <Tab value="details" label={translate('app.farm_practices.details')} />
            {readsNotes && <Tab value="notes" label={<TabLabel label={translate('app.farm_practices.notes')} count={notes} />} />}
            <Tab value="documents" label={<TabLabel label={translate('app.tabs.documents')} count={documents} />} />
        </Tabs>
    );

    const body = (
        <>
            {tab === 'years' && (
                <>
                    <YearFigures practice={practice} />
                    <YearsTable practice={practice} canEdit={canEdit} />
                </>
            )}
            {tab === 'details' && <DetailsPanel practice={practice} />}
            {tab === 'notes' && readsNotes && <NotesThread farmPracticeId={String(practice.id)} />}
            {tab === 'documents' && (
                <>
                    <Stack direction="row" alignItems="center" gap={2} sx={{ mb: 1.5 }}>
                        <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>
                            {translate('app.farm_practices.documents_hint')}
                        </Typography>
                        <UploadDocumentsButton
                            producerId={practice.producer_id}
                            organizationId={practice.organization_id}
                            farmId={practice.farm_id}
                            farmPracticeId={String(practice.id)}
                            variant="outlined"
                            size="small"
                        />
                    </Stack>
                    <RecordContextProvider value={practice}>
                        <ReferenceManyField
                            reference="documents"
                            target="farm_practice_id"
                            sort={{ field: 'created_at', order: 'DESC' }}
                            perPage={50}
                            label={false}
                        >
                            {phone ? <DocumentsPhoneList /> : <DocumentsTable />}
                        </ReferenceManyField>
                    </RecordContextProvider>
                </>
            )}
        </>
    );

    return (
        <>
            {phone ? (
                // On a phone the header scrolls away with the content; only the tabs stay on top.
                <DialogContent sx={{ p: 0 }}>
                    {header}
                    <Box
                        sx={{
                            position: 'sticky',
                            top: 0,
                            zIndex: 2,
                            mt: 0.5,
                            px: 1,
                            bgcolor: 'background.paper',
                            borderBottom: `1px solid ${tokens.divider}`,
                        }}
                    >
                        {tabBar}
                    </Box>
                    <Box sx={{ px: 2, py: 2 }}>{body}</Box>
                </DialogContent>
            ) : (
                <>
                    <Box sx={{ flexShrink: 0, borderBottom: `1px solid ${tokens.divider}` }}>
                        {header}
                        <Box sx={{ px: 3, mt: 0.5 }}>{tabBar}</Box>
                    </Box>
                    <DialogContent sx={{ px: 3, py: 2.5 }}>{body}</DialogContent>
                </>
            )}

            <DialogActions
                sx={{
                    px: { xs: 2, sm: 3 },
                    py: 1.5,
                    borderTop: `1px solid ${tokens.divider}`,
                }}
            >
                {canEdit && (
                    <Button color="error" startIcon={<DeleteOutlineIcon />} onClick={removePractice}>
                        {translate('app.farm_practices.remove')}
                    </Button>
                )}
                <Box sx={{ flex: 1 }} />
                <Button onClick={onClose}>{translate('ra.action.close')}</Button>
            </DialogActions>

            {editing && (
                <FarmPracticeDialog
                    farm={{ id: practice.farm_id, producer_id: practice.producer_id }}
                    practice={practice}
                    onClose={() => {
                        setEditing(false);
                        refresh();
                    }}
                />
            )}
        </>
    );
};

/**
 * Everything about one practice of a farm, in a dialog over the list: who and
 * where in the header with its progress (a click on a step changes it), then
 * one tab each for the yearly follow-up, the details of the plan, the notes
 * and the documents.
 */
export const PracticeDialog = ({ practice, onClose }: { practice: FarmPractice | null; onClose: () => void }) => {
    const fullScreen = useCompact();
    // Keeps the last practice while the dialog fades out, so it does not go blank.
    const last = useRef<FarmPractice | null>(practice);
    if (practice) last.current = practice;
    const shown = practice ?? last.current;
    return (
        <Dialog
            open={Boolean(practice)}
            onClose={onClose}
            fullWidth
            maxWidth={false}
            fullScreen={fullScreen}
            scroll="paper"
            aria-labelledby="practice-dialog-title"
            slotProps={{
                paper: {
                    // Wide enough for the year table's eight columns, each title on two lines at most.
                    sx: fullScreen ? {} : { maxWidth: 1120, height: 'min(860px, calc(100% - 64px))' },
                },
            }}
        >
            {shown && <PracticeContent key={shown.id} practice={shown} onClose={onClose} phone={fullScreen} />}
        </Dialog>
    );
};
