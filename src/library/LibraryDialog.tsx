import { useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import { Box, Button, Card, Chip, CircularProgress, Dialog, DialogActions, DialogContent, IconButton, Skeleton, Stack, Tab, Tabs, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { useQueryClient } from '@tanstack/react-query';
import {
    BooleanInput,
    NumberInput,
    TextInput,
    maxLength,
    maxValue,
    minValue,
    required,
    useCanAccess,
    useDelete,
    useGetIdentity,
    useGetOne,
    useLocaleState,
    useNotify,
    useRefresh,
    useTranslate,
    useUpdate,
} from 'react-admin';
import { useConfirm } from '../common/confirm';
import { Form, FormErrorSummary } from '../common/Form';
import { FormGrid, Info, InfoGrid } from '../common/SectionCard';
import { useCompact } from '../compact/useCompact';
import { DocumentPreview } from '../documents/DocumentShow';
import { DocumentVersionsCard } from '../documents/DocumentVersions';
import { FileButtons, type DocumentRecord } from '../documents/fields';
import { formatDateTime } from '../lib/format';
import { tokens } from '../theme';
import { TagsInput } from './TagsInput';
import { ExternalLink, KindTile, TrackDirty, asWebAddress, authorName, cleanTags, fileOf, kindTint, type LibraryEntry } from './library';

type TabKey = 'details' | 'file' | 'info';

/** Typed text is an address (http or https) or it is refused here, as the database refuses it. */
const isAddress = (value: unknown) => (value && !asWebAddress(String(value)) ? 'app.library.error_url' : undefined);

/** The entry's visibility, as a chip: a lock for a personal entry, the team's icon for a shared one. */
export const VisibilityChip = ({ entry }: { entry: LibraryEntry }) => {
    const translate = useTranslate();
    const personal = entry.visibility === 'private';
    return (
        <Chip
            size="small"
            variant="outlined"
            icon={personal ? <LockOutlinedIcon /> : <GroupsOutlinedIcon />}
            label={translate(personal ? 'app.library.visibility_private' : 'app.library.visibility_team')}
            sx={{ fontWeight: 600 }}
        />
    );
};

/** The address in full (the only thing known of the site), and a button that opens it in a new tab; nothing is loaded from it. */
const Address = ({ entry }: { entry: LibraryEntry }) => {
    const translate = useTranslate();
    const address = asWebAddress(entry.url);
    if (!entry.url) return null;
    return (
        <Box sx={{ p: 1.5, borderRadius: 2.5, border: `1px solid ${tokens.divider}`, bgcolor: tokens.surface }}>
            <Typography variant="caption" color="text.secondary" component="div" sx={{ fontWeight: 600, mb: 0.25 }}>
                {translate(entry.kind === 'document' ? 'app.library.url_file' : 'app.library.url')}
            </Typography>
            <Stack direction={{ xs: 'column', sm: 'row' }} gap={1.5} alignItems={{ sm: 'center' }}>
                <Typography variant="body2" sx={{ flex: 1, minWidth: 0 }}>
                    <ExternalLink url={entry.url} />
                </Typography>
                {address && (
                    <Button
                        component="a"
                        href={address}
                        target="_blank"
                        rel="noopener noreferrer"
                        referrerPolicy="no-referrer"
                        variant="contained"
                        size="small"
                        startIcon={<OpenInNewIcon />}
                        sx={{ flexShrink: 0, alignSelf: { xs: 'stretch', sm: 'center' } }}
                    >
                        {translate('app.library.open_link')}
                    </Button>
                )}
            </Stack>
            <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.75 }}>
                {translate('app.library.address_hint')}
            </Typography>
        </Box>
    );
};

const Tags = ({ tags }: { tags: string[] }) =>
    tags.length === 0 ? null : (
        <Stack direction="row" gap={0.75} flexWrap="wrap">
            {tags.map((tag) => (
                <Chip key={tag} size="small" label={tag} sx={{ bgcolor: tokens.surface }} />
            ))}
        </Stack>
    );

const Paragraph = ({ children }: { children: string }) => (
    <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
        {children}
    </Typography>
);

