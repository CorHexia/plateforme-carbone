import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Box, Button, Card, LinearProgress, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import { ListContextProvider, Title, useList, useListContext, useTranslate } from 'react-admin';
import { ChipDivider, FilterBar, MultiPicker, NoMatch, ToggleChip, ToggleChips, filtersActive } from '../common/FilterBar';
import { useCompact } from '../compact/useCompact';
import { DeliverablesIcon } from '../icons';
import { areaTint, tokens } from '../theme';
import { useDeliverableActions, useDeliverableRights, useDeliverables } from './data';
import { DeliverableDialog } from './DeliverableDialog';
import { DeliverableFormDialog } from './DeliverableForm';
import { DeliverableRows } from './DeliverableRows';
import {
    DUE_SOON_DAYS,
    LATE_COLOR,
    STATUS_COLORS,
    STEP_STATUSES,
    byUrgency,
    isDueSoon,
    isLate,
    linkKey,
    peopleOf,
    personName,
    stateOf,
    targetsOf,
    todayIso,
    type Deliverable,
    type DeliverableState,
    type LinkKind,
} from './model';
import { LINK_ICONS } from './parts';
import { QuickAdd } from './QuickAdd';

// Every livrable in one list, most urgent first: late ones, then by due date,
// done ones last. Add one in a line at the top (Entrée), or with the whole
// form ("Nouveau livrable"); a line opens it, its round mark ticks it (or
// shows its steps' progress). The filters work on the rows in the page: words,
// what they concern, "mine", how urgent, how they stand.

type Urgency = 'late' | 'soon' | 'later';
type Row = Deliverable & {
    state: DeliverableState;
    urgency: Urgency;
    order: number;
    /** "farm:…" for each thing it concerns. */
    link_keys: string[];
    /** Its responsible person and its steps'. */
    people: string[];
    // Plain words the search box reads (it reads the text fields of a row).
    links_text: string;
    responsible_name: string;
};

const toRows = (deliverables: Deliverable[], today: string): Row[] =>
    [...deliverables].sort(byUrgency(today)).map((deliverable, order) => {
        const targets = targetsOf(deliverable);
        return {
            ...deliverable,
            state: stateOf(deliverable),
            urgency: isLate(deliverable, today) ? 'late' : isDueSoon(deliverable, today) ? 'soon' : 'later',
            order,
            link_keys: targets.map(linkKey),
            people: peopleOf(deliverable),
            links_text: targets.map((target) => target.name).join(' '),
            responsible_name: personName(deliverable.responsible) ?? '',
        };
    });

type LinkOption = { id: string; kind: LinkKind; name: string };

const Filters = ({ rows, myId, action }: { rows: Row[]; myId: string | null; action?: ReactNode }) => {
    const translate = useTranslate();
    const { filterValues, setFilters, total = 0 } = useListContext<Row>();
    const linked = useMemo(() => {
        const found = new Map<string, LinkOption>();
        for (const row of rows) for (const target of targetsOf(row)) found.set(linkKey(target), { id: linkKey(target), kind: target.kind, name: target.name });
        return [...found.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
    }, [rows]);
    const count = (urgency: Urgency) => rows.filter((row) => row.urgency === urgency).length;
    const mine = Boolean(myId) && Array.isArray(filterValues.people) && filterValues.people.includes(myId);
    return (
        <FilterBar
            placeholder={translate('app.deliverables.search')}
            count={translate('app.deliverables.deliverable_count', { smart_count: total })}
            action={action}
            fields={
                <MultiPicker
                    label={translate('app.deliverables.links')}
                    options={linked}
                    column="link_keys"
                    name={(option) => option.name}
                    detail={(option) => translate(`app.deliverables.link_kinds.${option.kind}`)}
                    picture={(option, size) => {
                        const Icon = LINK_ICONS[option.kind];
                        return (
                            <Box sx={{ width: size, height: size, borderRadius: '8px', display: 'grid', placeItems: 'center', bgcolor: tokens.surface, flexShrink: 0 }}>
                                <Icon size={Math.round(size * 0.65)} />
                            </Box>
                        );
                    }}
                    count={(picked) => translate('app.deliverables.links_picked', { smart_count: picked })}
                    width={260}
                />
            }
            toggles={
                <>
                    {myId && (
                        <ToggleChip
                            label={translate('app.deliverables.mine')}
                            on={mine}
                            onClick={() => setFilters({ ...filterValues, people: mine ? undefined : [myId] }, undefined)}
                        />
                    )}
                    <ChipDivider />
                    <ToggleChips
                        column="urgency"
                        values={['late', 'soon'] as const}
                        label={(urgency) => translate(`app.deliverables.urgency_${urgency}`, { count: count(urgency), days: DUE_SOON_DAYS })}
                        color={(urgency) => (urgency === 'late' ? LATE_COLOR : STATUS_COLORS.blocked)}
                    />
                    <ChipDivider />
                    <ToggleChips
                        column="state"
                        values={STEP_STATUSES}
                        label={(state) => translate(`app.deliverables.status.${state}`)}
                        color={(state) => STATUS_COLORS[state]}
                    />
                </>
            }
        />
    );
};

const Empty = ({ canWrite }: { canWrite: boolean }) => {
    const translate = useTranslate();
    return (
        <Card sx={{ p: { xs: 3, md: 5 }, textAlign: 'center' }}>
            <Box sx={{ display: 'inline-grid', placeItems: 'center', width: 64, height: 64, borderRadius: 4, bgcolor: areaTint('projects'), mb: 1.5 }}>
                <DeliverablesIcon size={36} />
            </Box>
            <Typography variant="h6">{translate('app.deliverables.empty_title')}</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, maxWidth: 560, mx: 'auto' }}>
                {translate(canWrite ? 'app.deliverables.empty_body' : 'app.deliverables.empty_body_read')}
            </Typography>
        </Card>
    );
};

