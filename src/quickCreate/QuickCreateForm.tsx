import { createContext, useContext, useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import { Box, Button, ButtonBase, CircularProgress, Collapse, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import { useQueryClient } from '@tanstack/react-query';
import { useFormState } from 'react-hook-form';
import { ResourceContextProvider, useDataProvider, useNotify, useTranslate, type FormProps, type RaRecord } from 'react-admin';
import { useConfirm } from '../common/confirm';
import { Form, FormErrorSummary } from '../common/Form';
import { tokens } from '../theme';

// Creating a record without leaving the form that needs it: a picker that
// lacks a partner, a producer, a farm or an external party opens a dialog
// over the form, and picks what was just created. The form behind keeps all
// that was typed in it. This file is the dialog and its form; each record has
// its own inputs next to it (PartnerQuickCreate…), and createOption.tsx is
// what the pickers show.

/** One such dialog at a time: its title names it for screen readers. */
const TITLE_ID = 'quick-create-title';

/** A field one types in: not a radio, a tick or a hidden input. */
const TYPED_FIELD = 'input:not([type="radio"]):not([type="checkbox"]):not([type="hidden"]):not([disabled]), textarea:not([disabled])';

/** Whether something was typed in the dialog's form: closing then asks first. */
const DirtyContext = createContext<MutableRefObject<boolean> | null>(null);

const TrackDirty = () => {
    const dirty = useContext(DirtyContext);
    const { isDirty } = useFormState();
    useEffect(() => {
        if (dirty) dirty.current = isDirty;
    }, [dirty, isDirty]);
    return null;
};

/**
 * The dialog. Its form (QuickCreateForm) may change while it stays open (a
 * producer, then their farm). Escape, a click outside or "Annuler" close it
 * at once while nothing was typed; otherwise the person is asked first.
 */
export const QuickCreateDialog = ({
    onClose,
    maxWidth = 'sm',
    children,
}: {
    onClose: () => void;
    maxWidth?: 'sm' | 'md';
    /** Receives `close`, which asks before dropping what was typed. */
    children: (close: () => void) => ReactNode;
}) => {
    const translate = useTranslate();
    const confirm = useConfirm();
    const dirty = useRef(false);
    const close = async () => {
        if (dirty.current) {
            const sure = await confirm(translate('app.quick_create.discard'), { confirm: 'app.quick_create.discard_yes', cancel: 'app.quick_create.keep' });
            if (!sure) return;
        }
        dirty.current = false;
        onClose();
    };
    return (
        <Dialog
            open
            fullWidth
            maxWidth={maxWidth}
            aria-labelledby={TITLE_ID}
            onClose={() => void close()}
            // The title and the buttons stay put; the inputs scroll between them.
            sx={{ '& .MuiDialog-paper > form': { display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0 } }}
        >
            <DirtyContext.Provider value={dirty}>{children(() => void close())}</DirtyContext.Provider>
        </Dialog>
    );
};

/** Creates a record; every list of these records is then read again (the pickers behind the dialog, the pages elsewhere). */
export const useCreateRecord = () => {
    const dataProvider = useDataProvider();
    const queryClient = useQueryClient();
    return async <T extends RaRecord>(resource: string, data: Record<string, unknown>): Promise<T> => {
        const { data: record } = await dataProvider.create(resource, { data });
        for (const kind of ['getList', 'getInfiniteList', 'getMany', 'getManyReference']) void queryClient.invalidateQueries({ queryKey: [resource, kind] });
        return record as T;
    };
};

const Actions = ({ saveLabel, cancelLabel, start, onCancel }: { saveLabel: string; cancelLabel: string; start?: ReactNode; onCancel: () => void }) => {
    const translate = useTranslate();
    const { isSubmitting } = useFormState();
    return (
        // When the switch and the buttons do not fit on one line, the buttons take the next one: no label breaks in two.
        <DialogActions sx={{ px: 3, pb: 2, flexWrap: 'wrap', rowGap: 1, '& .MuiButton-root, & .MuiFormControlLabel-label': { whiteSpace: 'nowrap' } }}>
            <FormErrorSummary />
            {start}
            <Button onClick={onCancel} color="inherit" disabled={isSubmitting}>
                {translate(cancelLabel)}
            </Button>
            <Button
                type="submit"
                variant="contained"
                disabled={isSubmitting}
                startIcon={isSubmitting ? <CircularProgress size={16} color="inherit" /> : <AddRoundedIcon />}
            >
                {translate(saveLabel)}
            </Button>
        </DialogActions>
    );
};

type QuickCreateFormProps<T extends RaRecord> = {
    resource: string;
    title: string;
    /** Under the title: what becomes of the record once it is created. */
    intro?: ReactNode;
    /** The form's starting values. */
    defaults: Record<string, unknown>;
    /** Rules across fields. */
    validate?: FormProps['validate'];
    /** What is sent: the form's values and what it does not ask for (the organization, the producer). */
    toRecord?: (values: Record<string, unknown>) => Record<string, unknown>;
    /** The button that creates, by what it does ("Créer et ajouter au projet"). */
    saveLabel: string;
    cancelLabel?: string;
    /** At the left of the buttons (the "add another" switch). */
    actionsStart?: ReactNode;
    onCreated: (record: T) => void;
    onCancel: () => void;
    children: ReactNode;
};

/**
 * The form of a QuickCreateDialog: the record's inputs between a title and
 * the buttons. Its own form, record and resource: nothing of the form behind
 * the dialog leaks into it, and saving it does not save the other (react-admin's
 * Form stops the submit there).
 */
export const QuickCreateForm = <T extends RaRecord>({
    resource,
    title,
    intro,
    defaults,
    validate,
    toRecord,
    saveLabel,
    cancelLabel = 'ra.action.cancel',
    actionsStart,
    onCreated,
    onCancel,
    children,
}: QuickCreateFormProps<T>) => {
    const notify = useNotify();
    const createRecord = useCreateRecord();
    const dirty = useContext(DirtyContext);
    const content = useRef<HTMLDivElement>(null);
    const saving = useRef(false);

    // The cursor starts in the first field to type in (the name), past any radio or tile.
    useEffect(() => {
        content.current?.querySelector<HTMLElement>(TYPED_FIELD)?.focus();
    }, []);

    const handleSubmit = async (values: Record<string, unknown>) => {
        // Enter pressed twice in a row must not create the record twice.
        if (saving.current) return;
        saving.current = true;
        try {
            const record = await createRecord<T>(resource, toRecord ? toRecord(values) : values);
            if (dirty) dirty.current = false;
            onCreated(record);
        } catch (error) {
            notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });
        } finally {
            saving.current = false;
        }
    };

    return (
        <ResourceContextProvider value={resource}>
            {/* noValidate: the browser's own check of an e-mail would stop the save without a word when the field
                is folded away; the inputs' own rules say what to fix. */}
            <Form record={defaults} resource={resource} validate={validate} onSubmit={handleSubmit} noValidate>
                <TrackDirty />
                <DialogTitle id={TITLE_ID}>{title}</DialogTitle>
                <DialogContent ref={content}>
                    {intro && (
                        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                            {intro}
                        </Typography>
                    )}
                    {children}
                </DialogContent>
                <Actions saveLabel={saveLabel} cancelLabel={cancelLabel} start={actionsStart} onCancel={onCancel} />
            </Form>
        </ResourceContextProvider>
    );
};

