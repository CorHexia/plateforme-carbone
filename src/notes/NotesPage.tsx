import { useMemo, useState } from 'react';
import { Alert, Box, Button, Card, InputAdornment, Stack, TableBody, TableCell, TableHead, TableRow, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import SearchIcon from '@mui/icons-material/Search';
import { LinearProgress, Title, useGetIdentity, useGetList, useLocaleState, useTranslate } from 'react-admin';
import { Col, Faint, HeadLabel, PhoneList, PhoneRow, TableFrame } from '../common/DataTable';
import { useCompact } from '../compact/useCompact';
import { NotesIcon } from '../icons';
import { formatDate } from '../lib/format';
import { EVERY_ROW } from '../providers/dataProvider';
import { tokens } from '../theme';
import { NoteDialog } from './NoteDialog';
import { LINK_EMOJI, aboutOf, authorName, excerpt, headline, plain, type NoteRow } from './notes';

type Scope = 'all' | 'mine' | 'shared';

/** How a note of one's own is shared, in a few words: only me, the team, or n people. */
const SharingMark = ({ note }: { note: NoteRow }) => {
    const translate = useTranslate();
    const shares = note.shares ?? [];
    const people = shares.filter((share) => share.user_id).length;
    const partners = shares.filter((share) => share.partner_id).length;
    if (note.shared_with_team) {
        return (
            <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
                <GroupsOutlinedIcon sx={{ fontSize: 16 }} />
                {translate('app.notes.team')}
                {partners > 0 ? ` + ${translate('app.notes.partner_count', { smart_count: partners })}` : ''}
            </Box>
        );
    }
    if (people + partners === 0) {
        return (
            <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, color: 'text.secondary' }}>
                <LockOutlinedIcon sx={{ fontSize: 16 }} />
                {translate('app.notes.only_me')}
            </Box>
        );
    }
    return (
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
            <GroupsOutlinedIcon sx={{ fontSize: 16 }} />
            {[
                people > 0 ? translate('app.notes.person_count', { smart_count: people }) : null,
                partners > 0 ? translate('app.notes.partner_count', { smart_count: partners }) : null,
            ]
                .filter(Boolean)
                .join(' + ')}
        </Box>
    );
};

/** What a line says about sharing: a note of one's own, its marks; someone else's, who wrote it. */
const Sharing = ({ note, mine }: { note: NoteRow; mine: boolean }) => {
    const translate = useTranslate();
    return mine ? <SharingMark note={note} /> : <span>{translate('app.notes.by', { name: authorName(note) || translate('app.notes.team') })}</span>;
};

