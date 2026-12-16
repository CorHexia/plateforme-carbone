import { useState } from 'react';
import { Avatar, Box, Button, IconButton, Stack, TextField, Tooltip, Typography } from '@mui/material';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import SendIcon from '@mui/icons-material/Send';
import {
    useCanAccess,
    useCreate,
    useDelete,
    useGetIdentity,
    useGetList,
    useLocaleState,
    useNotify,
    usePermissions,
    useTranslate,
    useUpdate,
    type RaRecord,
} from 'react-admin';
import { useConfirm } from '../common/confirm';
import { colorFor, initials } from '../lib/people';
import { formatDateTime, timeAgo } from '../lib/format';
import { tokens } from '../theme';

type Note = RaRecord & {
    farm_practice_id: string;
    body: string;
    created_by: string | null;
    created_at: string;
    updated_at: string;
    author: { full_name: string | null; email: string } | null;
};

const NoteItem = ({ note, canChange, onChanged }: { note: Note; canChange: boolean; onChanged: () => void }) => {
    const translate = useTranslate();
    const confirm = useConfirm();
    const notify = useNotify();
    const [locale] = useLocaleState();
    const [editing, setEditing] = useState(false);
    const [text, setText] = useState(note.body);
    const [update, { isPending: saving }] = useUpdate();
    const [remove] = useDelete();
    const name = note.author?.full_name || note.author?.email || translate('app.notifications.someone');
    const edited = new Date(note.updated_at).getTime() - new Date(note.created_at).getTime() > 1000;
    const failed = (error: unknown) => notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });

    const save = () =>
        update(
            'farm_practice_notes',
            { id: note.id, data: { body: text.trim() }, previousData: note },
            { mutationMode: 'pessimistic', onSuccess: () => { setEditing(false); onChanged(); }, onError: failed },
        );

    return (
        <Stack direction="row" gap={1.25} alignItems="flex-start">
            <Avatar sx={{ width: 32, height: 32, fontSize: 12.5, fontWeight: 800, bgcolor: colorFor(note.created_by) }}>{initials(name)}</Avatar>
            <Box sx={{ flex: 1, minWidth: 0 }}>
                <Stack direction="row" gap={1} alignItems="baseline" flexWrap="wrap">
                    <Typography variant="body2" sx={{ fontWeight: 700 }}>
                        {name}
                    </Typography>
                    <Tooltip title={formatDateTime(note.created_at, locale)}>
                        <Typography variant="caption" color="text.secondary">
                            {timeAgo(note.created_at, locale)}
                            {edited ? ` · ${translate('app.farm_practices.edited')}` : ''}
                        </Typography>
                    </Tooltip>
                    {canChange && !editing && (
                        <Stack direction="row" sx={{ ml: 'auto' }}>
                            <IconButton size="small" onClick={() => setEditing(true)} aria-label={translate('ra.action.edit')}>
                                <EditOutlinedIcon sx={{ fontSize: 17 }} />
                            </IconButton>
                            <IconButton
                                size="small"
                                aria-label={translate('ra.action.delete')}
                                onClick={async () => {
                                    const question = translate('app.farm_practices.confirm_delete_note');
                                    if (!(await confirm(question, { confirm: 'ra.action.delete', danger: true }))) return;
                                    remove('farm_practice_notes', { id: note.id, previousData: note }, { mutationMode: 'pessimistic', onSuccess: onChanged, onError: failed });
                                }}
                            >
                                <DeleteOutlineIcon sx={{ fontSize: 17 }} />
                            </IconButton>
                        </Stack>
                    )}
                </Stack>
                {editing ? (
                    <Stack gap={1} sx={{ mt: 0.5 }}>
                        <TextField value={text} onChange={(event) => setText(event.target.value)} multiline minRows={2} autoFocus slotProps={{ htmlInput: { maxLength: 5000 } }} />
                        <Stack direction="row" gap={1} justifyContent="flex-end">
                            <Button size="small" color="inherit" onClick={() => { setText(note.body); setEditing(false); }}>
                                {translate('ra.action.cancel')}
                            </Button>
                            <Button size="small" variant="contained" disabled={saving || !text.trim()} onClick={save}>
                                {translate('ra.action.save')}
                            </Button>
                        </Stack>
                    </Stack>
                ) : (
                    <Box sx={{ mt: 0.5, px: 1.5, py: 1, borderRadius: 2.5, bgcolor: tokens.surface, border: `1px solid ${tokens.divider}` }}>
                        <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                            {note.body}
                        </Typography>
                    </Box>
                )}
            </Box>
        </Stack>
    );
};

/**
 * The notes of a practice, newest first. Whoever may write the producer's
 * data adds one; its author changes or deletes it, and so do admins and
 * managers (the database decides, this only hides the buttons).
 */
export const NotesThread = ({ farmPracticeId }: { farmPracticeId: string }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const { identity } = useGetIdentity();
    const { permissions } = usePermissions<string[]>();
    const { canAccess: canWrite } = useCanAccess({ resource: 'farm_practice_notes', action: 'create' });
    const [text, setText] = useState('');
    const [create, { isPending }] = useCreate();
    const { data: notes = [], refetch } = useGetList<Note>('farm_practice_notes', {
        filter: { farm_practice_id: farmPracticeId },
        pagination: { page: 1, perPage: 200 },
        sort: { field: 'created_at', order: 'DESC' },
    });
    const writesAll = Array.isArray(permissions) && permissions.includes('producers.write_all');

    const add = () =>
        create(
            'farm_practice_notes',
            { data: { farm_practice_id: farmPracticeId, body: text.trim() } },
            {
                onSuccess: () => {
                    setText('');
                    notify('app.farm_practices.note_saved', { type: 'success' });
                    refetch();
                },
                onError: (error) => notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' }),
            },
        );

    return (
        <Stack gap={1.75}>
            {canWrite && (
                <Stack direction="row" gap={1} alignItems="flex-end">
                    <TextField
                        value={text}
                        onChange={(event) => setText(event.target.value)}
                        placeholder={translate('app.farm_practices.note_placeholder')}
                        multiline
                        minRows={1}
                        maxRows={8}
                        sx={{ m: 0 }}
                        slotProps={{ htmlInput: { maxLength: 5000 } }}
                        onKeyDown={(event) => {
                            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && text.trim()) add();
                        }}
                    />
                    <Button variant="contained" endIcon={<SendIcon />} disabled={isPending || !text.trim()} onClick={add} sx={{ flexShrink: 0, height: 48 }}>
                        {translate('app.farm_practices.add_note')}
                    </Button>
                </Stack>
            )}
            {notes.length === 0 ? (
                <Typography variant="body2" color="text.secondary">
                    {translate('app.farm_practices.no_notes')}
                </Typography>
            ) : (
                notes.map((note) => (
                    <NoteItem
                        key={note.id}
                        note={note}
                        canChange={Boolean(canWrite) && (writesAll || note.created_by === identity?.id)}
                        onChanged={() => refetch()}
                    />
                ))
            )}
        </Stack>
    );
};