/**
 * What is not needed to create the record (coordinates, address, notes),
 * folded under one line: the dialog stays short, and whoever has the details
 * at hand enters them now. Its inputs exist once it was opened; a refused
 * save opens it again when one of them is to fix.
 */
export const MoreDetails = ({
    label = 'app.quick_create.more',
    hint = 'app.quick_create.more_hint',
    children,
}: {
    label?: string;
    hint?: string;
    children: ReactNode;
}) => {
    const translate = useTranslate();
    const [open, setOpen] = useState(false);
    const [opened, setOpened] = useState(false);
    const toggle = useRef<HTMLButtonElement>(null);
    const content = useRef<HTMLDivElement>(null);
    const { submitCount, errors } = useFormState();

    useEffect(() => {
        if (submitCount > 0 && content.current?.querySelector('.Mui-error, [aria-invalid="true"]')) setOpen(true);
    }, [submitCount, errors]);

    return (
        <Box sx={{ mt: 0.5, borderTop: `1px solid ${tokens.divider}` }}>
            <ButtonBase
                ref={toggle}
                onClick={() => {
                    setOpen(!open);
                    setOpened(true);
                }}
                aria-expanded={open}
                sx={{ width: '100%', justifyContent: 'flex-start', gap: 1, py: 1.25, textAlign: 'left', borderRadius: 1.5 }}
            >
                <ExpandMoreRoundedIcon
                    sx={{
                        color: 'text.secondary',
                        transform: open ? 'rotate(180deg)' : 'none',
                        transition: 'transform 160ms ease',
                        '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
                    }}
                />
                <Box sx={{ minWidth: 0 }}>
                    <Typography variant="body2" sx={{ fontWeight: 700 }}>
                        {translate(label)}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" component="p">
                        {translate(hint)}
                    </Typography>
                </Box>
            </ButtonBase>
            <Collapse
                in={open}
                // Opened at the bottom of the dialog, its inputs would stay out of sight: its heading goes to the top.
                onEntered={() => {
                    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
                    toggle.current?.scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' });
                }}
            >
                <Box ref={content} sx={{ pt: 1, pb: 0.5 }}>
                    {opened && children}
                </Box>
            </Collapse>
        </Box>
    );
};

/** A small heading between groups of inputs inside MoreDetails. */
export const DetailsHeading = ({ label }: { label: string }) => {
    const translate = useTranslate();
    return (
        <Typography
            variant="caption"
            component="h4"
            sx={{ display: 'block', fontWeight: 700, color: 'text.secondary', letterSpacing: 0.3, textTransform: 'uppercase', mt: 1, mb: 1 }}
        >
            {translate(label)}
        </Typography>
    );
};