/** The entry as it reads: its address, its words, its own details if it is a reference, its tags. */
const DetailsView = ({ entry }: { entry: LibraryEntry }) => {
    const translate = useTranslate();
    const reference = entry.kind === 'reference';
    return (
        <Stack gap={2.5}>
            <Address entry={entry} />
            {reference && (
                <InfoGrid>
                    <Info label="app.library.authors">{entry.authors}</Info>
                    <Info label="app.library.year">{entry.publication_year}</Info>
                    <Info label="app.library.source" full>
                        {entry.source}
                    </Info>
                </InfoGrid>
            )}
            {entry.description && (
                <Box>
                    <Typography variant="caption" color="text.secondary" component="div" sx={{ fontWeight: 600, mb: 0.25 }}>
                        {translate('app.library.description')}
                    </Typography>
                    <Paragraph>{entry.description}</Paragraph>
                </Box>
            )}
            {reference && entry.notes && (
                <Box>
                    <Typography variant="caption" color="text.secondary" component="div" sx={{ fontWeight: 600, mb: 0.25 }}>
                        {translate('app.library.notes')}
                    </Typography>
                    <Paragraph>{entry.notes}</Paragraph>
                </Box>
            )}
            {!entry.description && !(reference && (entry.notes || entry.authors || entry.source || entry.publication_year)) && !entry.url && (
                <Typography variant="body2" color="text.secondary">
                    {translate('app.library.nothing_more')}
                </Typography>
            )}
            {entry.tags.length > 0 && (
                <Box>
                    <Typography variant="caption" color="text.secondary" component="div" sx={{ fontWeight: 600, mb: 0.5 }}>
                        {translate('app.library.tags')}
                    </Typography>
                    <Tags tags={entry.tags} />
                </Box>
            )}
        </Stack>
    );
};

/** The fields of an entry being changed; what is asked depends on its kind (the kind itself never changes). */
const DetailsForm = ({ entry, isAuthor }: { entry: LibraryEntry; isAuthor: boolean }) => {
    const reference = entry.kind === 'reference';
    // A document is a file or a link to a file, never both: an uploaded file has no address.
    const hasAddress = entry.kind !== 'document' || !fileOf(entry);
    return (
        <Box>
            <TextInput source="title" validate={[required(), maxLength(200)]} autoFocus sx={{ mt: 0.5 }} />
            {reference && (
                <FormGrid>
                    <TextInput source="authors" validate={maxLength(1000)} helperText="app.library.authors_hint" />
                    <NumberInput
                        source="publication_year"
                        validate={[minValue(1000), maxValue(2200)]}
                        step={1}
                        min={1000}
                        max={2200}
                        helperText={false}
                    />
                </FormGrid>
            )}
            {reference && <TextInput source="source" validate={maxLength(500)} helperText="app.library.source_hint" />}
            {hasAddress && (
                <TextInput
                    source="url"
                    label={entry.kind === 'document' ? 'app.library.url_file' : 'app.library.url'}
                    validate={[...(entry.kind === 'link' ? [required()] : []), maxLength(2000), isAddress]}
                    helperText="app.library.url_hint"
                    slotProps={{ htmlInput: { inputMode: 'url', autoCapitalize: 'none', spellCheck: false } }}
                />
            )}
            <TextInput source="description" multiline minRows={2} validate={maxLength(5000)} />
            {reference && <TextInput source="notes" multiline minRows={3} validate={maxLength(10000)} />}
            <TagsInput />
            {isAuthor && <BooleanInput source="personal" label="app.library.personal_switch" helperText="app.library.personal_hint" />}
        </Box>
    );
};