const About = ({ note }: { note: NoteRow }) => {
    const about = aboutOf(note);
    if (!about) return <Faint />;
    return (
        <Box component="span" sx={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {LINK_EMOJI[about.kind]} {about.name ?? <Faint />}
        </Box>
    );
};

const EmptyCard = ({ onAdd }: { onAdd: () => void }) => {
    const translate = useTranslate();
    return (
        <Card sx={{ textAlign: 'center', py: 6, px: 2 }}>
            <Box sx={{ display: 'flex', justifyContent: 'center' }}>
                <NotesIcon size={44} />
            </Box>
            <Typography variant="h6" component="h2" sx={{ mt: 1 }}>
                {translate('app.notes.empty_title')}
            </Typography>
            <Typography color="text.secondary" sx={{ mt: 1, mb: 3, maxWidth: 520, mx: 'auto' }}>
                {translate('app.notes.empty_body')}
            </Typography>
            <Button variant="contained" onClick={onAdd}>
                {translate('app.notes.add')}
            </Button>
        </Card>
    );
};

/**
 * Notes: what a person wants to remember, private to them until they share it
 * (the team, chosen colleagues, the partners of a project). The page lists the
 * notes its reader may read, theirs and the ones shared with them. Who may read
 * what is the database's rule (migration 20261214140100), not this page's.
 */
export const NotesPage = () => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const compact = useCompact();
    const { identity } = useGetIdentity();
    const [scope, setScope] = useState<Scope>('all');
    const [search, setSearch] = useState('');
    const [open, setOpen] = useState<NoteRow | 'new' | null>(null);

    const { data = [], isPending, error } = useGetList<NoteRow>('notes', { ...EVERY_ROW, sort: { field: 'updated_at', order: 'DESC' } });
    const mineCount = data.filter((note) => note.created_by === identity?.id).length;
    const shown = useMemo(() => {
        const words = plain(search).split(/\s+/).filter(Boolean);
        return data.filter((note) => {
            const mine = note.created_by === identity?.id;
            if (scope === 'mine' && !mine) return false;
            if (scope === 'shared' && mine) return false;
            if (words.length === 0) return true;
            const haystack = plain([note.title, note.body, aboutOf(note)?.name, authorName(note)].filter(Boolean).join(' '));
            return words.every((word) => haystack.includes(word));
        });
    }, [data, scope, search, identity?.id]);

    if (isPending || !identity) return <LinearProgress />;
    if (error) return <Alert severity="error">{translate('app.notes.load_error')}</Alert>;

    const date = (note: NoteRow) => formatDate(new Date(note.updated_at), locale, { day: 'numeric', month: 'short', year: 'numeric' });

    return (
        <Box sx={{ pt: 1 }}>
            <Title title="app.notes.title" />
            <Stack direction="row" alignItems="flex-start" gap={2} sx={{ mb: 2 }}>
                <Stack gap={0.5} sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="h5" component="h1">
                        {translate('app.notes.title')}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                        {translate('app.notes.subtitle')}
                    </Typography>
                </Stack>
                <Button variant="contained" onClick={() => setOpen('new')} sx={{ flexShrink: 0 }}>
                    {translate('app.notes.add')}
                </Button>
            </Stack>

            {data.length === 0 ? (
                <EmptyCard onAdd={() => setOpen('new')} />
            ) : (
                <>
                    <Stack direction={{ xs: 'column', sm: 'row' }} gap={1.5} alignItems={{ sm: 'center' }} sx={{ mb: 2 }}>
                        <ToggleButtonGroup
                            exclusive
                            size="small"
                            value={scope}
                            onChange={(_event, next: Scope | null) => next && setScope(next)}
                            aria-label={translate('app.notes.scope')}
                            sx={{ '& .MuiToggleButton-root': { textTransform: 'none', fontWeight: 600, px: 1.75 } }}
                        >
                            <ToggleButton value="all">{translate('app.notes.scope_all')}</ToggleButton>
                            <ToggleButton value="mine">{translate('app.notes.scope_mine')}</ToggleButton>
                            <ToggleButton value="shared" disabled={data.length === mineCount}>
                                {translate('app.notes.scope_shared')}
                            </ToggleButton>
                        </ToggleButtonGroup>
                        <TextField
                            size="small"
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                            placeholder={translate('app.notes.search')}
                            slotProps={{
                                input: {
                                    startAdornment: (
                                        <InputAdornment position="start">
                                            <SearchIcon fontSize="small" />
                                        </InputAdornment>
                                    ),
                                },
                                htmlInput: { 'aria-label': translate('app.notes.search') },
                            }}
                            sx={{ flex: 1, maxWidth: { sm: 360 } }}
                        />
                    </Stack>

                    {shown.length === 0 ? (
                        <Typography color="text.secondary" sx={{ py: 4, textAlign: 'center' }}>
                            {translate('app.notes.no_match')}
                        </Typography>
                    ) : compact ? (
                        <PhoneList>
                            {shown.map((note) => {
                                const mine = note.created_by === identity.id;
                                return (
                                    <PhoneRow
                                        key={note.id}
                                        onClick={() => setOpen(note)}
                                        main={
                                            <>
                                                <Typography sx={{ fontWeight: 700, fontSize: 15, lineHeight: 1.35, overflowWrap: 'anywhere' }}>{headline(note)}</Typography>
                                                {excerpt(note) && (
                                                    <Typography sx={{ fontSize: 13.5, color: 'text.secondary', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                        {excerpt(note)}
                                                    </Typography>
                                                )}
                                            </>
                                        }
                                        details={
                                            <>
                                                {aboutOf(note)?.name && <About note={note} />}
                                                <Sharing note={note} mine={mine} />
                                                <span>{date(note)}</span>
                                            </>
                                        }
                                    />
                                );
                            })}
                        </PhoneList>
                    ) : (
                        <TableFrame minWidth={760}>
                            <colgroup>
                                <Col />
                                <Col width={220} />
                                <Col width={190} />
                                <Col width={120} />
                            </colgroup>
                            <TableHead>
                                <TableRow>
                                    <TableCell>
                                        <HeadLabel label={translate('app.notes.col_note')} />
                                    </TableCell>
                                    <TableCell>
                                        <HeadLabel label={translate('app.notes.about')} />
                                    </TableCell>
                                    <TableCell>
                                        <HeadLabel label={translate('app.notes.col_sharing')} />
                                    </TableCell>
                                    <TableCell>
                                        <HeadLabel label={translate('app.notes.col_updated')} />
                                    </TableCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {shown.map((note) => {
                                    const mine = note.created_by === identity.id;
                                    return (
                                        <TableRow
                                            key={note.id}
                                            hover
                                            tabIndex={0}
                                            onClick={() => setOpen(note)}
                                            onKeyDown={(event) => (event.key === 'Enter' || event.key === ' ') && (event.preventDefault(), setOpen(note))}
                                            sx={{ cursor: 'pointer', '&:focus-visible': { outline: `2px solid ${tokens.primary}`, outlineOffset: -2 } }}
                                        >
                                            <TableCell>
                                                <Typography sx={{ fontWeight: 700, fontSize: 14.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{headline(note)}</Typography>
                                                {excerpt(note) && (
                                                    <Typography sx={{ fontSize: 13, color: 'text.secondary', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                        {excerpt(note)}
                                                    </Typography>
                                                )}
                                            </TableCell>
                                            <TableCell>
                                                <About note={note} />
                                            </TableCell>
                                            <TableCell>
                                                <Tooltip title={mine ? '' : authorName(note)}>
                                                    <Box component="span">
                                                        <Sharing note={note} mine={mine} />
                                                    </Box>
                                                </Tooltip>
                                            </TableCell>
                                            <TableCell sx={{ whiteSpace: 'nowrap' }}>{date(note)}</TableCell>
                                        </TableRow>
                                    );
                                })}
                            </TableBody>
                        </TableFrame>
                    )}
                </>
            )}

            {open && <NoteDialog note={open === 'new' ? null : open} onClose={() => setOpen(null)} />}
        </Box>
    );
};

export default NotesPage;
