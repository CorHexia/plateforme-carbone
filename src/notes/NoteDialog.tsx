import { useMemo, useState } from 'react';
import {
    Autocomplete,
    Box,
    Button,
    Chip,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    Stack,
    Switch,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Typography,
} from '@mui/material';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { TextInput, maxLength, required, useDataProvider, useGetIdentity, useGetList, useGetOne, useLocaleState, useNotify, useRefresh, useTranslate } from 'react-admin';
import { useController, useFormContext, useFormState, useWatch } from 'react-hook-form';
import { useConfirm } from '../common/confirm';
import { Form, FormErrorSummary } from '../common/Form';
import { Info, InfoGrid } from '../common/SectionCard';
import { formatDate } from '../lib/format';
import { tokens } from '../theme';
import { LINK_EMOJI, LINK_KINDS, LINK_RESOURCE, MAX_BODY, MAX_TITLE, aboutOf, authorName, type LinkKind, type NoteRow } from './notes';

type Option = { id: string; label: string; caption?: string };

type Values = {
    title: string;
    body: string;
    link_kind: LinkKind;
    link_id: string | null;
    shared_with_team: boolean;
    user_ids: string[];
    partner_ids: string[];
};

const initialValues = (note: NoteRow | null | undefined, about?: { kind: LinkKind; id: string }): Values => {
    const link = note ? aboutOf(note) : null;
    return {
        title: note?.title ?? '',
        body: note?.body ?? '',
        link_kind: link?.kind ?? about?.kind ?? 'none',
        link_id: link?.id ?? about?.id ?? null,
        shared_with_team: note?.shared_with_team ?? false,
        user_ids: (note?.shares ?? []).flatMap((share) => (share.user_id ? [share.user_id] : [])),
        partner_ids: (note?.shares ?? []).flatMap((share) => (share.partner_id ? [share.partner_id] : [])),
    };
};

/** What the note is about: nothing, or one producer, farm or project, searched by name. */
const AboutInput = () => {
    const translate = useTranslate();
    const { setValue } = useFormContext();
    const { field: kindField } = useController({ name: 'link_kind' });
    const { field: idField } = useController({ name: 'link_id' });
    const [search, setSearch] = useState('');
    const kind = kindField.value as LinkKind;
    const spec = kind === 'none' ? null : LINK_RESOURCE[kind];
    const resource = spec?.resource ?? 'producers';
    const { data: found = [], isFetching } = useGetList(
        resource,
        { pagination: { page: 1, perPage: 30 }, sort: { field: spec?.label ?? 'display_name', order: 'ASC' }, filter: search ? { q: search } : {} },
        { enabled: Boolean(spec) },
    );
    const { data: chosen } = useGetOne(resource, { id: idField.value ?? '' }, { enabled: Boolean(spec && idField.value) });
    const label = (row: Record<string, unknown>) => String(row[spec?.label ?? 'name'] ?? '');
    const options: Option[] = found.map((row) => ({ id: String(row.id), label: label(row) }));
    const value: Option | null = idField.value ? (options.find((option) => option.id === idField.value) ?? (chosen ? { id: String(chosen.id), label: label(chosen) } : { id: idField.value, label: '…' })) : null;

    return (
        <Stack gap={1.25}>
            <Typography variant="body2" sx={{ fontWeight: 600, color: 'text.secondary' }}>
                {translate('app.notes.about')}
            </Typography>
            <ToggleButtonGroup
                exclusive
                size="small"
                value={kind}
                aria-label={translate('app.notes.about')}
                onChange={(_event, next: LinkKind | null) => {
                    if (!next) return;
                    kindField.onChange(next);
                    idField.onChange(null);
                    setSearch('');
                    // Partners are chosen among a project's: another subject, another list.
                    setValue('partner_ids', [], { shouldDirty: true });
                }}
                sx={{ flexWrap: 'wrap', '& .MuiToggleButton-root': { textTransform: 'none', fontWeight: 600, px: 1.5 } }}
            >
                {LINK_KINDS.map((item) => (
                    <ToggleButton key={item} value={item}>
                        {item === 'none' ? translate('app.notes.about_none') : `${LINK_EMOJI[item]} ${translate(`app.notes.about_${item}`)}`}
                    </ToggleButton>
                ))}
            </ToggleButtonGroup>
            {spec && (
                <Autocomplete
                    options={options}
                    value={value}
                    loading={isFetching}
                    // The list is the database's answer to the typed text: no second filter.
                    filterOptions={(all) => all}
                    isOptionEqualToValue={(option, selected) => option.id === selected.id}
                    getOptionLabel={(option) => option.label}
                    onInputChange={(_event, text, reason) => reason === 'input' && setSearch(text)}
                    onChange={(_event, next) => {
                        idField.onChange(next?.id ?? null);
                        setValue('partner_ids', [], { shouldDirty: true });
                    }}
                    noOptionsText={translate('app.notes.about_nothing_found')}
                    renderInput={(params) => <TextField {...params} label={translate(`app.notes.pick_${kind}`)} size="small" />}
                />
            )}
        </Stack>
    );
};

