import { Fragment, useState } from 'react';
import {
    Box,
    Button,
    Chip,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    Stack,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    Tooltip,
    Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded';
import CloseIcon from '@mui/icons-material/Close';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import { useFormState, useWatch } from 'react-hook-form';
import {
    DateInput,
    useCanAccess,
    useDataProvider,
    useDelete,
    useGetList,
    useLocaleState,
    useNotify,
    useRecordContext,
    useRefresh,
    useTranslate,
    type RaRecord,
} from 'react-admin';
import { Link } from 'react-router-dom';
import { Col, Faint, HeadLabel, PhoneGroup, PhoneList, PhoneRow, TableFrame } from '../common/DataTable';
import { Form, FormErrorSummary } from '../common/Form';
import { useCompact } from '../compact/useCompact';
import { useConfirm } from '../common/confirm';
import { SectionCard } from '../common/SectionCard';
import { PRODUCTION_EMOJI, TRANSFER_REASON_EMOJI } from '../domain';
import { usePartnerTypes } from '../partnerTypes/partnerTypes';
import { FarmsIcon, PartnersIcon } from '../icons';
import { formatCalendarDate } from '../lib/format';
import { PartnerLogo, type PartnerLike } from '../partners/PartnerLogo';
import { ProducerAvatar } from '../producers/ProducerAvatar';
import { localToday } from '../program/FarmProjectsCard';
import { EnrollmentStatusCell } from '../program/EnrollmentStatus';
import { handoversDuring, type FarmEnrollment } from '../program/useFarmProjects';
import { areaTint, tint, tokens } from '../theme';
import { RoleChips, SavedRolePicker, rolesOf } from './PartnerRoles';
import type { ProjectRecord } from './ProjectCard';
import { FarmPicker, PartnerPicker, type FarmPick, type PartnerPick } from './ProjectForm';

type PartnerRow = RaRecord & {
    project_id: string;
    partner_id: string;
    roles?: string[];
    partner: (PartnerLike & { partner_types: string[]; city: string | null; status: string }) | null;
};

const useFailed = () => {
    const notify = useNotify();
    return (error: unknown) => notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });
};

/** A name in a table that opens its record. */
const nameLink = {
    display: 'block',
    fontWeight: 600,
    color: 'text.primary',
    textDecoration: 'none',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    '&:hover': { textDecoration: 'underline' },
} as const;

const secondLine = { fontSize: 12.5, fontWeight: 400, color: 'text.secondary', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } as const;

/** A project's list with nobody yet (a project may have no partner and no farm): what it means, and how to fill it for those who may. */
const NobodyYet = ({ emoji, text, hint }: { emoji: string; text: string; hint?: string }) => {
    const translate = useTranslate();
    return (
        <Box sx={{ py: 4, px: 2, textAlign: 'center' }}>
            <Typography sx={{ fontSize: 32, lineHeight: 1 }} aria-hidden>
                {emoji}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1, maxWidth: 440, mx: 'auto' }}>
                {translate(text)}
            </Typography>
            {hint && (
                <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.5, maxWidth: 440, mx: 'auto' }}>
                    {translate(hint)}
                </Typography>
            )}
        </Box>
    );
};