const InfoTab = ({ entry, canChange }: { entry: LibraryEntry; canChange: boolean }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const personal = entry.visibility === 'private';
    return (
        <Stack gap={2.5}>
            <InfoGrid>
                <Info label="app.library.col_kind">{translate(`app.library.kind_${entry.kind}`)}</Info>
                <Info label="app.library.visibility">
                    <VisibilityChip entry={entry} />
                </Info>
                <Info label="app.library.added_by">{authorName(entry)}</Info>
                <Info label="app.library.added_on">{formatDateTime(entry.created_at, locale)}</Info>
                <Info label="app.library.changed_on">{formatDateTime(entry.updated_at, locale)}</Info>
            </InfoGrid>
            <Typography variant="body2" color="text.secondary">
                {translate(personal ? 'app.library.personal_explained' : 'app.library.team_explained')}
            </Typography>
            <Typography variant="body2" color="text.secondary">
                {translate(canChange ? 'app.library.you_can_change' : 'app.library.you_cannot_change')}
            </Typography>
        </Stack>
    );
};

const FileTab = ({ entry, file }: { entry: LibraryEntry; file: DocumentRecord }) => {
    // What the access rules need to know of the entry (src/providers/authProvider.ts): its author and whether it is personal.
    const document = { ...file, library_entry: { created_by: entry.created_by, private_to: entry.private_to } } as DocumentRecord;
    return (
        <Stack gap={2}>
            <Stack direction="row" alignItems="center" gap={1}>
                <Typography variant="body2" sx={{ flex: 1, minWidth: 0, fontWeight: 600 }} noWrap>
                    {file.file_name}
                </Typography>
                <FileButtons document={file} />
            </Stack>
            <Card sx={{ p: { xs: 1, md: 1.5 } }}>
                <DocumentPreview document={file} />
            </Card>
            <DocumentVersionsCard document={document} />
        </Stack>
    );
};

type Values = {
    title: string;
    description: string | null;
    url: string | null;
    authors: string | null;
    publication_year: number | null;
    source: string | null;
    notes: string | null;
    tags: string[];
    personal: boolean;
};

const valuesOf = (entry: LibraryEntry): Values => ({
    title: entry.title,
    description: entry.description,
    url: entry.url,
    authors: entry.authors,
    publication_year: entry.publication_year,
    source: entry.source,
    notes: entry.notes,
    tags: entry.tags ?? [],
    personal: entry.visibility === 'private',
});

