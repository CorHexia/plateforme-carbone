import { useMemo } from 'react';
import { Box, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import { useTranslate } from 'react-admin';
import { Col, Faint, PhoneList, PhoneRow, TableFrame, widthOf, type Width } from '../common/DataTable';
import { useCompact } from '../compact/useCompact';
import { isLate, personName, progressOf, stateOf, todayIso, type Deliverable } from './model';
import { DoneMark, DueCell, DueLine, LinkChips, ProgressBar, StateLabel, lateRowSx, progressColor } from './parts';

// A list of livrables, as a table on a computer and as lines on a phone: the
// round mark (tick, or the ring of the steps' progress), the name and what it
// concerns, its progress, when it is due, who sees it through. A line opens
// the livrable. Used by the Livrables page and by the Livrables tab of a
// project, farm, producer, partner and external party.

// Fits a 1280 px screen with the menu open (960 px at least); roomier from 1536 px.
const W: Record<'mark' | 'progress' | 'due' | 'responsible' | 'open', Width> = {
    mark: 52,
    progress: { xs: 150, xl: 200 },
    due: { xs: 160, xl: 180 },
    responsible: { xs: 130, xl: 180 },
    open: 40,
};
const MIN_WIDTH = widthOf(Object.values(W)) + 240;

type Props = {
    rows: Deliverable[];
    canWrite: boolean;
    onOpen: (deliverable: Deliverable) => void;
    onToggle: (deliverable: Deliverable, done: boolean) => void;
    /** The record whose page the list is on ("farm:…"): its chip is left out. */
    hide?: string;
    /**
     * Added during this visit, newest first: they stay at the top, under the
     * add line, so what was just typed is in sight; the newest glows briefly.
     */
    added?: string[];
};

type Inner = Omit<Props, 'added'> & { fresh: string | null };

const freshSx = (on: boolean) =>
    on
        ? {
              '@keyframes deliverable-fresh': { from: { backgroundColor: 'rgba(27, 175, 122, 0.22)' }, to: { backgroundColor: 'transparent' } },
              animation: 'deliverable-fresh 2.4s ease-out',
              '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
          }
        : {};

const doneText = (done: boolean) => (done ? { color: 'text.secondary', textDecoration: 'line-through', textDecorationColor: 'rgba(127,127,127,0.6)' } : {});

const Table = ({ rows, canWrite, onOpen, onToggle, hide, fresh }: Inner) => {
    const translate = useTranslate();
    const today = todayIso();
    return (
        <TableFrame minWidth={MIN_WIDTH} sx={{ '& .MuiTableCell-body': { height: 60, py: 0.75 } }}>
            <colgroup>
                <Col width={W.mark} />
                <Col />
                <Col width={W.progress} />
                <Col width={W.due} />
                <Col width={W.responsible} />
                <Col width={W.open} />
            </colgroup>
            <TableHead>
                <TableRow>
                    <TableCell className="pinned" />
                    <TableCell>{translate('resources.deliverables.fields.name')}</TableCell>
                    <TableCell>{translate('app.deliverables.progress')}</TableCell>
                    <TableCell>{translate('resources.deliverables.fields.due_date')}</TableCell>
                    <TableCell>{translate('resources.deliverables.fields.responsible_id')}</TableCell>
                    <TableCell />
                </TableRow>
            </TableHead>
            <TableBody>
                {rows.map((row) => (
                    <TableRow key={row.id} hover onClick={() => onOpen(row)} sx={{ cursor: 'pointer', ...lateRowSx(isLate(row, today)), ...freshSx(fresh === row.id) }}>
                        <TableCell className="pinned center" sx={{ px: '12px !important' }}>
                            <Box sx={{ display: 'flex', justifyContent: 'center' }}>
                                <DoneMark deliverable={row} canWrite={canWrite} onToggle={(done) => onToggle(row, done)} onOpen={() => onOpen(row)} />
                            </Box>
                        </TableCell>
                        <TableCell sx={{ maxWidth: 0 }}>
                            <Typography component="div" noWrap sx={{ fontSize: 14.5, fontWeight: 600, ...doneText(row.done) }} title={row.name}>
                                {row.name}
                            </Typography>
                            <Box sx={{ mt: 0.5, minHeight: 22, display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
                                {stateOf(row) === 'blocked' && (
                                    <Box sx={{ flexShrink: 0, whiteSpace: 'nowrap' }}>
                                        <StateLabel state="blocked" />
                                    </Box>
                                )}
                                <LinkChips deliverable={row} hide={hide} />
                            </Box>
                        </TableCell>
                        <TableCell>
                            <ProgressCellLine row={row} today={today} />
                        </TableCell>
                        <TableCell>
                            <DueCell deliverable={row} today={today} />
                        </TableCell>
                        <TableCell>
                            <Typography noWrap sx={{ fontSize: 14 }}>
                                {personName(row.responsible) || <Faint />}
                            </Typography>
                        </TableCell>
                        <TableCell className="center" sx={{ px: '4px !important' }}>
                            <ChevronRightRoundedIcon fontSize="small" sx={{ color: 'text.secondary', verticalAlign: 'middle' }} />
                        </TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </TableFrame>
    );
};

/** The progress, and its steps done over all; a livrable without steps says so instead of a bar at 0 or 100. */
const ProgressCellLine = ({ row, today }: { row: Deliverable; today: string }) => {
    const translate = useTranslate();
    const steps = row.steps ?? [];
    const done = steps.filter((step) => step.status === 'done').length;
    if (steps.length === 0) {
        return (
            <Typography component="div" sx={{ fontSize: 13, color: 'text.secondary' }}>
                {translate(row.done ? 'app.deliverables.status.done' : 'app.deliverables.no_steps_short')}
            </Typography>
        );
    }
    return (
        <Box sx={{ minWidth: 0 }}>
            <ProgressBar value={progressOf(row)} color={progressColor(row, today)} label={translate('app.deliverables.progress_of', { name: row.name })} />
            <Typography component="div" noWrap sx={{ fontSize: 12.5, color: 'text.secondary', mt: 0.25 }}>
                {translate('app.deliverables.steps_done', { done, smart_count: steps.length })}
            </Typography>
        </Box>
    );
};

const Phone = ({ rows, canWrite, onOpen, onToggle, hide, fresh }: Inner) => {
    const translate = useTranslate();
    const today = todayIso();
    return (
        <PhoneList>
            {rows.map((row) => {
                const steps = row.steps ?? [];
                const done = steps.filter((step) => step.status === 'done').length;
                return (
                    <Box key={row.id} sx={{ ...lateRowSx(isLate(row, today)), ...freshSx(fresh === row.id) }}>
                        <PhoneRow
                            onClick={() => onOpen(row)}
                            main={
                                <Box sx={{ display: 'flex', gap: 1.25, alignItems: 'flex-start' }}>
                                    <Box sx={{ pt: 0.25 }}>
                                        <DoneMark deliverable={row} canWrite={canWrite} onToggle={(value) => onToggle(row, value)} onOpen={() => onOpen(row)} size={24} />
                                    </Box>
                                    <Box sx={{ flex: 1, minWidth: 0 }}>
                                        <Typography sx={{ fontSize: 14.5, fontWeight: 600, lineHeight: 1.35, ...doneText(row.done) }}>{row.name}</Typography>
                                        <Box sx={{ mt: 0.5 }}>
                                            <LinkChips deliverable={row} hide={hide} max={2} />
                                        </Box>
                                    </Box>
                                </Box>
                            }
                            details={
                                <>
                                    {steps.length > 0 && <span>{translate('app.deliverables.steps_done', { done, smart_count: steps.length })}</span>}
                                    {stateOf(row) === 'blocked' && <StateLabel state="blocked" />}
                                    <DueLine deliverable={row} today={today} />
                                    {personName(row.responsible) && <span>{personName(row.responsible)}</span>}
                                </>
                            }
                            end={<ChevronRightRoundedIcon fontSize="small" sx={{ color: 'text.secondary', mt: 0.25 }} />}
                        />
                    </Box>
                );
            })}
        </PhoneList>
    );
};

export const DeliverableRows = ({ added = [], rows, ...props }: Props) => {
    const phone = useCompact();
    const ordered = useMemo(() => {
        if (added.length === 0) return rows;
        const place = new Map(added.map((id, index) => [id, index]));
        const recent = rows.filter((row) => place.has(row.id)).sort((a, b) => place.get(a.id)! - place.get(b.id)!);
        return recent.length === 0 ? rows : [...recent, ...rows.filter((row) => !place.has(row.id))];
    }, [rows, added]);
    const inner = { ...props, rows: ordered, fresh: added[0] ?? null };
    return phone ? <Phone {...inner} /> : <Table {...inner} />;
};