/** Partners are added several at a time, each with its roles (its profile's types come ticked). */
const AddPartnerDialog = ({ project, taken, onClose }: { project: ProjectRecord; taken: Set<string>; onClose: () => void }) => {
    const translate = useTranslate();
    const dataProvider = useDataProvider();
    const notify = useNotify();
    const failed = useFailed();
    const [start, setStart] = useState<{ round: number; picks: PartnerPick[] }>({ round: 0, picks: [] });

    const handleSubmit = async (values: Record<string, unknown>) => {
        const picks = (values.partner_list as PartnerPick[] | undefined) ?? [];
        const left: PartnerPick[] = [];
        let error: unknown = null;
        for (const pick of picks) {
            try {
                await dataProvider.create('project_partners', { data: { project_id: project.id, partner_id: pick.partner_id, roles: pick.roles } });
            } catch (caught) {
                left.push(pick);
                error = caught;
            }
        }
        if (left.length === 0) {
            notify('app.projects.partners_added', { type: 'success', messageArgs: { smart_count: picks.length } });
            onClose();
            return;
        }
        failed(error);
        setStart((current) => ({ round: current.round + 1, picks: left }));
    };

    return (
        <Dialog open onClose={onClose} fullWidth maxWidth="sm">
            <Form key={start.round} record={{ partner_list: start.picks }} onSubmit={handleSubmit}>
                <DialogTitle>{translate('app.projects.add_partner')}</DialogTitle>
                <DialogContent>
                    <PartnerPicker exclude={taken} />
                </DialogContent>
                <MembersActions source="partner_list" label="app.projects.add_partners_count" onClose={onClose} />
            </Form>
        </Dialog>
    );
};

/** Cancel, and a button that says how many will be added. */
const MembersActions = ({ source, label, onClose }: { source: string; label: string; onClose: () => void }) => {
    const translate = useTranslate();
    const { isSubmitting } = useFormState();
    const picks: unknown[] = useWatch({ name: source }) ?? [];
    return (
        <DialogActions sx={{ px: 3, pb: 2 }}>
            <FormErrorSummary />
            <Button onClick={onClose} color="inherit" disabled={isSubmitting}>
                {translate('ra.action.cancel')}
            </Button>
            <Button
                type="submit"
                variant="contained"
                disabled={isSubmitting || picks.length === 0}
                startIcon={isSubmitting ? <CircularProgress size={16} color="inherit" /> : undefined}
            >
                {translate(label, { smart_count: Math.max(picks.length, 1) })}
            </Button>
        </DialogActions>
    );
};

/** A partner, as the first cell of its line: its logo, its name (a link to its page) and what it is. */
const PartnerCell = ({ row }: { row: PartnerRow }) => {
    const partnerTypes = usePartnerTypes();
    return (
        <Stack direction="row" gap={1.25} alignItems="center" sx={{ minWidth: 0 }}>
            {row.partner && <PartnerLogo partner={row.partner} size={32} />}
            <Box sx={{ minWidth: 0 }}>
                <Box component={Link} to={`/partners/${row.partner_id}/show`} sx={nameLink}>
                    {row.partner?.name}
                </Box>
                <Box sx={secondLine}>
                    {partnerTypes.names(row.partner?.partner_types) || row.partner?.city || ''}
                </Box>
            </Box>
        </Stack>
    );
};

/**
 * The project's partners as a table: who, and only the roles they have in the
 * project. Managers change a partner's roles in its line (saved as they are
 * ticked), add partners and remove them.
 */
