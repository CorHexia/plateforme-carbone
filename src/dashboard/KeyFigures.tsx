import { useEffect, useId, useRef, useState, type ComponentType, type MouseEvent, type ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, Button, ButtonBase, Card, Collapse, IconButton, Typography } from '@mui/material';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import ExpandLessRoundedIcon from '@mui/icons-material/ExpandLessRounded';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import { useLocaleState, useTranslate } from 'react-admin';
import { IconTile } from '../common/SectionCard';
import { useGlide, useIntro } from '../compact/motion';
import type { NavIconProps } from '../icons';
import { formatPercent } from '../lib/format';
import { tokens } from '../theme';
import { Meter } from './parts';

/** One of the overview's headline figures, as both layouts show it. */
export type KeyFigure = {
    key: string;
    Icon: ComponentType<NavIconProps>;
    label: string;
    /** Its name on a small tile: "Émissions" for "Émissions de référence". */
    short: string;
    value: number;
    format: (value: number) => string;
    unit?: string;
    meter?: { value: number; label: string } | null;
    detail?: ReactNode;
    hint?: string;
    to: string;
    /** What the link to `to` says ("Voir le suivi"). */
    link: string;
};

/** At most `lines` lines, then an ellipsis. */
const clamp = (lines: number) => ({ display: '-webkit-box', WebkitLineClamp: lines, WebkitBoxOrient: 'vertical', overflow: 'hidden' }) as const;

/** A number counting up to its value: it keeps its final width, so nothing beside it moves. */
const Counting = ({ text, final }: { text: string; final: string }) =>
    text === final ? (
        <>{final}</>
    ) : (
        <Box component="span" sx={{ display: 'inline-grid', justifyItems: 'end' }}>
            <Box component="span" sx={{ gridArea: '1 / 1', visibility: 'hidden' }}>
                {final}
            </Box>
            <Box component="span" sx={{ gridArea: '1 / 1' }}>
                {text}
            </Box>
        </Box>
    );

/** The number and its unit; the unit goes under the number when the tile is narrow. */
const Figure = ({ figure, progress, size, unitSize }: { figure: KeyFigure; progress: number; size: number; unitSize: number }) => (
    <>
        <Box component="span" sx={{ whiteSpace: 'nowrap' }}>
            <Counting text={figure.format(figure.value * progress)} final={figure.format(figure.value)} />
        </Box>
        {figure.unit && (
            <>
                {' '}
                <Box component="span" sx={{ fontSize: unitSize, fontWeight: size > 24 ? 500 : 600, color: 'text.secondary', whiteSpace: 'nowrap' }}>
                    {figure.unit}
                </Box>
            </>
        )}
    </>
);

