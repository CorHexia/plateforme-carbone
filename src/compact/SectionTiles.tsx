import { Children, isValidElement, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Box, ButtonBase, Tabs, type TabsProps } from '@mui/material';
import { getShowLayoutTabFullPath, TabbedShowLayoutTabs, useParams, useSplatPathBase, useTranslate, type TabProps } from 'react-admin';
import { Link } from 'react-router-dom';
import { tint, tokens } from '../theme';
import { useCompact } from './useCompact';

export type SectionTile = {
    value: string | number;
    label: ReactNode;
    icon?: ReactNode;
    /** A number in the corner (documents, practices…). */
    count?: number;
    /** A link instead of a button (the sections of a record's page). */
    to?: string;
};

// The narrowest a tile may get (gap included): five side by side on a phone.
const MIN_TILE = 68;
// The size the names are written at, and what a tile adds around its name: side padding and border, the gap to the next tile, a hair of slack.
const NAME_SIZE = 12;
const AROUND_NAME = 18;

/**
 * The width the longest word of the tiles' names takes, at the weight of the
 * selected tile (the heaviest). A tile narrower than that broke the word in
 * two ("Partenair-es", "Documen-ts" on a project's five tiles).
 */
const widestWord = (element: HTMLElement, names: string[]) => {
    const context = document.createElement('canvas').getContext('2d');
    if (!context) return 0;
    context.font = `750 ${NAME_SIZE}px ${getComputedStyle(element).fontFamily}`;
    return Math.max(0, ...names.flatMap((name) => name.split(/\s+/)).map((word) => context.measureText(word).width));
};

/** As many columns as fit without breaking a name, then the rows balanced (7 → 4 + 3, never 5 + 2). */
const useBalancedColumns = (tiles: SectionTile[]) => {
    const ref = useRef<HTMLDivElement>(null);
    const [size, setSize] = useState({ width: 0, tile: MIN_TILE });
    const names = tiles.map((tile) => (typeof tile.label === 'string' ? tile.label : '')).join('\n');
    useLayoutEffect(() => {
        const element = ref.current;
        if (!element) return;
        const measure = () => {
            const width = element.clientWidth;
            const tile = Math.max(MIN_TILE, Math.ceil(widestWord(element, names.split('\n'))) + AROUND_NAME);
            setSize((current) => (current.width === width && current.tile === tile ? current : { width, tile }));
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => observer.disconnect();
    }, [names]);
    const count = tiles.length;
    if (!size.width) return { ref, columns: Math.min(count, 4) };
    const rows = Math.ceil(count / Math.max(1, Math.floor(size.width / size.tile)));
    return { ref, columns: Math.ceil(count / rows) };
};

/**
 * A page's sections on a phone: every one in sight as a tile (icon over its
 * name), never a strip that scrolls sideways. Tapping one opens it.
 */
export const SectionTiles = ({ tiles, value, onChange, sx }: { tiles: SectionTile[]; value: string | number | false; onChange?: (value: string | number) => void; sx?: object }) => {
    const translate = useTranslate();
    const { ref, columns } = useBalancedColumns(tiles);
    return (
        <Box
            ref={ref}
            component="nav"
            aria-label={translate('app.compact.sections')}
            sx={{ display: 'grid', gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap: 0.75, mb: 1.5, ...sx }}
        >
            {tiles.map((tile) => {
                const selected = tile.value === value;
                const linkProps = tile.to ? { component: Link, to: tile.to, replace: true } : {};
                return (
                    <ButtonBase
                        key={String(tile.value)}
                        {...linkProps}
                        onClick={() => onChange?.(tile.value)}
                        aria-current={selected ? 'page' : undefined}
                        sx={{
                            position: 'relative',
                            flexDirection: 'column',
                            gap: 0.375,
                            minHeight: 58,
                            px: 0.5,
                            py: 0.875,
                            borderRadius: '14px',
                            border: `1px solid ${selected ? tokens.primary : tokens.divider}`,
                            bgcolor: selected ? tint(tokens.primary, 12, tokens.paper) : tokens.paper,
                            color: selected ? 'primary.main' : 'text.secondary',
                            boxShadow: selected ? 'none' : tokens.cardShadow,
                            '&:active': { bgcolor: tint(tokens.primary, 16, tokens.paper) },
                            '& svg': { width: 22, height: 22 },
                        }}
                    >
                        {tile.icon}
                        <Box
                            component="span"
                            sx={{
                                maxWidth: '100%',
                                fontSize: NAME_SIZE,
                                fontWeight: selected ? 750 : 600,
                                lineHeight: 1.2,
                                textAlign: 'center',
                                color: selected ? 'text.primary' : 'text.secondary',
                                // Two lines at most ("Partage des documents"), then an ellipsis.
                                display: '-webkit-box',
                                WebkitLineClamp: 2,
                                WebkitBoxOrient: 'vertical',
                                overflow: 'hidden',
                                overflowWrap: 'anywhere',
                            }}
                        >
                            {tile.label}
                        </Box>
                        {!!tile.count && (
                            <Box
                                component="span"
                                sx={{
                                    position: 'absolute',
                                    top: 4,
                                    right: 6,
                                    minWidth: 18,
                                    height: 18,
                                    px: 0.5,
                                    borderRadius: 9,
                                    fontSize: 11,
                                    fontWeight: 700,
                                    lineHeight: '18px',
                                    textAlign: 'center',
                                    bgcolor: tint(tokens.primary, 16, tokens.paper),
                                    color: 'text.primary',
                                }}
                            >
                                {tile.count}
                            </Box>
                        )}
                    </ButtonBase>
                );
            })}
        </Box>
    );
};

/** A tab's label as text: react-admin tabs take an i18n key, MUI tabs any node. */
const tabLabel = (label: ReactNode, translate: (key: string, options?: object) => string) => (typeof label === 'string' ? translate(label, { _: label }) : label);

/**
 * The tabs of a record's page (react-admin's TabbedShowLayout `tabs`): the
 * usual strip on a computer, the tiles on a phone, with the same addresses.
 */
export const ShowTabs = (props: TabsProps & { syncWithLocation?: boolean; children?: ReactNode }) => {
    const compact = useCompact();
    const translate = useTranslate();
    const params = useParams();
    const base = useSplatPathBase();
    if (!compact) return <TabbedShowLayoutTabs variant="scrollable" scrollButtons="auto" allowScrollButtonsMobile {...(props as object)} />;
    const current = params['*'] ?? '';
    const tiles = Children.toArray(props.children)
        .filter((tab): tab is ReactElement<TabProps> => isValidElement(tab))
        .map((tab, index) => {
            const path = getShowLayoutTabFullPath(tab, index);
            return { value: path, label: tabLabel(tab.props.label, translate), icon: tab.props.icon, count: tab.props.count as number | undefined, to: path ? `${base}/${path}` : base };
        });
    return <SectionTiles tiles={tiles} value={current} sx={{ mt: 0.5 }} />;
};

/**
 * MUI tabs on a computer, the tiles on a phone: for the pages that switch
 * sections in place (Paramètres, Suivi du programme, a partner's project).
 */
export const ResponsiveTabs = ({ value, onChange, tiles, ...tabsProps }: Omit<TabsProps, 'onChange'> & { onChange: (value: string | number) => void; tiles: SectionTile[] }) => {
    const compact = useCompact();
    if (compact) return <SectionTiles tiles={tiles} value={value} onChange={onChange} />;
    return <Tabs value={value} onChange={(_event, next) => onChange(next)} {...tabsProps} />;
};
