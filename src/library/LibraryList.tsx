import { useState, type ReactNode } from 'react';
import { Box, Button, Card, Chip, ListItemText, Menu, MenuItem, Stack, Tooltip, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import KeyboardArrowDownRoundedIcon from '@mui/icons-material/KeyboardArrowDownRounded';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { Datagrid, FunctionField, Pagination, useCanAccess, useGetIdentity, useListContext, useLocaleState, useTranslate } from 'react-admin';
import { useSearchParams } from 'react-router-dom';
import { Faint, PhoneList, PhoneRow } from '../common/DataTable';
import { ChipDivider, FilterBar, MultiPicker, NoMatch, ToggleChip, ToggleChips, filtersActive } from '../common/FilterBar';
import { ListPage } from '../common/ListPage';
import { useCompact } from '../compact/useCompact';
import { FileButtons } from '../documents/fields';
import { LibraryIcon } from '../icons';
import { formatDate } from '../lib/format';
import { tokens } from '../theme';
import { LibraryCreateDialog } from './LibraryCreateDialog';
import { LibraryDialog } from './LibraryDialog';
import {
    ExternalLink,
    KIND_ICONS,
    KindTile,
    LIBRARY_KINDS,
    LIBRARY_VISIBILITIES,
    asWebAddress,
    authorName,
    fileOf,
    hostOf,
    kindColor,
    useLibraryTags,
    type LibraryEntry,
    type LibraryKind,
} from './library';

// The library: the team's links, references and documents, and each person's own. One line each: what it is,
// its title and a few words on where it comes from, its tags; the rest in the entry's dialog. Filters: words
// (title, description, authors, source, notes, address, tags), type, who it is shared with, its tags.

/** The `entry` search parameter: which entry is open over the page. */
const useOpenEntry = () => {
    const [params, setParams] = useSearchParams();
    const change = (id: string | null) =>
        setParams(
            (current) => {
                const next = new URLSearchParams(current);
                if (id) next.set('entry', id);
                else next.delete('entry');
                return next;
            },
            { replace: false },
        );
    return { openedId: params.get('entry'), open: (id: LibraryEntry['id']) => change(String(id)), close: () => change(null) };
};

/** Where an entry comes from, in a few words: the site of a link, a reference's authors and year, a file's name. */
const detailOf = (entry: LibraryEntry): string => {
    if (entry.kind === 'reference') {
        return [entry.authors, entry.publication_year, entry.source].filter(Boolean).join(' · ') || hostOf(entry.url) || '';
    }
    if (entry.kind === 'document') {
        return fileOf(entry)?.file_name ?? hostOf(entry.url) ?? '';
    }
    return hostOf(entry.url) ?? entry.url ?? '';
};

/** The first few tags on one line, then how many more (on separate lines, they would make the row tall). */
const TagChips = ({ tags, max = 3 }: { tags: string[]; max?: number }) => {
    if (tags.length === 0) return <Faint />;
    return (
        <Stack direction="row" gap={0.5} sx={{ minWidth: 0 }}>
            {tags.slice(0, max).map((tag) => (
                <Chip key={tag} size="small" label={tag} title={tag} sx={{ maxWidth: 120, bgcolor: tokens.surface }} />
            ))}
            {tags.length > max && <Chip size="small" variant="outlined" label={`+${tags.length - max}`} />}
        </Stack>
    );
};

const PersonalMark = ({ entry }: { entry: LibraryEntry }) => {
    const translate = useTranslate();
    if (entry.visibility !== 'private') return null;
    return (
        <Tooltip title={translate('app.library.personal_hint')}>
            <LockOutlinedIcon aria-label={translate('app.library.visibility_private')} sx={{ fontSize: 15, color: 'text.secondary', flexShrink: 0 }} />
        </Tooltip>
    );
};

/** The title and where it comes from, each on one line: cut with "…" when the room is short, whole on hover. */
const TitleCell = ({ entry }: { entry: LibraryEntry }) => {
    const detail = detailOf(entry);
    return (
        <Stack direction="row" gap={1.25} alignItems="center" sx={{ minWidth: 0 }}>
            <KindTile kind={entry.kind} />
            <Box sx={{ minWidth: 0 }}>
                <Stack direction="row" gap={0.75} alignItems="center" sx={{ minWidth: 0 }}>
                    <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap title={entry.title}>
                        {entry.title}
                    </Typography>
                    <PersonalMark entry={entry} />
                </Stack>
                <Typography variant="caption" color="text.secondary" component="p" noWrap title={detail || undefined}>
                    {detail}
                </Typography>
            </Box>
        </Stack>
    );
};

/** The quick way out of the library: the address in a new tab, the file opened or downloaded. */
const OpenCell = ({ entry }: { entry: LibraryEntry }) => {
    const translate = useTranslate();
    const file = fileOf(entry);
    if (file) return <FileButtons document={file} />;
    const address = asWebAddress(entry.url);
    if (!address) return null;
    return (
        <Tooltip title={translate('app.library.open_link')}>
            <Box component="span" sx={{ display: 'inline-flex' }}>
                <ExternalLink
                    url={address}
                    onClick={(event) => event.stopPropagation()}
                    sx={{ display: 'inline-flex', p: 0.75, borderRadius: '50%', color: 'action.active', '&:hover': { bgcolor: 'action.hover' } }}
                >
                    <OpenInNewIcon fontSize="small" aria-label={translate('app.library.open_link')} />
                </ExternalLink>
            </Box>
        </Tooltip>
    );
};

const EmptyLibrary = ({ onAdd }: { onAdd: (kind: LibraryKind) => void }) => {
    const translate = useTranslate();
    const { canAccess } = useCanAccess({ resource: 'library_entries', action: 'create' });
    return (
        <Box sx={{ p: { xs: 3, md: 5 }, textAlign: 'center' }}>
            <Box sx={{ display: 'inline-grid', placeItems: 'center', width: 64, height: 64, borderRadius: 4, bgcolor: tokens.surface, mb: 1.5 }}>
                <LibraryIcon size={36} />
            </Box>
            <Typography variant="h6">{translate('app.library.empty_title')}</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 2, maxWidth: 560, mx: 'auto' }}>
                {translate(canAccess ? 'app.library.empty_body' : 'app.library.empty_body_reader')}
            </Typography>
            {canAccess && (
                <Stack direction="row" gap={1} justifyContent="center" flexWrap="wrap">
                    {LIBRARY_KINDS.map((kind) => {
                        const Icon = KIND_ICONS[kind];
                        return (
                            <Button key={kind} variant="outlined" startIcon={<Icon sx={{ color: kindColor(kind) }} />} onClick={() => onAdd(kind)}>
                                {translate(`app.library.add_${kind}`)}
                            </Button>
                        );
                    })}
                </Stack>
            )}
        </Box>
    );
};