/** A closed figure: its name, its number and, for a share, its bar. A tap opens it. */
const SmallFigure = ({ figure, narrow, progress, onOpen }: { figure: KeyFigure; narrow: boolean; progress: number; onOpen: (keyboard: boolean) => void }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const { Icon, meter } = figure;
    const share = meter ? formatPercent(meter.value, locale) : null;
    const spoken = [figure.format(figure.value), figure.unit].filter(Boolean).join(' ') + (share ? ` · ${share}` : '');
    return (
        <ButtonBase
            data-glide-body
            data-glide-toggle
            // A click from the keyboard (Enter, Space) has no pointer count.
            onClick={(event) => onOpen(event.detail === 0)}
            aria-expanded={false}
            aria-label={translate('app.dashboard.figure', { label: figure.label, value: spoken })}
            sx={{
                position: 'relative',
                width: '100%',
                height: '100%',
                borderRadius: '14px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'stretch',
                justifyContent: 'flex-start',
                gap: 0.5,
                p: narrow ? 1.25 : 1.5,
                textAlign: 'left',
            }}
        >
            <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
                {!narrow && <Icon size={20} />}
                <Box component="span" sx={{ flex: 1, minWidth: 0, fontSize: narrow ? 12 : 12.5, fontWeight: 600, lineHeight: 1.25, color: 'text.secondary', ...clamp(narrow ? 2 : 1) }}>
                    {figure.short}
                </Box>
                {!narrow && <ExpandMoreRoundedIcon sx={{ fontSize: 18, color: 'text.secondary', mr: -0.5 }} />}
            </Box>
            <Box component="span" sx={{ fontSize: narrow ? 18 : 22, fontWeight: 800, lineHeight: 1.2, color: 'text.primary', fontVariantNumeric: 'tabular-nums' }}>
                <Figure figure={figure} progress={progress} size={narrow ? 18 : 22} unitSize={11.5} />
            </Box>
            {meter && (
                <Box component="span" sx={{ mt: 'auto', pt: 0.5, display: 'flex', alignItems: 'center', gap: 0.75 }}>
                    <Meter value={meter.value * progress} label={meter.label} sx={{ flex: 1, height: 6, '& .MuiLinearProgress-bar': { transition: 'none' } }} />
                    <Box component="span" sx={{ fontSize: 11.5, fontWeight: 700, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
                        {share}
                    </Box>
                </Box>
            )}
        </ButtonBase>
    );
};

/** An open figure: what the computer shows (name, number, bar, context), how it is worked out, where to see more. */
const OpenFigure = ({ figure, progress, onClose }: { figure: KeyFigure; progress: number; onClose: (keyboard: boolean) => void }) => {
    const translate = useTranslate();
    const [why, setWhy] = useState(false);
    const whyId = useId();
    const { Icon, meter } = figure;
    // A tap on the card itself (not on one of its buttons or links) closes it, as a tap opened it.
    const closeOnCard = (event: MouseEvent) => {
        if (!(event.target as HTMLElement).closest('a, button')) onClose(false);
    };
    return (
        <Box data-glide-body onClick={closeOnCard} sx={{ position: 'relative', display: 'flex', gap: 1.5, alignItems: 'flex-start', p: 2, pr: 1 }}>
            <IconTile size={40}>
                <Icon size={26} />
            </IconTile>
            <Box sx={{ minWidth: 0, flex: 1 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', minHeight: 22 }}>
                    <Typography color="text.secondary" sx={{ fontSize: 13.5, fontWeight: 500, minWidth: 0 }}>
                        {figure.label}
                    </Typography>
                    {figure.hint && (
                        <IconButton
                            size="small"
                            onClick={() => setWhy(!why)}
                            aria-expanded={why}
                            aria-controls={whyId}
                            aria-label={translate('app.dashboard.explain')}
                            sx={{ p: 0.5, my: -0.5 }}
                        >
                            <InfoOutlinedIcon sx={{ fontSize: 17, color: why ? 'primary.main' : 'text.secondary' }} />
                        </IconButton>
                    )}
                </Box>
                <Typography component="p" sx={{ fontSize: 26, fontWeight: 700, lineHeight: 1.2, mt: 0.25, fontVariantNumeric: 'tabular-nums' }}>
                    <Figure figure={figure} progress={progress} size={26} unitSize={13} />
                </Typography>
                {meter && <Meter value={meter.value * progress} label={meter.label} sx={{ mt: 1 }} />}
                {figure.detail && (
                    <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.5 }}>
                        {figure.detail}
                    </Typography>
                )}
                <Collapse in={why}>
                    <Typography
                        id={whyId}
                        variant="caption"
                        component="p"
                        sx={{ mt: 1, px: 1.25, py: 1, borderRadius: '10px', bgcolor: tokens.surface, color: 'text.secondary', lineHeight: 1.45 }}
                    >
                        {figure.hint}
                    </Typography>
                </Collapse>
                <Button size="small" component={RouterLink} to={figure.to} endIcon={<ChevronRightRoundedIcon />} sx={{ mt: 0.75, ml: -1 }}>
                    {figure.link}
                </Button>
            </Box>
            <IconButton
                data-glide-toggle
                onClick={(event) => onClose(event.detail === 0)}
                aria-expanded
                aria-label={translate('app.dashboard.collapse', { name: figure.label })}
                sx={{ mt: -0.5 }}
            >
                <ExpandLessRoundedIcon />
            </IconButton>
        </Box>
    );
};

/**
 * The headline figures on a phone: small tiles, two by two, each its
 * number (and its bar). A tapped one opens across the width with all the
 * computer shows; the others make a row above or below it, so each is
 * still one tap away. The first row's figures open on top, the second row's
 * at the bottom: each opens where it was. Tiles glide to their new places
 * (src/compact/motion.ts) and the numbers count up as the page opens.
 */
export const KeyFigures = ({ figures }: { figures: KeyFigure[] }) => {
    const translate = useTranslate();
    const progress = useIntro();
    const { ref, capture } = useGlide<HTMLDivElement>({ rise: true });
    const [open, setOpen] = useState<string | null>(null);
    const refocus = useRef<string | null>(null);

    const change = (next: string | null, key: string, keyboard: boolean) => {
        // From the keyboard, the pressed button gives way to its twin (open ↔ closed) and the focus follows it.
        refocus.current = keyboard ? key : null;
        capture();
        setOpen(next);
    };

    useEffect(() => {
        const key = refocus.current;
        refocus.current = null;
        // Without scrolling: mid-glide, the twin can still be drawn past the screen's edge.
        if (key) ref.current?.querySelector<HTMLElement>(`[data-glide="${key}"] [data-glide-toggle]`)?.focus({ preventScroll: true });
    }, [open, ref]);

    const index = figures.findIndex((figure) => figure.key === open);
    const others = figures.filter((figure) => figure.key !== open);
    const order = index < 0 ? figures : index < 2 ? [figures[index], ...others] : [...others, figures[index]];
    // Closed tiles share the width: three in a row beside an open one among four, the only other one alone, and so on.
    const closedSpan = Math.max(2, Math.floor(6 / Math.max(others.length, 1)));

    return (
        <Box
            ref={ref}
            role="group"
            aria-label={translate('app.dashboard.key_figures')}
            sx={{ display: 'grid', gridTemplateColumns: 'repeat(6, minmax(0, 1fr))', alignContent: 'start', gap: 1, mb: 2 }}
        >
            {order.map((figure) => {
                const isOpen = figure.key === open;
                return (
                    <Box
                        key={figure.key}
                        data-glide={figure.key}
                        data-glide-state={isOpen ? 'open' : open ? 'narrow' : 'wide'}
                        sx={{ position: 'relative', minWidth: 0, gridColumn: `span ${isOpen ? 6 : open ? closedSpan : 3}` }}
                    >
                        <Card data-glide-card aria-hidden sx={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' }} />
                        {isOpen ? (
                            <OpenFigure figure={figure} progress={progress} onClose={(keyboard) => change(null, figure.key, keyboard)} />
                        ) : (
                            <SmallFigure figure={figure} narrow={open !== null} progress={progress} onOpen={(keyboard) => change(figure.key, figure.key, keyboard)} />
                        )}
                    </Box>
                );
            })}
        </Box>
    );
};