export const ProjectPartnersPanel = () => {
    const project = useRecordContext<ProjectRecord>();
    const translate = useTranslate();
    const confirm = useConfirm();
    const refresh = useRefresh();
    const failed = useFailed();
    const [adding, setAdding] = useState(false);
    const [editingId, setEditingId] = useState<RaRecord['id'] | null>(null);
    const [remove] = useDelete();
    const { canAccess } = useCanAccess({ resource: 'project_partners', action: 'edit' });
    const { data: rows = [], isPending, refetch } = useGetList<PartnerRow>(
        'project_partners',
        { filter: { project_id: project?.id }, pagination: { page: 1, perPage: 200 }, sort: { field: 'created_at', order: 'ASC' } },
        { enabled: Boolean(project) },
    );
    const phone = useCompact();
    if (!project) return null;
    const editable = canAccess === true;
    const changed = () => {
        refetch();
        refresh();
    };
    // Done (while its roles are being changed), else change the roles or remove the partner.
    const rowActions = (row: PartnerRow, editing: boolean) => {
        const name = row.partner?.name ?? '';
        return editing ? (
            <Button
                size="small"
                variant="outlined"
                onClick={() => {
                    setEditingId(null);
                    changed();
                }}
            >
                {translate('app.projects.roles_done')}
            </Button>
        ) : (
            <>
                <Tooltip title={translate('app.projects.edit_roles')}>
                    <IconButton size="small" aria-label={`${translate('app.projects.edit_roles')} · ${name}`} onClick={() => setEditingId(row.id)} sx={{ color: 'text.secondary' }}>
                        <EditOutlinedIcon fontSize="small" />
                    </IconButton>
                </Tooltip>
                <Tooltip title={translate('app.projects.remove')}>
                    <IconButton
                        size="small"
                        aria-label={`${translate('app.projects.remove')} · ${name}`}
                        onClick={async () => {
                            // The last one too: a project may go on without partners.
                            const question = translate('app.projects.confirm_remove_partner', { name });
                            if (!(await confirm(question, { confirm: 'app.projects.remove', danger: true }))) return;
                            remove('project_partners', { id: row.id, previousData: row }, { mutationMode: 'pessimistic', onSuccess: changed, onError: failed });
                        }}
                        sx={{ color: 'text.secondary' }}
                    >
                        <CloseIcon fontSize="small" />
                    </IconButton>
                </Tooltip>
            </>
        );
    };

    return (
        <SectionCard
            title="app.tabs.partners"
            icon={<PartnersIcon />}
            action={
                editable ? (
                    <Button variant="contained" startIcon={<AddIcon />} onClick={() => setAdding(true)}>
                        {translate('app.projects.add_partner')}
                    </Button>
                ) : null
            }
        >
            {isPending ? null : rows.length === 0 ? (
                <NobodyYet emoji="🤝" text="app.project_empty.no_partners" hint={editable ? 'app.project_empty.no_partners_hint' : undefined} />
            ) : phone ? (
                <PhoneList>
                    {rows.map((row) => {
                        const editing = editable && editingId === row.id;
                        return (
                            <PhoneRow
                                key={row.id}
                                main={<PartnerCell row={row} />}
                                details={editing ? <Box sx={{ width: '100%' }}><SavedRolePicker row={row} /></Box> : <RoleChips roles={rolesOf(row)} />}
                                end={editable ? rowActions(row, editing) : undefined}
                            />
                        );
                    })}
                </PhoneList>
            ) : (
                <TableFrame minWidth={520}>
                    <colgroup>
                        <Col />
                        <Col width="55%" />
                        {editable && <Col width={104} />}
                    </colgroup>
                    <TableHead>
                        <TableRow>
                            <TableCell className="pinned">
                                <HeadLabel label={translate('resources.project_partners.fields.partner_id')} />
                            </TableCell>
                            <TableCell>
                                <HeadLabel label={translate('app.projects.roles')} />
                            </TableCell>
                            {editable && <TableCell />}
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {rows.map((row) => {
                            const editing = editable && editingId === row.id;
                            return (
                                <TableRow key={row.id} sx={{ bgcolor: editing ? tokens.surface : 'background.paper', verticalAlign: editing ? 'top' : 'middle' }}>
                                    <TableCell className="pinned">
                                        <PartnerCell row={row} />
                                    </TableCell>
                                    <TableCell>{editing ? <SavedRolePicker row={row} /> : <RoleChips roles={rolesOf(row)} />}</TableCell>
                                    {editable && (
                                        <TableCell sx={{ px: '6px !important', textAlign: 'right', whiteSpace: 'nowrap' }}>
                                            {rowActions(row, editing)}
                                        </TableCell>
                                    )}
                                </TableRow>
                            );
                        })}
                    </TableBody>
                </TableFrame>
            )}
            {adding && (
                <AddPartnerDialog
                    project={project}
                    taken={new Set(rows.map((row) => row.partner_id))}
                    onClose={() => {
                        setAdding(false);
                        changed();
                    }}
                />
            )}
        </SectionCard>
    );
};