const NoEntries = ({ onAdd }: { onAdd: (kind: LibraryKind) => void }) => {
    const { filterValues } = useListContext();
    return filtersActive(filterValues) ? (
        <NoMatch title="app.library.no_match_title" body="app.library.no_match_body" />
    ) : (
        <EmptyLibrary onAdd={onAdd} />
    );
};

const LibraryFilterBar = ({ action }: { action?: ReactNode }) => {
    const translate = useTranslate();
    const { total, filterValues, setFilters } = useListContext();
    const { identity } = useGetIdentity();
    const tags = useLibraryTags();
    const mine = Boolean(identity?.id) && filterValues.created_by === identity?.id;
    return (
        <FilterBar
            placeholder={translate('app.library.search')}
            count={translate('app.library.count', { smart_count: total ?? 0 })}
            action={action}
            fields={
                tags.length > 0 ? (
                    <MultiPicker
                        label={translate('app.library.tags')}
                        options={tags}
                        column="tags@ov"
                        name={(tag) => tag.name}
                        picture={() => null}
                        detail={(tag) => translate('app.library.tag_uses', { smart_count: tag.count })}
                        count={(count) => translate('app.library.tag_count', { smart_count: count })}
                    />
                ) : null
            }
            toggles={
                <>
                    <ToggleChips
                        column="kind"
                        values={LIBRARY_KINDS}
                        label={(kind) => translate(`app.library.kind_${kind}`)}
                        color={(kind) => kindColor(kind)}
                    />
                    <ChipDivider />
                    <ToggleChips
                        column="visibility"
                        values={LIBRARY_VISIBILITIES}
                        label={(visibility) => translate(`app.library.visibility_${visibility}`)}
                        dot={false}
                    />
                    {identity?.id && (
                        <ToggleChip
                            label={translate('app.library.mine')}
                            dot={false}
                            on={mine}
                            onClick={() => setFilters({ ...filterValues, created_by: mine ? undefined : identity.id }, undefined)}
                        />
                    )}
                </>
            }
        />
    );
};