/** Who may read the note besides its author: the team, chosen colleagues, chosen partners of its project. */
const SharingInput = () => {
    const translate = useTranslate();
    const { identity } = useGetIdentity();
    const { field: teamField } = useController({ name: 'shared_with_team' });
    const { field: usersField } = useController({ name: 'user_ids' });
    const { field: partnersField } = useController({ name: 'partner_ids' });
    const kind = useWatch({ name: 'link_kind' }) as LinkKind;
    const linkId = useWatch({ name: 'link_id' }) as string | null;
    const projectId = kind === 'project' ? linkId : null;

    const { data: memberships = [] } = useGetList('memberships', { filter: { status: 'active' }, pagination: { page: 1, perPage: 500 }, sort: { field: 'created_at', order: 'ASC' } });
    const colleagues: Option[] = useMemo(
        () =>
            memberships
                .filter((membership) => !membership.partner && membership.user_id !== identity?.id)
                .map((membership) => ({ id: String(membership.user_id), label: String(membership.profile?.full_name || membership.profile?.email || '?') }))
                .sort((a, b) => a.label.localeCompare(b.label)),
        [memberships, identity?.id],
    );
    const { data: projectPartners = [] } = useGetList(
        'project_partners',
        { filter: { project_id: projectId }, pagination: { page: 1, perPage: 200 }, sort: { field: 'created_at', order: 'ASC' } },
        { enabled: Boolean(projectId) },
    );
    const partners: Option[] = useMemo(
        () => projectPartners.map((row) => ({ id: String(row.partner_id), label: String(row.partner?.name ?? '?') })).sort((a, b) => a.label.localeCompare(b.label)),
        [projectPartners],
    );

    const picked = (options: Option[], ids: string[]) => ids.map((id) => options.find((option) => option.id === id) ?? { id, label: '…' });
    const team = Boolean(teamField.value);

    return (
        <Stack gap={1.5}>
            <Typography variant="body2" sx={{ fontWeight: 600, color: 'text.secondary' }}>
                {translate('app.notes.sharing')}
            </Typography>
            <Stack direction="row" alignItems="center" gap={1} sx={{ color: 'text.secondary', fontSize: 13.5 }}>
                <LockOutlinedIcon sx={{ fontSize: 17 }} />
                {translate('app.notes.private_hint')}
            </Stack>
            <FormControlLabel
                control={<Switch checked={team} onChange={(event) => teamField.onChange(event.target.checked)} />}
                label={translate('app.notes.team_switch')}
                sx={{ mx: 0, gap: 1 }}
            />
            <Autocomplete
                multiple
                size="small"
                options={colleagues}
                value={picked(colleagues, usersField.value ?? [])}
                disabled={team}
                isOptionEqualToValue={(option, selected) => option.id === selected.id}
                getOptionLabel={(option) => option.label}
                onChange={(_event, next) => usersField.onChange(next.map((option) => option.id))}
                noOptionsText={translate('app.notes.no_colleagues')}
                renderTags={(tags, getTagProps) => tags.map((tag, index) => <Chip {...getTagProps({ index })} key={tag.id} label={tag.label} size="small" />)}
                renderInput={(params) => <TextField {...params} label={translate('app.notes.colleagues')} helperText={team ? translate('app.notes.team_covers') : undefined} />}
            />
            <Autocomplete
                multiple
                size="small"
                options={partners}
                value={picked(partners, partnersField.value ?? [])}
                disabled={!projectId}
                isOptionEqualToValue={(option, selected) => option.id === selected.id}
                getOptionLabel={(option) => option.label}
                onChange={(_event, next) => partnersField.onChange(next.map((option) => option.id))}
                noOptionsText={translate('app.notes.no_partners')}
                renderTags={(tags, getTagProps) => tags.map((tag, index) => <Chip {...getTagProps({ index })} key={tag.id} label={tag.label} size="small" />)}
                renderInput={(params) => (
                    <TextField
                        {...params}
                        label={translate('app.notes.partners')}
                        helperText={translate(projectId ? 'app.notes.partners_hint' : 'app.notes.partners_need_project')}
                    />
                )}
            />
        </Stack>
    );
};