const LibraryContent = ({
    entry,
    onClose,
    onRemoved,
    phone,
    onEditing,
    dirty,
}: {
    entry: LibraryEntry;
    onClose: () => void;
    onRemoved: () => void;
    phone: boolean;
    onEditing: (editing: boolean) => void;
    /** Whether the changes being made hold something typed (closing then asks first). */
    dirty: MutableRefObject<boolean>;
}) => {
    const translate = useTranslate();
    const confirm = useConfirm();
    const notify = useNotify();
    const refresh = useRefresh();
    const queryClient = useQueryClient();
    const { identity } = useGetIdentity();
    const { canAccess } = useCanAccess({ resource: 'library_entries', action: 'edit', record: entry });
    const canChange = Boolean(canAccess);
    const [update] = useUpdate();
    const [remove, { isPending: deleting }] = useDelete();
    const [tab, setTab] = useState<TabKey>('details');
    const [editing, setEditingState] = useState(false);
    const setEditing = (value: boolean) => {
        setEditingState(value);
        onEditing(value);
    };
    const file = fileOf(entry);
    const isAuthor = Boolean(identity?.id) && entry.created_by === identity?.id;
    const fail = (error: unknown) => notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });
    const tagsChanged = () => queryClient.invalidateQueries({ queryKey: ['library-tags'] });

    const handleSubmit = (values: Record<string, unknown>) =>
        new Promise<void>((resolve) => {
            const form = values as Values;
            const data: Record<string, unknown> = { title: form.title, description: form.description, tags: cleanTags(form.tags) };
            if (entry.kind !== 'document' || !file) data.url = form.url ? asWebAddress(form.url) : null;
            if (entry.kind === 'reference') Object.assign(data, { authors: form.authors, publication_year: form.publication_year, source: form.source, notes: form.notes });
            if (isAuthor) data.visibility = form.personal ? 'private' : 'team';
            update(
                'library_entries',
                { id: entry.id, data, previousData: entry },
                {
                    mutationMode: 'pessimistic',
                    onSuccess: () => {
                        notify('ra.notification.updated', { type: 'success', messageArgs: { smart_count: 1 } });
                        tagsChanged();
                        refresh();
                        setEditing(false);
                        resolve();
                    },
                    onError: (error) => {
                        fail(error);
                        resolve();
                    },
                },
            );
        });

    const handleDelete = async () => {
        const question = translate(file ? 'app.library.confirm_delete_file' : 'app.library.confirm_delete', { title: entry.title });
        if (!(await confirm(question, { confirm: 'ra.action.delete', danger: true }))) return;
        remove(
            'library_entries',
            { id: entry.id, previousData: entry },
            {
                mutationMode: 'pessimistic',
                onSuccess: () => {
                    notify('ra.notification.deleted', { type: 'success', messageArgs: { smart_count: 1 } });
                    tagsChanged();
                    // The dialog stops reading the entry, refreshes the list, and closes (LibraryDialog).
                    onRemoved();
                },
                onError: fail,
            },
        );
    };

    const header = (
        <Stack direction="row" gap={1.5} alignItems="center" sx={{ px: { xs: 2, sm: 3 }, pt: { xs: 1.5, sm: 2.5 }, pb: 1.5, pr: { xs: 6, sm: 7 } }}>
            <KindTile kind={entry.kind} size={phone ? 40 : 48} />
            <Box sx={{ minWidth: 0 }}>
                <Typography id="library-dialog-title" variant="h6" component="h2" sx={{ fontWeight: 800, lineHeight: 1.25, wordBreak: 'break-word', fontSize: phone ? 18 : undefined }}>
                    {entry.title}
                </Typography>
                <Stack direction="row" gap={0.75} flexWrap="wrap" sx={{ mt: 0.75 }}>
                    <Chip size="small" label={translate(`app.library.kind_${entry.kind}`)} sx={{ fontWeight: 600, bgcolor: kindTint(entry.kind, 14) }} />
                    <VisibilityChip entry={entry} />
                </Stack>
            </Box>
            <IconButton aria-label={translate('ra.action.close')} onClick={onClose} sx={{ position: 'absolute', right: 8, top: 8 }}>
                <CloseIcon />
            </IconButton>
        </Stack>
    );

    const tabBar = (
        <Tabs
            value={tab}
            onChange={(_event, value: TabKey) => setTab(value)}
            variant={phone ? 'fullWidth' : 'scrollable'}
            allowScrollButtonsMobile
            sx={{ mb: '-1px', ...(phone ? { '& .MuiTab-root': { minWidth: 0, px: 0.5, fontSize: 13.5, lineHeight: 1.2, whiteSpace: 'normal' } } : {}) }}
        >
            <Tab value="details" label={translate('app.library.tab_details')} />
            {file && <Tab value="file" label={translate('app.library.tab_file')} disabled={editing} />}
            <Tab value="info" label={translate('app.library.tab_info')} disabled={editing} />
        </Tabs>
    );

    let body: ReactNode;
    if (tab === 'file' && file && !editing) body = <FileTab entry={entry} file={file} />;
    else if (tab === 'info' && !editing) body = <InfoTab entry={entry} canChange={canChange} />;
    else body = editing ? <DetailsForm entry={entry} isAuthor={isAuthor} /> : <DetailsView entry={entry} />;

    const actions = editing ? (
        <>
            <FormErrorSummary />
            <Box sx={{ flex: 1 }} />
            <Button color="inherit" onClick={() => setEditing(false)}>
                {translate('ra.action.cancel')}
            </Button>
            <SaveButton />
        </>
    ) : (
        <>
            {canChange && (
                <Button color="error" startIcon={deleting ? <CircularProgress size={16} /> : <DeleteOutlineIcon />} onClick={handleDelete} disabled={deleting}>
                    {translate('ra.action.delete')}
                </Button>
            )}
            <Box sx={{ flex: 1 }} />
            {canChange && (
                <Button
                    startIcon={<EditOutlinedIcon />}
                    onClick={() => {
                        setTab('details');
                        setEditing(true);
                    }}
                >
                    {translate('app.library.edit')}
                </Button>
            )}
            <Button onClick={onClose}>{translate('ra.action.close')}</Button>
        </>
    );

    const frame = (
        <>
            <Box sx={{ flexShrink: 0, borderBottom: `1px solid ${tokens.divider}` }}>
                {header}
                <Box sx={{ px: { xs: 1, sm: 3 } }}>{tabBar}</Box>
            </Box>
            <DialogContent sx={{ px: { xs: 2, sm: 3 }, py: 2.5 }}>{body}</DialogContent>
            <DialogActions sx={{ px: { xs: 2, sm: 3 }, py: 1.5, borderTop: `1px solid ${tokens.divider}`, flexWrap: 'wrap', rowGap: 1 }}>{actions}</DialogActions>
        </>
    );

    // The form wraps the whole dialog only while the entry is being changed: the file's own dialogs (new version) never sit inside it.
    return editing ? (
        <Form key="edit" record={valuesOf(entry)} onSubmit={handleSubmit} resource="library_entries">
            <TrackDirty into={dirty} />
            {frame}
        </Form>
    ) : (
        frame
    );
};