/**
 * The table fits the room it is given, never the page's width: the title takes what the other columns leave
 * (cut short, whole on hover); in a narrow room the type goes, which the entry's coloured icon still shows.
 */
const TABLE_SX = {
    '& .RaDatagrid-rowCell': { py: 1 },
    '& td.column-title': { width: '100%', maxWidth: 0, minWidth: 220 },
    '& th, & td.column-kind, & td.column-created_at': { whiteSpace: 'nowrap' },
    '@container (max-width: 820px)': { '& .column-kind': { display: 'none' } },
};

const LibraryTable = ({ onOpen, onAdd }: { onOpen: (id: LibraryEntry['id']) => void; onAdd: (kind: LibraryKind) => void }) => {
    const [locale] = useLocaleState();
    return (
        // Its own width as a container (the rows never widen it); what still does not fit scrolls inside the card.
        <Box sx={{ containerType: 'inline-size', overflowX: 'auto' }}>
            <Datagrid
                rowClick={(id) => {
                    onOpen(id);
                    return false;
                }}
                bulkActionButtons={false}
                empty={<NoEntries onAdd={onAdd} />}
                sx={TABLE_SX}
            >
                <FunctionField<LibraryEntry> source="title" label="app.library.col_title" render={(entry) => <TitleCell entry={entry} />} />
                <FunctionField<LibraryEntry>
                    source="kind"
                    label="app.library.col_kind"
                    render={(entry) => (
                        <Typography variant="body2" sx={{ color: kindColor(entry.kind), fontWeight: 600 }} noWrap>
                            <KindName kind={entry.kind} />
                        </Typography>
                    )}
                />
                <FunctionField<LibraryEntry> source="tags" label="app.library.tags" sortable={false} render={(entry) => <TagChips tags={entry.tags ?? []} />} />
                <FunctionField<LibraryEntry>
                    source="created_at"
                    label="app.library.col_added"
                    render={(entry) => (
                        <Box sx={{ minWidth: 0 }}>
                            <Typography variant="body2" noWrap>
                                {authorName(entry) ?? <Faint />}
                            </Typography>
                            <Typography variant="caption" color="text.secondary" component="p" noWrap>
                                {formatDate(new Date(entry.created_at), locale, { day: 'numeric', month: 'short', year: 'numeric' })}
                            </Typography>
                        </Box>
                    )}
                />
                <FunctionField<LibraryEntry> label={false} sortable={false} textAlign="right" render={(entry) => <OpenCell entry={entry} />} />
            </Datagrid>
        </Box>
    );
};

const KindName = ({ kind }: { kind: LibraryEntry['kind'] }) => {
    const translate = useTranslate();
    return <>{translate(`app.library.kind_${kind}`)}</>;
};