const Actions = ({ onClose, onDelete, deleting }: { onClose: () => void; onDelete?: () => void; deleting: boolean }) => {
    const translate = useTranslate();
    const { isSubmitting } = useFormState();
    return (
        <DialogActions sx={{ px: 3, pb: 2, flexWrap: 'wrap' }}>
            <FormErrorSummary />
            {onDelete && (
                <Button color="error" startIcon={deleting ? <CircularProgress size={16} /> : <DeleteOutlineIcon />} onClick={onDelete} disabled={deleting} sx={{ mr: 'auto' }}>
                    {translate('ra.action.delete')}
                </Button>
            )}
            <Button onClick={onClose} color="inherit">
                {translate('ra.action.cancel')}
            </Button>
            <Button type="submit" variant="contained" disabled={isSubmitting}>
                {translate('ra.action.save')}
            </Button>
        </DialogActions>
    );
};

/** A note written by someone else, read: what it says, who wrote it, what it is about. */
const ReadOnlyNote = ({ note, onClose }: { note: NoteRow; onClose: () => void }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const about = aboutOf(note);
    return (
        <Dialog open onClose={onClose} fullWidth maxWidth="sm" aria-labelledby="note-title">
            <DialogTitle id="note-title">{note.title || translate('app.notes.untitled')}</DialogTitle>
            <DialogContent>
                <Typography sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', mb: 2.5 }}>{note.body}</Typography>
                <InfoGrid>
                    <Info label="app.notes.written_by">{authorName(note) || translate('app.notes.team')}</Info>
                    <Info label="app.notes.col_updated">{formatDate(new Date(note.updated_at), locale, { day: 'numeric', month: 'long', year: 'numeric' })}</Info>
                    {about?.name && (
                        <Info label="app.notes.about" full>
                            {LINK_EMOJI[about.kind]} {about.name}
                        </Info>
                    )}
                </InfoGrid>
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
                <Button onClick={onClose} variant="contained">
                    {translate('app.notes.close')}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

type Props = {
    /** The note to open; without one the dialog writes a new note. */
    note?: NoteRow | null;
    /** A new note starts about this (from a producer's, a farm's or a project's page). */
    about?: { kind: Exclude<LinkKind, 'none'>; id: string };
    onClose: () => void;
};

/**
 * Writes or edits a note, or reads another person's. A note is private to its
 * author; sharing it (the team, chosen colleagues, the partners of its
 * project) is set here, by the author only, and the database holds to it.
 */
export const NoteDialog = ({ note, about, onClose }: Props) => {
    const translate = useTranslate();
    const notify = useNotify();
    const refresh = useRefresh();
    const confirm = useConfirm();
    const dataProvider = useDataProvider();
    const { identity } = useGetIdentity();
    const [deleting, setDeleting] = useState(false);

    // Someone else's note is read, not edited.
    if (note && identity && note.created_by !== identity.id) return <ReadOnlyNote note={note} onClose={onClose} />;

    const fail = (error: unknown) => notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });

    const handleSubmit = async (raw: Record<string, unknown>) => {
        const values = raw as Values;
        const link = values.link_kind === 'none' || !values.link_id ? null : LINK_RESOURCE[values.link_kind].column;
        const data = {
            title: values.title?.trim() || null,
            body: values.body,
            shared_with_team: values.shared_with_team,
            producer_id: link === 'producer_id' ? values.link_id : null,
            farm_id: link === 'farm_id' ? values.link_id : null,
            project_id: link === 'project_id' ? values.link_id : null,
        };
        try {
            const saved = note
                ? (await dataProvider.update('notes', { id: note.id, data, previousData: note })).data
                : (await dataProvider.create('notes', { data: { ...data, organization_id: identity?.organizationId } })).data;

            // Who it is shared with besides the team: only the changes are written. The whole team already
            // reads it: a colleague chosen on top would add nothing. Partners only for a project's note.
            const wanted = [
                ...(values.shared_with_team ? [] : values.user_ids.map((id) => ({ user_id: id, partner_id: null }))),
                ...(data.project_id ? values.partner_ids.map((id) => ({ user_id: null, partner_id: id })) : []),
            ];
            const current = note?.shares ?? [];
            const same = (a: { user_id: string | null; partner_id: string | null }, b: { user_id: string | null; partner_id: string | null }) =>
                a.user_id === b.user_id && a.partner_id === b.partner_id;
            const removed = current.filter((share) => !wanted.some((item) => same(item, share)));
            const added = wanted.filter((item) => !current.some((share) => same(item, share)));
            if (removed.length > 0) await dataProvider.deleteMany('note_shares', { ids: removed.map((share) => share.id) });
            // A partner no longer in the project's list was already dropped by the database when the project changed.
            for (const item of added) await dataProvider.create('note_shares', { data: { note_id: saved.id, ...item } });

            notify(note ? 'ra.notification.updated' : 'ra.notification.created', { type: 'success', messageArgs: { smart_count: 1 } });
            refresh();
            onClose();
        } catch (error) {
            fail(error);
        }
    };

    const handleDelete = async () => {
        if (!note || !(await confirm(translate('app.notes.confirm_delete'), { confirm: 'ra.action.delete', danger: true }))) return;
        setDeleting(true);
        try {
            await dataProvider.delete('notes', { id: note.id, previousData: note });
            notify('ra.notification.deleted', { type: 'success', messageArgs: { smart_count: 1 } });
            refresh();
            onClose();
        } catch (error) {
            setDeleting(false);
            fail(error);
        }
    };

    return (
        <Dialog open onClose={onClose} fullWidth maxWidth="sm" aria-labelledby="note-title">
            <Form record={initialValues(note, about)} onSubmit={handleSubmit} resource="notes">
                <DialogTitle id="note-title">{translate(note ? 'app.notes.edit' : 'app.notes.add')}</DialogTitle>
                <DialogContent>
                    <Stack gap={0.5} sx={{ pt: 1 }}>
                        <TextInput source="title" label="app.notes.field_title" validate={maxLength(MAX_TITLE)} helperText={false} />
                        <TextInput
                            source="body"
                            label="app.notes.field_body"
                            multiline
                            minRows={5}
                            maxRows={14}
                            autoFocus={!note}
                            validate={[required(), maxLength(MAX_BODY)]}
                            helperText={false}
                        />
                    </Stack>
                    <Box sx={{ mt: 1, display: 'grid', gap: 2.5, p: 2, borderRadius: 3, border: `1px solid ${tokens.divider}`, bgcolor: tokens.surface }}>
                        <AboutInput />
                        <SharingInput />
                    </Box>
                </DialogContent>
                <Actions onClose={onClose} onDelete={note ? handleDelete : undefined} deleting={deleting} />
            </Form>
        </Dialog>
    );
};
