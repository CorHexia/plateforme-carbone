import { useLayoutEffect, useRef, useState, type ComponentType, type MouseEvent } from 'react';
import { Box, ButtonBase, Chip, LinearProgress, Stack, Tooltip, Typography } from '@mui/material';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import { Link } from 'react-router-dom';
import { useLocaleState, useTranslate } from 'react-admin';
import { DotLabel } from '../common/DataTable';
import { ExternalPartiesIcon, FarmsIcon, PartnersIcon, ProducersIcon, ProjectsIcon, type NavIconProps } from '../icons';
import { formatCalendarDate, formatNumber } from '../lib/format';
import { tint, tokens } from '../theme';
import {
    LATE_COLOR,
    STATUS_COLORS,
    daysBetween,
    daysLate,
    isLate,
    progressOf,
    stateOf,
    targetsOf,
    todayIso,
    type Deliverable,
    type DeliverableState,
    type LinkKind,
    type LinkTarget,
} from './model';

export const LINK_ICONS: Record<LinkKind, ComponentType<NavIconProps>> = {
    project: ProjectsIcon,
    farm: FarmsIcon,
    producer: ProducersIcon,
    partner: PartnersIcon,
    external_party: ExternalPartiesIcon,
};

/** A status as a dot and its word, quieter than a chip: a livrable's ("Terminé") or a step's ("Fait"). */
export const StateLabel = ({ state, step = false }: { state: DeliverableState; step?: boolean }) => {
    const translate = useTranslate();
    return <DotLabel color={STATUS_COLORS[state]} label={translate(`app.deliverables.${step ? 'step_status' : 'status'}.${state}`)} />;
};

/** The colour of a livrable's progress: done green, late red, blocked amber, otherwise the theme's. */
export const progressColor = (deliverable: Deliverable, today = todayIso()) => {
    const state = stateOf(deliverable);
    if (state === 'done') return STATUS_COLORS.done;
    if (isLate(deliverable, today)) return LATE_COLOR;
    if (state === 'blocked') return STATUS_COLORS.blocked;
    return tokens.primary;
};