const SaveButton = () => {
    const translate = useTranslate();
    return (
        <Button type="submit" variant="contained">
            {translate('ra.action.save')}
        </Button>
    );
};

/**
 * One entry of the library over the page: who and what in the header, then a tab each for its details (where it
 * can be changed in place), its file when it holds one, and who added it and who may change it. It opens from
 * the `entry` search parameter of the list, so an address to an entry can be shared with the team.
 */
export const LibraryDialog = ({ id, onClose }: { id: string; onClose: () => void }) => {
    const fullScreen = useCompact();
    const translate = useTranslate();
    const refresh = useRefresh();
    const confirm = useConfirm();
    const editing = useRef(false);
    const dirty = useRef(false);
    // A click outside, Escape or the close buttons close at once; with changes typed and not saved, it asks first.
    const close = () => {
        if (!editing.current || !dirty.current) {
            onClose();
            return;
        }
        void confirm(translate('app.inline.discard'), { confirm: 'app.inline.discard_yes', cancel: 'app.inline.keep_editing' }).then((sure) => {
            if (sure) onClose();
        });
    };
    // Once deleted, the entry is no longer read (it would be refreshed into a refusal), the list is refreshed, the dialog closes.
    const [removed, setRemoved] = useState(false);
    const { data: entry, isPending } = useGetOne<LibraryEntry>('library_entries', { id }, { enabled: !removed });
    useEffect(() => {
        if (!removed) return;
        refresh();
        onClose();
        // Once, when the deletion is done.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [removed]);
    return (
        <Dialog
            open
            onClose={close}
            fullWidth
            maxWidth={false}
            fullScreen={fullScreen}
            scroll="paper"
            aria-labelledby="library-dialog-title"
            slotProps={{
                paper: {
                    // A fixed size: switching tab or record never resizes it. The form (while editing) takes the dialog's place in its column.
                    sx: {
                        ...(fullScreen ? {} : { maxWidth: 860, height: 'min(720px, calc(100% - 64px))' }),
                        '& > form': { display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0 },
                    },
                },
            }}
        >
            {entry ? (
                <LibraryContent
                    key={String(entry.id)}
                    entry={entry}
                    onClose={close}
                    onRemoved={() => setRemoved(true)}
                    phone={fullScreen}
                    onEditing={(value) => (editing.current = value)}
                    dirty={dirty}
                />
            ) : (
                <>
                    <DialogContent>
                        {isPending ? (
                            <Stack gap={1.5}>
                                <Skeleton variant="rounded" height={56} />
                                <Skeleton variant="rounded" height={160} />
                            </Stack>
                        ) : (
                            <Typography color="text.secondary" id="library-dialog-title">
                                {translate('app.library.not_found')}
                            </Typography>
                        )}
                    </DialogContent>
                    <DialogActions>
                        <Button onClick={onClose}>{translate('ra.action.close')}</Button>
                    </DialogActions>
                </>
            )}
        </Dialog>
    );
};
