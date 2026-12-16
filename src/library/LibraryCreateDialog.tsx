import { useEffect, useRef, useState } from 'react';
import { Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, FormHelperText, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import { useQueryClient } from '@tanstack/react-query';
import { useFormContext, useFormState } from 'react-hook-form';
import {
    BooleanInput,
    InputHelperText,
    NumberInput,
    TextInput,
    maxLength,
    maxValue,
    minValue,
    required,
    useDataProvider,
    useGetIdentity,
    useInput,
    useLocaleState,
    useNotify,
    useRefresh,
    useTranslate,
} from 'react-admin';
import { AddAnotherSwitch, SavedChips, useAddAnother } from '../common/AddAnother';
import { useConfirm } from '../common/confirm';
import { Form, FormErrorSummary } from '../common/Form';
import { FormGrid } from '../common/SectionCard';
import { useCompact } from '../compact/useCompact';
import { MAX_UPLOAD_BYTES } from '../domain';
import { UploadError, titleFromFileName, uploadDocument, type UploadStep } from '../documents/upload';
import { ImageNormalizeError } from '../lib/images';
import { formatBytes } from '../lib/format';
import { tokens } from '../theme';
import { TagsInput } from './TagsInput';
import { KIND_ICONS, LIBRARY_KINDS, TrackDirty, asWebAddress, cleanTags, kindColor, type LibraryEntry, type LibraryKind } from './library';

// Adding to the library: what it is (a link, a reference, a document) comes from the "Ajouter" menu and can change here,
// then the few fields that kind asks for.
// A document is an uploaded file (a document of its own, filed with the entry) or a link to a file.

const ACCEPT = 'image/*,.heic,.heif,application/pdf,.pdf,.xls,.xlsx,.csv,.ods,.doc,.docx,.odt,.txt';

/** Typed text is an address (http or https) or it is refused here, as the database refuses it. */
const isAddress = (value: unknown) => (value && !asWebAddress(String(value)) ? 'app.library.error_url' : undefined);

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

const EMPTY: Values = { title: '', description: null, url: null, authors: null, publication_year: null, source: null, notes: null, tags: [], personal: false };

/** The file of a new document: chosen from the device, named by its size; the title follows its name until one is typed. */
const FilePicker = ({ file, error, onChange }: { file: File | null; error: string | null; onChange: (file: File | null) => void }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const { getValues, setValue } = useFormContext();
    // The file itself stays out of the form's values (it is no plain value); its name stands for it, so that a
    // missing file is refused with the other fields (the form points at it and counts it).
    const { field, fieldState } = useInput({ source: 'file_chosen', defaultValue: '', validate: required('app.library.error_file') });
    const input = useRef<HTMLInputElement>(null);
    const button = useRef<HTMLButtonElement>(null);
    const root = useRef<HTMLDivElement>(null);
    // Back from another kind: the file already chosen counts again.
    useEffect(() => {
        if (file && !field.value) field.onChange(file.name);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    // Refused for being too big: glide to the picker, as the other fields do.
    useEffect(() => {
        if (!error) return;
        const frame = requestAnimationFrame(() => {
            root.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            button.current?.focus({ preventScroll: true });
        });
        return () => cancelAnimationFrame(frame);
    }, [error]);
    const missing = fieldState.invalid && !file;
    const pick = (chosen: File | null) => {
        onChange(chosen);
        field.onChange(chosen?.name ?? '');
        if (chosen && !String(getValues('title') ?? '').trim()) setValue('title', titleFromFileName(chosen.name), { shouldDirty: true, shouldValidate: true });
    };
    return (
        <Box ref={root} className="ra-input ra-input-file_chosen" data-label={translate('app.library.file')} sx={{ mb: 2 }}>
            <Stack
                direction="row"
                alignItems="center"
                gap={1.5}
                sx={{
                    p: 1.5,
                    borderRadius: 2.5,
                    border: 1,
                    borderStyle: file ? 'solid' : 'dashed',
                    borderColor: error || missing ? 'error.main' : tokens.border,
                    bgcolor: tokens.surface,
                }}
            >
                <AttachFileIcon sx={{ color: 'text.secondary' }} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
                        {file ? file.name : translate('app.library.no_file')}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" component="p">
                        {file ? formatBytes(file.size, locale) : translate('app.library.file_accepted')}
                    </Typography>
                </Box>
                <Button ref={button} variant="outlined" size="small" onClick={() => input.current?.click()}>
                    {translate(file ? 'app.library.change_file' : 'app.library.choose_file')}
                </Button>
                <input
                    ref={input}
                    type="file"
                    hidden
                    accept={ACCEPT}
                    onChange={(event) => {
                        pick(event.target.files?.[0] ?? null);
                        event.target.value = '';
                    }}
                />
            </Stack>
            {(error || missing) && (
                <FormHelperText error sx={{ mx: 1.75 }}>
                    {error ? translate(error) : <InputHelperText error={fieldState.error?.message} />}
                </FormHelperText>
            )}
        </Box>
    );
};

const Actions = ({
    onClose,
    busy,
    step,
    addAnother,
    kind,
}: {
    onClose: () => void;
    busy: boolean;
    step: UploadStep | null;
    addAnother: { on: boolean; set: (on: boolean) => void };
    kind: LibraryKind;
}) => {
    const translate = useTranslate();
    const { isSubmitting } = useFormState();
    return (
        <DialogActions sx={{ px: 3, pb: 2, flexWrap: 'wrap', rowGap: 1 }}>
            <FormErrorSummary />
            <AddAnotherSwitch checked={addAnother.on} onChange={addAnother.set} label={`app.library.add_another_${kind}`} />
            {busy && step && (
                <Stack direction="row" alignItems="center" gap={1} aria-live="polite">
                    <CircularProgress size={16} />
                    <Typography variant="body2" color="text.secondary">
                        {translate(`app.documents.step.${step}`)}
                    </Typography>
                </Stack>
            )}
            <Button onClick={onClose} color="inherit">
                {translate('ra.action.cancel')}
            </Button>
            <Button type="submit" variant="contained" disabled={isSubmitting || busy}>
                {translate('ra.action.save')}
            </Button>
        </DialogActions>
    );
};

/** Adds one entry to the library (and, for a document, its file), of the kind picked from the "Ajouter" menu; it can still change here. */
export const LibraryCreateDialog = ({ initialKind = 'link', onClose }: { initialKind?: LibraryKind; onClose: () => void }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const refresh = useRefresh();
    const queryClient = useQueryClient();
    const dataProvider = useDataProvider();
    const phone = useCompact();
    const { identity } = useGetIdentity();
    const [addAnother, setAddAnother] = useAddAnother('library_entries');
    const [kind, setKind] = useState<LibraryKind>(initialKind);
    // A document: its file is uploaded here, or it is a link to a file elsewhere.
    const [source, setSource] = useState<'upload' | 'link'>('upload');
    const [file, setFile] = useState<File | null>(null);
    const [fileError, setFileError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [step, setStep] = useState<UploadStep | null>(null);
    const [added, setAdded] = useState<string[]>([]);
    const [round, setRound] = useState(0);
    const confirm = useConfirm();
    const dirty = useRef(false);

    // A click outside, Escape or "Annuler" closes at once; with something typed or a file chosen, it asks first.
    // Not while a file is being sent: the entry and its file are saved together or not at all.
    const close = async () => {
        if (busy) return;
        if (dirty.current || file) {
            const sure = await confirm(translate('app.quick_create.discard'), { confirm: 'app.quick_create.discard_yes', cancel: 'app.quick_create.keep' });
            if (!sure) return;
        }
        onClose();
    };

    const uploads = kind === 'document' && source === 'upload';
    const asksAddress = kind === 'link' || kind === 'reference' || (kind === 'document' && source === 'link');

    const describeError = (error: unknown): string => {
        if (error instanceof UploadError) return translate(error.message);
        if (error instanceof ImageNormalizeError) return translate(`app.documents.image_error.${error.code}`);
        const message = error instanceof Error ? error.message : String(error);
        if (/maximum allowed size|too large|413/i.test(message)) return translate('app.documents.too_large');
        if (/mime type|not supported|invalid_mime/i.test(message)) return translate('app.documents.type_not_allowed');
        // A database refusal arrives as an i18n key (see raise in dataProvider), or as the database's own words.
        return translate(message, { _: `${translate('app.documents.upload_failed')} (${message})` });
    };

    const handleSubmit = async (values: Record<string, unknown>) => {
        const form = values as Values;
        if (uploads && !file) {
            setFileError('app.library.error_file');
            return;
        }
        if (uploads && file && file.size > MAX_UPLOAD_BYTES) {
            setFileError('app.documents.too_large');
            return;
        }
        setFileError(null);
        const data: Record<string, unknown> = {
            organization_id: identity?.organizationId,
            kind,
            title: form.title,
            description: form.description,
            tags: cleanTags(form.tags),
            visibility: form.personal ? 'private' : 'team',
        };
        if (asksAddress) data.url = form.url ? asWebAddress(form.url) : null;
        if (kind === 'reference') Object.assign(data, { authors: form.authors, publication_year: form.publication_year, source: form.source, notes: form.notes });

        setBusy(true);
        let created: LibraryEntry | null = null;
        try {
            created = (await dataProvider.create('library_entries', { data })).data as LibraryEntry;
            if (uploads && file) {
                try {
                    await uploadDocument(
                        file,
                        form.title,
                        { organizationId: String(identity?.organizationId ?? ''), libraryEntryId: String(created.id), category: 'other', description: '', documentDate: null },
                        setStep,
                    );
                } catch (error) {
                    // An entry without its file would be an empty promise: it goes, and the person tries again.
                    await dataProvider.delete('library_entries', { id: created.id, previousData: created }).catch(() => undefined);
                    created = null;
                    throw error;
                }
            }
        } catch (error) {
            notify(describeError(error), { type: 'error' });
            setBusy(false);
            setStep(null);
            return;
        }
        setBusy(false);
        setStep(null);
        notify('ra.notification.created', { type: 'success', messageArgs: { smart_count: 1 } });
        queryClient.invalidateQueries({ queryKey: ['library-tags'] });
        refresh();
        if (addAnother) {
            // Same kind for the next one; the form empties.
            setAdded((list) => [...list, form.title]);
            setFile(null);
            setRound((value) => value + 1);
        } else {
            onClose();
        }
    };

    return (
        <Dialog
            open
            onClose={() => void close()}
            fullWidth
            maxWidth="sm"
            fullScreen={phone}
            scroll="paper"
            slotProps={{ paper: { sx: { '& > form': { display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0 } } } }}
        >
            <Form key={round} record={EMPTY} onSubmit={handleSubmit} resource="library_entries">
                <TrackDirty into={dirty} />
                <DialogTitle>{translate(`app.library.add_${kind}`)}</DialogTitle>
                <DialogContent>
                    <SavedChips labels={added} />
                    <ToggleButtonGroup
                        exclusive
                        fullWidth
                        size="small"
                        value={kind}
                        aria-label={translate('app.library.col_kind')}
                        onChange={(_event, next: LibraryKind | null) => {
                            if (!next) return;
                            setKind(next);
                            setFileError(null);
                        }}
                        sx={{ mb: 2, mt: 0.5, '& .MuiToggleButton-root': { textTransform: 'none', fontWeight: 600, gap: 0.75, py: 1 } }}
                    >
                        {LIBRARY_KINDS.map((item) => {
                            const Icon = KIND_ICONS[item];
                            return (
                                <ToggleButton key={item} value={item}>
                                    <Icon sx={{ fontSize: 20, color: kindColor(item) }} />
                                    {translate(`app.library.kind_${item}`)}
                                </ToggleButton>
                            );
                        })}
                    </ToggleButtonGroup>
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                        {translate(`app.library.kind_${kind}_hint`)}
                    </Typography>

                    {kind === 'document' && (
                        <ToggleButtonGroup
                            exclusive
                            size="small"
                            value={source}
                            aria-label={translate('app.library.file')}
                            onChange={(_event, next: 'upload' | 'link' | null) => {
                                if (!next) return;
                                setSource(next);
                                setFileError(null);
                            }}
                            sx={{ mb: 2, '& .MuiToggleButton-root': { textTransform: 'none', fontWeight: 600 } }}
                        >
                            <ToggleButton value="upload">{translate('app.library.source_upload')}</ToggleButton>
                            <ToggleButton value="link">{translate('app.library.source_link')}</ToggleButton>
                        </ToggleButtonGroup>
                    )}
                    {uploads && <FilePicker file={file} error={fileError} onChange={(chosen) => { setFile(chosen); setFileError(null); }} />}

                    <TextInput source="title" validate={[required(), maxLength(200)]} autoFocus={!uploads} />
                    {asksAddress && (
                        <TextInput
                            source="url"
                                    label={kind === 'document' ? 'app.library.url_file' : 'app.library.url'}
                            validate={[...(kind === 'link' || (kind === 'document' && source === 'link') ? [required()] : []), maxLength(2000), isAddress]}
                            helperText="app.library.url_hint"
                            slotProps={{ htmlInput: { inputMode: 'url', autoCapitalize: 'none', spellCheck: false } }}
                        />
                    )}
                    {kind === 'reference' && (
                        <>
                            <FormGrid>
                                <TextInput source="authors" validate={maxLength(1000)} helperText="app.library.authors_hint" />
                                <NumberInput source="publication_year" validate={[minValue(1000), maxValue(2200)]} step={1} min={1000} max={2200} helperText={false} />
                            </FormGrid>
                            <TextInput source="source" validate={maxLength(500)} helperText="app.library.source_hint" />
                        </>
                    )}
                    <TextInput source="description" multiline minRows={2} validate={maxLength(5000)} />
                    {kind === 'reference' && <TextInput source="notes" multiline minRows={3} validate={maxLength(10000)} />}
                    <TagsInput />
                    <BooleanInput source="personal" label="app.library.personal_switch" helperText="app.library.personal_hint" />
                </DialogContent>
                <Actions onClose={() => void close()} busy={busy} step={step} addAnother={{ on: addAnother, set: setAddAnother }} kind={kind} />
            </Form>
        </Dialog>
    );
};