/** A thin bar and the percentage beside it. */
export const ProgressBar = ({
    value,
    color = tokens.primary,
    label,
    height = 6,
    strong,
}: {
    value: number;
    color?: string;
    label: string;
    height?: number;
    strong?: boolean;
}) => {
    const [locale] = useLocaleState();
    return (
        <Stack direction="row" alignItems="center" gap={1} sx={{ minWidth: 0 }}>
            <LinearProgress
                variant="determinate"
                value={value}
                aria-label={label}
                sx={{
                    flex: 1,
                    minWidth: 40,
                    height,
                    borderRadius: height,
                    bgcolor: tint(tokens.primary, 12, tokens.paper),
                    '& .MuiLinearProgress-bar': { borderRadius: height, bgcolor: color, transition: 'transform 0.35s ease' },
                }}
            />
            <Typography
                component="span"
                sx={{ fontSize: strong ? 15 : 13, fontWeight: strong ? 800 : 600, minWidth: strong ? 44 : 38, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}
            >
                {`${formatNumber(Math.round(value), locale)} %`}
            </Typography>
        </Stack>
    );
};

/** A ring of progress, a check inside once done. */
export const ProgressRing = ({ value, color, size = 26, done }: { value: number; color: string; size?: number; done?: boolean }) => {
    const stroke = Math.max(2.5, size / 9);
    const radius = (size - stroke) / 2;
    const circumference = 2 * Math.PI * radius;
    if (done) {
        return (
            <Box sx={{ width: size, height: size, borderRadius: '50%', bgcolor: STATUS_COLORS.done, color: '#fff', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
                <CheckRoundedIcon sx={{ fontSize: size * 0.7 }} />
            </Box>
        );
    }
    return (
        <Box component="svg" viewBox={`0 0 ${size} ${size}`} sx={{ width: size, height: size, flexShrink: 0, transform: 'rotate(-90deg)' }} aria-hidden>
            <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={tint(tokens.primary, 16, tokens.paper)} strokeWidth={stroke} />
            <circle
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={color}
                strokeWidth={stroke}
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={circumference * (1 - Math.min(100, Math.max(0, value)) / 100)}
                style={{ transition: 'stroke-dashoffset 0.35s ease' }}
            />
        </Box>
    );
};

/**
 * The round mark at the start of a livrable's line. Without steps, a box to
 * tick (for those who write); with steps, a ring of their progress (their
 * checklist decides, so it opens the livrable instead).
 */
export const DoneMark = ({
    deliverable,
    canWrite,
    onToggle,
    onOpen,
    size = 26,
}: {
    deliverable: Deliverable;
    canWrite: boolean;
    onToggle: (done: boolean) => void;
    onOpen: () => void;
    size?: number;
}) => {
    const translate = useTranslate();
    const [pending, setPending] = useState<boolean | null>(null);
    const hasSteps = (deliverable.steps ?? []).length > 0;
    const done = pending ?? deliverable.done;
    if (pending !== null && pending === deliverable.done) setPending(null);
    const ring = (
        <ProgressRing value={hasSteps ? progressOf(deliverable) : 0} color={progressColor(deliverable)} size={size} done={done} />
    );
    if (hasSteps) {
        return (
            <Tooltip title={translate('app.deliverables.ring_hint', { smart_count: progressOf(deliverable) === 100 ? 0 : 1 })}>
                <ButtonBase
                    onClick={(event: MouseEvent) => {
                        event.stopPropagation();
                        onOpen();
                    }}
                    aria-label={translate('app.deliverables.open', { name: deliverable.name })}
                    sx={{ borderRadius: '50%', p: 0.5, m: -0.5 }}
                >
                    {ring}
                </ButtonBase>
            </Tooltip>
        );
    }
    if (!canWrite) return <Box sx={{ display: 'inline-flex' }}>{done ? ring : <EmptyCircle size={size} />}</Box>;
    return (
        <ButtonBase
            role="checkbox"
            aria-checked={done}
            aria-label={translate(done ? 'app.deliverables.untick' : 'app.deliverables.tick', { name: deliverable.name })}
            onClick={(event: MouseEvent) => {
                event.stopPropagation();
                setPending(!done);
                onToggle(!done);
            }}
            sx={{
                borderRadius: '50%',
                p: 0.5,
                m: -0.5,
                '&:hover .empty-circle, &.Mui-focusVisible .empty-circle': { borderColor: STATUS_COLORS.done, bgcolor: tint(STATUS_COLORS.done, 10, tokens.paper) },
            }}
        >
            {done ? ring : <EmptyCircle size={size} />}
        </ButtonBase>
    );
};

const EmptyCircle = ({ size }: { size: number }) => (
    <Box
        className="empty-circle"
        sx={{ width: size, height: size, borderRadius: '50%', border: `2px solid ${tokens.divider}`, borderColor: 'text.disabled', flexShrink: 0, transition: 'all 0.15s' }}
    />
);

/**
 * When it is due, on two lines that are always there (rows keep one height):
 * the date, then how it stands against today. Late, both turn red; done, the
 * second says when.
 */
export const useDue = () => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    return (deliverable: Pick<Deliverable, 'done' | 'due_date' | 'done_at'>, today = todayIso()) => {
        const late = isLate(deliverable, today);
        const end = deliverable.due_date;
        let note: string;
        if (deliverable.done) {
            note = deliverable.done_at ? translate('app.deliverables.done_on', { date: formatCalendarDate(deliverable.done_at.slice(0, 10), locale) }) : translate('app.deliverables.status.done');
        } else if (!end) {
            note = translate('app.deliverables.no_due');
        } else if (late) {
            note = translate('app.deliverables.late_days', { smart_count: daysLate(deliverable, today) });
        } else {
            const days = daysBetween(today, end);
            note = days === 0 ? translate('app.deliverables.due_today') : days === 1 ? translate('app.deliverables.due_tomorrow') : translate('app.deliverables.due_in', { smart_count: days });
        }
        return { late, date: end ? formatCalendarDate(end, locale) : null, note };
    };
};

export const DueCell = ({ deliverable, today = todayIso() }: { deliverable: Deliverable; today?: string }) => {
    const { late, date, note } = useDue()(deliverable, today);
    return (
        <Box sx={{ minWidth: 0 }}>
            <Typography component="div" noWrap sx={{ fontSize: 14, fontWeight: late ? 700 : 500, color: late ? LATE_COLOR : date ? 'text.primary' : 'text.disabled' }}>
                {date ?? '—'}
            </Typography>
            <Typography component="div" noWrap sx={{ fontSize: 12.5, fontWeight: late ? 700 : 400, color: late ? LATE_COLOR : 'text.secondary' }}>
                {note}
            </Typography>
        </Box>
    );
};

/** The same, as one short phrase on a phone line ("15 janv. 2027 · En retard de 3 jours"). */
export const DueLine = ({ deliverable, today = todayIso() }: { deliverable: Deliverable; today?: string }) => {
    const { late, date, note } = useDue()(deliverable, today);
    return (
        <Box component="span" sx={{ fontWeight: late ? 700 : 400, color: late ? LATE_COLOR : 'text.secondary' }}>
            {date && !deliverable.done ? `${date} · ${note}` : note}
        </Box>
    );
};

/** A late row: a red edge and a faint red wash, on every theme. */
export const lateRowSx = (late: boolean) =>
    late ? { bgcolor: tint(LATE_COLOR, 6, tokens.paper), '& > td:first-of-type': { boxShadow: `inset 3px 0 0 ${LATE_COLOR}` } } : {};

/** One link as a small chip: its icon and (short) name; it opens the record's page. */
export const LinkChip = ({ target, short = false, onNavigate, plain = false }: { target: LinkTarget; short?: boolean; onNavigate?: () => void; plain?: boolean }) => {
    const translate = useTranslate();
    const Icon = LINK_ICONS[target.kind];
    // A link to the record's page, except where that page is not the reader's (the partners' portal).
    const link = plain
        ? {}
        : {
              component: Link,
              to: target.path,
              clickable: true,
              onClick: (event: MouseEvent) => {
                  event.stopPropagation();
                  onNavigate?.();
              },
          };
    return (
        <Chip
            size="small"
            variant="outlined"
            icon={<Icon size={15} />}
            label={short ? target.short : target.name}
            title={`${translate(`app.deliverables.link_kinds.${target.kind}`)} · ${target.name}`}
            {...link}
            sx={{ maxWidth: 220, height: 22, fontSize: 12.5, bgcolor: tokens.paper, '& .MuiChip-icon': { ml: 0.75 }, '& .MuiChip-label': { px: 0.75 } }}
        />
    );
};

const CHIP_GAP = 4;

/**
 * What a livrable concerns, as chips on one line: as many whole chips as the
 * line holds (never one cut at the edge), at most `max`, then "+2" with the
 * others' names on hover. The line measures itself again when its width
 * changes. `wrap` shows them all, over several lines. `hide` leaves out the
 * record whose page the list is on.
 */
export const LinkChips = ({
    deliverable,
    hide,
    max = 3,
    short = true,
    wrap = false,
    plain = false,
}: {
    deliverable: Deliverable;
    hide?: string;
    max?: number;
    short?: boolean;
    wrap?: boolean;
    /** Chips that only name (the partners' portal): no link to the team's pages. */
    plain?: boolean;
}) => {
    const translate = useTranslate();
    const targets = targetsOf(deliverable).filter((target) => `${target.kind}:${target.id}` !== hide);
    const line = useRef<HTMLDivElement>(null);
    const ruler = useRef<HTMLDivElement>(null);
    const [fit, setFit] = useState(Math.min(max, targets.length));
    const signature = targets.map((target) => `${target.kind}:${target.id}:${short ? target.short : target.name}`).join('|');

    useLayoutEffect(() => {
        if (wrap || !line.current || !ruler.current) return;
        const box = line.current;
        const measure = () => {
            const widths = [...ruler.current!.querySelectorAll<HTMLElement>('[data-chip]')].map((chip) => chip.offsetWidth);
            const moreWidth = ruler.current!.querySelector<HTMLElement>('[data-more]')?.offsetWidth ?? 28;
            const room = box.clientWidth;
            let used = 0;
            let count = 0;
            for (const [index, width] of widths.entries()) {
                if (index >= max) break;
                const rest = index < widths.length - 1 ? CHIP_GAP + moreWidth : 0;
                if (used + width + rest > room) break;
                used += width + CHIP_GAP;
                count += 1;
            }
            // The first chip always shows, shortened when even it does not fit.
            setFit(Math.max(1, count));
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(box);
        return () => observer.disconnect();
    }, [signature, max, wrap]);

    if (targets.length === 0) return null;
    const shown = wrap ? targets : targets.slice(0, fit);
    const more = targets.length - shown.length;
    const moreLabel = (count: number) => (
        <Typography component="span" sx={{ fontSize: 12.5, fontWeight: 600, color: 'text.secondary', whiteSpace: 'nowrap', flexShrink: 0 }}>
            {translate('app.deliverables.more_links', { smart_count: count })}
        </Typography>
    );
    return (
        <Box ref={line} sx={{ position: 'relative', minWidth: 0, flex: wrap ? undefined : '1 1 auto', overflow: 'hidden' }}>
            <Stack direction="row" gap={`${CHIP_GAP}px`} alignItems="center" flexWrap={wrap ? 'wrap' : 'nowrap'} sx={{ minWidth: 0 }}>
                {shown.map((target) => (
                    <Box key={`${target.kind}:${target.id}`} sx={{ display: 'flex', minWidth: 0, flexShrink: shown.length === 1 ? 1 : 0 }}>
                        <LinkChip target={target} short={short} plain={plain} />
                    </Box>
                ))}
                {more > 0 && (
                    <Tooltip title={targets.slice(shown.length).map((target) => target.name).join(' · ')}>
                        {moreLabel(more)}
                    </Tooltip>
                )}
            </Stack>
            {/* The same chips, unseen, to measure how many the line holds. */}
            {!wrap && (
                <Box
                    ref={ruler}
                    aria-hidden
                    sx={{ position: 'absolute', top: 0, left: 0, visibility: 'hidden', pointerEvents: 'none', display: 'flex', gap: `${CHIP_GAP}px`, whiteSpace: 'nowrap' }}
                >
                    {targets.slice(0, max).map((target) => (
                        <Box key={`${target.kind}:${target.id}`} data-chip sx={{ display: 'flex', flexShrink: 0 }}>
                            <LinkChip target={target} short={short} plain={plain} />
                        </Box>
                    ))}
                    <span data-more>{moreLabel(Math.max(2, targets.length))}</span>
                </Box>
            )}
        </Box>
    );
};