/** On a phone: one line each, nothing that scrolls sideways; a tap opens the entry. */
const LibraryPhoneList = ({ onOpen, onAdd }: { onOpen: (id: LibraryEntry['id']) => void; onAdd: (kind: LibraryKind) => void }) => {
    const { data = [], isPending } = useListContext<LibraryEntry>();
    const translate = useTranslate();
    if (isPending) return null;
    if (data.length === 0) {
        return (
            <Card>
                <NoEntries onAdd={onAdd} />
            </Card>
        );
    }
    return (
        <PhoneList>
            {data.map((entry) => (
                <PhoneRow
                    key={entry.id}
                    onClick={() => onOpen(entry.id)}
                    main={<TitleCell entry={entry} />}
                    details={
                        <>
                            <Box component="span" sx={{ color: kindColor(entry.kind), fontWeight: 600 }}>
                                {translate(`app.library.kind_${entry.kind}`)}
                            </Box>
                            {(entry.tags ?? []).length > 0 && <Box component="span">{entry.tags.slice(0, 3).join(', ')}</Box>}
                        </>
                    }
                    end={<ChevronRightRoundedIcon sx={{ color: 'text.secondary' }} />}
                />
            ))}
        </PhoneList>
    );
};

/** "Ajouter", then what: a link, a reference or a document, each with a few words on what it is. */
const AddButton = ({ onAdd }: { onAdd: (kind: LibraryKind) => void }) => {
    const translate = useTranslate();
    const phone = useCompact();
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const close = () => setAnchor(null);
    return (
        <>
            <Button
                variant="contained"
                // A phone gives the button little room beside "Filtres": the arrow alone says there is a choice.
                startIcon={phone ? undefined : <AddRoundedIcon />}
                endIcon={<KeyboardArrowDownRoundedIcon />}
                aria-haspopup="menu"
                aria-expanded={anchor ? 'true' : undefined}
                onClick={(event) => setAnchor(event.currentTarget)}
            >
                {translate('app.library.add')}
            </Button>
            <Menu
                anchorEl={anchor}
                open={Boolean(anchor)}
                onClose={close}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                transformOrigin={{ vertical: 'top', horizontal: 'right' }}
                slotProps={{ paper: { sx: { mt: 0.5, width: 340, maxWidth: 'calc(100vw - 32px)' } } }}
            >
                {LIBRARY_KINDS.map((kind) => (
                    <MenuItem
                        key={kind}
                        onClick={() => {
                            close();
                            onAdd(kind);
                        }}
                        sx={{ gap: 1.5, py: 1, whiteSpace: 'normal' }}
                    >
                        <KindTile kind={kind} size={34} />
                        <ListItemText
                            primary={translate(`app.library.kind_${kind}`)}
                            secondary={translate(`app.library.menu_${kind}`)}
                            primaryTypographyProps={{ fontWeight: 600 }}
                            sx={{ my: 0 }}
                        />
                    </MenuItem>
                ))}
            </Menu>
        </>
    );
};

export const LibraryList = () => {
    const phone = useCompact();
    const { openedId, open, close } = useOpenEntry();
    // The kind being added, from the "Ajouter" menu or the empty page's buttons.
    const [adding, setAdding] = useState<LibraryKind | null>(null);
    const { canAccess: canAdd } = useCanAccess({ resource: 'library_entries', action: 'create' });
    return (
        <>
            <ListPage
                resource="library_entries"
                title="app.library.list_title"
                // A page of its own, outside a resource's routes: its filters live in the store, not the address (which holds the open entry).
                storeKey="library"
                disableSyncWithLocation
                sort={{ field: 'created_at', order: 'DESC' }}
                perPage={50}
                pagination={<Pagination rowsPerPageOptions={[25, 50, 100]} />}
                exporter={false}
                empty={false}
                actions={false}
                component="div"
            >
                <LibraryFilterBar action={canAdd ? <AddButton onAdd={setAdding} /> : undefined} />
                {phone ? (
                    <LibraryPhoneList onOpen={open} onAdd={setAdding} />
                ) : (
                    <Card>
                        <LibraryTable onOpen={open} onAdd={setAdding} />
                    </Card>
                )}
            </ListPage>
            {adding && <LibraryCreateDialog initialKind={adding} onClose={() => setAdding(null)} />}
            {openedId && <LibraryDialog id={openedId} onClose={close} />}
        </>
    );
};