/** Farms are enrolled several at a time, producer by producer, all on the same date. */
const AddFarmsDialog = ({ project, taken, onClose }: { project: ProjectRecord; taken: Set<string>; onClose: () => void }) => {
    const translate = useTranslate();
    const dataProvider = useDataProvider();
    const notify = useNotify();
    const failed = useFailed();
    const [start, setStart] = useState<{ round: number; picks: FarmPick[]; date: string | null }>({
        round: 0,
        picks: [],
        date: localToday(),
    });

    const handleSubmit = async (values: Record<string, unknown>) => {
        const picks = (values.farm_list as FarmPick[] | undefined) ?? [];
        const date = (values.enrolled_on as string | null | undefined) || null;
        const left: FarmPick[] = [];
        let error: unknown = null;
        for (const pick of picks) {
            try {
                await dataProvider.create('project_farms', { data: { project_id: project.id, farm_id: pick.farm_id, enrolled_on: date } });
            } catch (caught) {
                left.push(pick);
                error = caught;
            }
        }
        if (left.length === 0) {
            notify('app.projects.farms_added', { type: 'success', messageArgs: { smart_count: picks.length } });
            onClose();
            return;
        }
        failed(error);
        setStart((current) => ({ round: current.round + 1, picks: left, date }));
    };

    return (
        <Dialog open onClose={onClose} fullWidth maxWidth="sm">
            <Form key={start.round} record={{ farm_list: start.picks, enrolled_on: start.date }} onSubmit={handleSubmit}>
                <DialogTitle>{translate('app.projects.add_farms')}</DialogTitle>
                <DialogContent>
                    <FarmPicker exclude={taken} />
                    <DateInput
                        source="enrolled_on"
                        label="resources.project_farms.fields.enrolled_on"
                        helperText="app.projects.enrolled_on_all"
                        size="medium"
                    />
                </DialogContent>
                <MembersActions source="farm_list" label="app.projects.add_farms_count" onClose={onClose} />
            </Form>
        </Dialog>
    );
};

/** "Reprise de … le …": each handover since the farm joined the project, the latest last. */
export const HandoverChips = ({ enrollment }: { enrollment: Pick<FarmEnrollment, 'enrolled_on' | 'farm'> }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const handovers = handoversDuring(enrollment);
    if (handovers.length === 0) return null;
    return (
        <Stack direction="row" gap={0.5} flexWrap="wrap" sx={{ mt: 0.5 }}>
            {handovers.map((handover) => (
                <Tooltip key={handover.id} title={handover.reason ? translate(`app.transfer_reason.${handover.reason}`) : ''}>
                    <Chip
                        size="small"
                        variant="outlined"
                        label={`${handover.reason ? `${TRANSFER_REASON_EMOJI[handover.reason]} ` : '🔁 '}${translate('app.farm.taken_over_from', {
                            name: handover.from_name,
                            date: formatCalendarDate(handover.transferred_on, locale),
                        })}`}
                    />
                </Tooltip>
            ))}
        </Stack>
    );
};

/** An enrolled farm, as the first cell of its line: what it raises, its name (a link), where, and its handovers during the project. */
const FarmCell = ({ row }: { row: FarmEnrollment }) => {
    const first = row.farm?.production_types?.[0] as keyof typeof PRODUCTION_EMOJI | undefined;
    const place = [row.farm?.city, row.farm?.region].filter(Boolean).join(', ');
    return (
        <Stack direction="row" gap={1.25} alignItems="flex-start" sx={{ minWidth: 0 }}>
            <Box
                aria-hidden
                sx={{ width: 30, height: 30, mt: '1px', borderRadius: '9px', display: 'grid', placeItems: 'center', bgcolor: areaTint('farms'), fontSize: 15, flexShrink: 0 }}
            >
                {first ? PRODUCTION_EMOJI[first] : '🏡'}
            </Box>
            <Box sx={{ minWidth: 0 }}>
                <Box component={Link} to={`/farms/${row.farm_id}/show/program`} sx={nameLink}>
                    {row.farm?.name}
                </Box>
                <Box sx={secondLine} title={row.notes ?? undefined}>
                    {[place, row.notes].filter(Boolean).join(' · ') || '—'}
                </Box>
                <HandoverChips enrollment={row} />
            </Box>
        </Stack>
    );
};