const Rows = ({ canWrite, onOpen, added }: { canWrite: boolean; onOpen: (row: Deliverable) => void; added: string[] }) => {
    const { data = [], filterValues } = useListContext<Row>();
    const { setDone } = useDeliverableActions();
    if (data.length === 0) {
        return <Card>{filtersActive(filterValues) ? <NoMatch title="app.deliverables.no_match_title" body="app.deliverables.no_match_body" /> : null}</Card>;
    }
    return <DeliverableRows rows={data} canWrite={canWrite} onOpen={onOpen} onToggle={(row, done) => void setDone(row, done)} added={added} />;
};

/** The filters a link may carry: ?urgency=late, ?state=blocked (from the overview's "À faire"). */
const initialFilter = (params: URLSearchParams) => {
    const filter: Record<string, string[]> = {};
    const urgency = params.getAll('urgency').filter((value) => ['late', 'soon'].includes(value));
    const state = [...params.getAll('state'), ...params.getAll('status')].filter((value) => (STEP_STATUSES as readonly string[]).includes(value));
    if (urgency.length > 0) filter.urgency = urgency;
    if (state.length > 0) filter.state = state;
    return filter;
};

/**
 * Livrables: the team's to-do list of things to deliver. ?open=<id> opens one
 * from a link; ?new opens the form.
 */
export const DeliverableList = () => {
    const translate = useTranslate();
    const phone = useCompact();
    const [params, setParams] = useSearchParams();
    const { deliverables, isPending } = useDeliverables();
    const { canWrite, myId } = useDeliverableRights();
    const today = todayIso();
    const rows = useMemo(() => toRows(deliverables, today), [deliverables, today]);
    const [filter] = useState(() => initialFilter(params));
    const list = useList<Row>({ data: rows, isPending, filter, sort: { field: 'order', order: 'ASC' }, perPage: 100_000 });
    const [form, setForm] = useState<{ name: string } | null>(params.has('new') ? { name: '' } : null);
    // Added during this visit, newest first (they stay at the top of the list).
    const [added, setAdded] = useState<string[]>([]);
    const addOne = (id: string) => setAdded((current) => [id, ...current.filter((other) => other !== id)]);
    const openId = params.get('open');
    const open = openId ? (deliverables.find((deliverable) => deliverable.id === openId) ?? null) : null;
    const setOpen = (id: string | null) =>
        setParams(
            (current) => {
                const next = new URLSearchParams(current);
                if (id) next.set('open', id);
                else next.delete('open');
                return next;
            },
            { replace: !id },
        );
    // The filters a link brought are in the list now: the address keeps only the open livrable.
    useEffect(() => {
        if (params.has('urgency') || params.has('status') || params.has('state') || params.has('new')) {
            setParams(
                (current) => {
                    const next = new URLSearchParams(current);
                    for (const key of ['urgency', 'status', 'state', 'new']) next.delete(key);
                    return next;
                },
                { replace: true },
            );
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const newButton = canWrite ? (
        <Button variant="contained" startIcon={<AddRoundedIcon />} onClick={() => setForm({ name: '' })} sx={{ boxShadow: 'none', whiteSpace: 'nowrap' }}>
            {translate(phone ? 'app.deliverables.new_short' : 'app.deliverables.new')}
        </Button>
    ) : undefined;
    const quickAdd = canWrite ? <QuickAdd onAdded={addOne} onMore={(name) => setForm({ name })} /> : null;

    return (
        <Box>
            <Title title="app.deliverables.list_title" />
            {isPending ? (
                <LinearProgress />
            ) : rows.length === 0 ? (
                <>
                    {newButton && <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 1.5 }}>{newButton}</Box>}
                    {quickAdd}
                    <Empty canWrite={canWrite} />
                </>
            ) : (
                <ListContextProvider value={list}>
                    <Filters rows={rows} myId={myId} action={newButton} />
                    {quickAdd}
                    <Rows canWrite={canWrite} onOpen={(row) => setOpen(row.id)} added={added} />
                </ListContextProvider>
            )}
            <DeliverableDialog deliverable={open} onClose={() => setOpen(null)} />
            {form && (
                <DeliverableFormDialog
                    deliverable={null}
                    name={form.name}
                    onClose={() => setForm(null)}
                    onCreated={addOne}
                    onSaved={setOpen}
                />
            )}
        </Box>
    );
};