/**
 * The farms taking part, as a table under their producer: since when, where
 * each stands (managers change it from the line), and who ran it during the
 * project when it changed hands.
 */
export const ProjectFarmsPanel = () => {
    const project = useRecordContext<ProjectRecord>();
    const translate = useTranslate();
    const confirm = useConfirm();
    const refresh = useRefresh();
    const failed = useFailed();
    const [locale] = useLocaleState();
    const [adding, setAdding] = useState(false);
    const [remove] = useDelete();
    const { canAccess } = useCanAccess({ resource: 'project_farms', action: 'edit' });
    const phone = useCompact();
    const { data: rows = [], isPending, refetch } = useGetList<FarmEnrollment>(
        'project_farms',
        { filter: { project_id: project?.id }, pagination: { page: 1, perPage: 1000 }, sort: { field: 'created_at', order: 'ASC' } },
        { enabled: Boolean(project) },
    );
    if (!project) return null;
    const editable = canAccess === true;
    const changed = () => {
        refetch();
        refresh();
    };
    const removeFarm = (row: FarmEnrollment) => (
        <Tooltip title={translate('app.projects.remove')}>
            <IconButton
                size="small"
                aria-label={`${translate('app.projects.remove')} · ${row.farm?.name ?? ''}`}
                onClick={async () => {
                    const question = translate('app.projects.confirm_remove_farm', { name: row.farm?.name ?? '' });
                    if (!(await confirm(question, { confirm: 'app.projects.remove', danger: true }))) return;
                    remove('project_farms', { id: row.id, previousData: row }, { mutationMode: 'pessimistic', onSuccess: changed, onError: failed });
                }}
                sx={{ color: 'text.secondary' }}
            >
                <CloseIcon fontSize="small" />
            </IconButton>
        </Tooltip>
    );
    const groups = [...rows.reduce((map, row) => map.set(row.producer_id, [...(map.get(row.producer_id) ?? []), row]), new Map<string, FarmEnrollment[]>()).values()]
        .map((farms) => ({ producer: farms[0].producer, producerId: farms[0].producer_id, farms: [...farms].sort((a, b) => (a.farm?.name ?? '').localeCompare(b.farm?.name ?? '')) }))
        .sort((a, b) => (a.producer?.display_name ?? '').localeCompare(b.producer?.display_name ?? ''));

    return (
        <SectionCard
            title="app.tabs.farms"
            icon={<FarmsIcon />}
            subtitle={translate('app.projects.farms_hint')}
            action={
                editable ? (
                    <Button variant="contained" startIcon={<AddIcon />} onClick={() => setAdding(true)}>
                        {translate('app.projects.add_farms')}
                    </Button>
                ) : null
            }
        >
            {isPending ? null : rows.length === 0 ? (
                <NobodyYet emoji="🏡" text="app.project_empty.no_farms" hint={editable ? 'app.project_empty.no_farms_hint' : undefined} />
            ) : phone ? (
                <PhoneList>
                    {groups.map(({ producer, producerId, farms }) => (
                        <Fragment key={producerId}>
                            <PhoneGroup
                                start={producer ? <ProducerAvatar producer={producer as never} size={28} /> : undefined}
                                title={producer?.display_name}
                                subtitle={translate('app.projects.farm_count', { smart_count: farms.length })}
                                end={
                                    <IconButton
                                        size="small"
                                        component={Link}
                                        to={`/producers/${producerId}/show/projects`}
                                        aria-label={`${translate('app.projects.open_producer')} ${producer?.display_name ?? ''}`.trim()}
                                        sx={{ color: 'text.secondary' }}
                                    >
                                        <ArrowForwardRoundedIcon fontSize="small" />
                                    </IconButton>
                                }
                            />
                            {farms.map((row) => (
                                <PhoneRow
                                    key={row.id}
                                    indent
                                    main={<FarmCell row={row} />}
                                    details={
                                        <>
                                            <EnrollmentStatusCell row={row} name={row.farm?.name ?? ''} editable={editable} onChanged={changed} />
                                            {row.enrolled_on && <span>{translate('app.projects.enrolled_on', { date: formatCalendarDate(row.enrolled_on, locale) })}</span>}
                                        </>
                                    }
                                    end={editable ? removeFarm(row) : undefined}
                                />
                            ))}
                        </Fragment>
                    ))}
                </PhoneList>
            ) : (
                <TableFrame minWidth={560}>
                    <colgroup>
                        <Col />
                        <Col width={{ xs: 150, xl: 170 }} />
                        <Col width={{ xs: 150, xl: 170 }} />
                        <Col width={48} />
                    </colgroup>
                    <TableHead>
                        <TableRow>
                            <TableCell className="pinned">
                                <HeadLabel label={translate('resources.project_farms.fields.farm_id')} />
                            </TableCell>
                            <TableCell>
                                <HeadLabel label={translate('resources.project_farms.fields.enrolled_on')} />
                            </TableCell>
                            <TableCell>
                                <HeadLabel label={translate('resources.project_farms.fields.status')} />
                            </TableCell>
                            <TableCell />
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {groups.map(({ producer, producerId, farms }) => (
                            <Fragment key={producerId}>
                                <TableRow sx={{ bgcolor: tint(tokens.primary, 5, tokens.paper) }}>
                                    <TableCell colSpan={3} className="pinned">
                                        <Stack direction="row" alignItems="center" gap={1} sx={{ minWidth: 0 }}>
                                            {producer && <ProducerAvatar producer={producer as never} size={26} />}
                                            <Box sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                <Box component="span" sx={{ fontWeight: 700, fontSize: 14.5 }}>
                                                    {producer?.display_name}
                                                </Box>
                                                <Box component="span" sx={{ color: 'text.secondary', fontWeight: 400, fontSize: 13, ml: 1 }}>
                                                    {translate('app.projects.farm_count', { smart_count: farms.length })}
                                                </Box>
                                            </Box>
                                        </Stack>
                                    </TableCell>
                                    <TableCell sx={{ px: '4px !important', textAlign: 'center' }}>
                                        <Tooltip title={translate('app.projects.open_producer')} disableInteractive>
                                            <IconButton
                                                size="small"
                                                component={Link}
                                                to={`/producers/${producerId}/show/projects`}
                                                aria-label={`${translate('app.projects.open_producer')} ${producer?.display_name ?? ''}`.trim()}
                                                sx={{ color: 'text.secondary' }}
                                            >
                                                <ArrowForwardRoundedIcon fontSize="small" />
                                            </IconButton>
                                        </Tooltip>
                                    </TableCell>
                                </TableRow>
                                {farms.map((row) => (
                                    <TableRow key={row.id} sx={{ bgcolor: 'background.paper', '&:hover': { bgcolor: tokens.surface } }}>
                                        <TableCell className="pinned" sx={{ pl: '22px !important' }}>
                                            <FarmCell row={row} />
                                        </TableCell>
                                        <TableCell sx={{ whiteSpace: 'nowrap' }}>{row.enrolled_on ? formatCalendarDate(row.enrolled_on, locale) : <Faint />}</TableCell>
                                        <TableCell sx={{ fontSize: '13.5px !important' }}>
                                            <EnrollmentStatusCell row={row} name={row.farm?.name ?? ''} editable={editable} onChanged={changed} />
                                        </TableCell>
                                        <TableCell sx={{ px: '4px !important', textAlign: 'center' }}>{editable && removeFarm(row)}</TableCell>
                                    </TableRow>
                                ))}
                            </Fragment>
                        ))}
                    </TableBody>
                </TableFrame>
            )}
            {adding && (
                <AddFarmsDialog
                    project={project}
                    taken={new Set(rows.map((row) => row.farm_id))}
                    onClose={() => {
                        setAdding(false);
                        changed();
                    }}
                />
            )}
        </SectionCard>
    );
};
