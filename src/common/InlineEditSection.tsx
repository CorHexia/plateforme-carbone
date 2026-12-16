import { useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import { Box, Button, CircularProgress, IconButton, Stack, Tooltip, alpha } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import { useFormState } from 'react-hook-form';
import {
    useCanAccess,
    useNotify,
    useRecordContext,
    useRefresh,
    useResourceContext,
    useTranslate,
    useUpdate,
    type RaRecord,
} from 'react-admin';
import { useConfirm } from './confirm';
import { Form, FormErrorSummary } from './Form';
import { SectionCard } from './SectionCard';

// Section-level editing in place: the pencil swaps a card's read view for its
// inputs, in the same spot. The form holds the whole record; the data provider sends only the
// fields that changed, so the history records exactly what was edited.

/** Keeps the section told whether the form holds unsaved changes (the X and Escape sit outside the form). */
const TrackDirty = ({ dirty }: { dirty: MutableRefObject<boolean> }) => {
    const { isDirty } = useFormState();
    useEffect(() => {
        dirty.current = isDirty;
    }, [dirty, isDirty]);
    return null;
};

const SectionActions = ({ onCancel, saving }: { onCancel: () => void; saving: boolean }) => {
    const translate = useTranslate();
    const { isDirty } = useFormState();

    return (
        <Box
            sx={{
                position: 'sticky',
                bottom: 0,
                zIndex: 3,
                display: 'flex',
                justifyContent: 'flex-end',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 1.5,
                mt: 2,
                pt: 1.5,
                borderTop: 1,
                borderColor: 'divider',
                bgcolor: 'background.paper',
            }}
        >
            <FormErrorSummary />
            <Button onClick={onCancel} color="inherit" disabled={saving} startIcon={<CloseIcon />}>
                {translate('ra.action.cancel')}
            </Button>
            <Button
                type="submit"
                variant="contained"
                disabled={saving || !isDirty}
                startIcon={saving ? <CircularProgress size={16} color="inherit" /> : <CheckIcon />}
                sx={{ px: 3 }}
            >
                {translate('ra.action.save')}
            </Button>
        </Box>
    );
};

export const EditPencil = ({ onClick, label }: { onClick: () => void; label?: string }) => {
    const translate = useTranslate();
    return (
        <Tooltip title={label ?? translate('app.inline.edit')} arrow placement="left">
            <IconButton
                onClick={onClick}
                size="small"
                aria-label={label ?? translate('app.inline.edit')}
                sx={(theme) => ({
                    color: 'primary.main',
                    bgcolor: alpha(theme.palette.primary.main, 0.08),
                    border: '1px solid',
                    borderColor: alpha(theme.palette.primary.main, 0.2),
                    transition: 'all 0.2s ease-in-out',
                    '&:hover': { bgcolor: alpha(theme.palette.primary.main, 0.18), transform: 'scale(1.08)' },
                })}
            >
                <EditOutlinedIcon fontSize="small" />
            </IconButton>
        </Tooltip>
    );
};

type Props = {
    title: string;
    icon?: ReactNode;
    /** Read-only rendering, shown until the pencil is clicked. */
    view: ReactNode;
    /** Inputs, rendered inside a form seeded with the whole record. */
    form: ReactNode;
    /** Form-level validation (rules across fields). */
    validate?: (values: Record<string, unknown>) => Record<string, unknown>;
    /** Defaults to the page's resource. */
    resource?: string;
    /** Hides the pencil; defaults to the user's right to edit the record. */
    disabled?: boolean;
    /**
     * The record's fields the view shows. When none of them is filled, the
     * card folds to one line ("Non renseigné", and "Ajouter" for those who may)
     * instead of a grid of dashes.
     */
    fields?: string[];
    /** Asked before saving, e.g. to confirm what the change takes along; false keeps the form open, unsaved. */
    beforeSave?: (values: Partial<RaRecord>) => boolean | Promise<boolean>;
};

const isBlank = (value: unknown) => value === null || value === undefined || (typeof value === 'string' && value.trim() === '') || (Array.isArray(value) && value.length === 0);

const errorText = (error: unknown) =>
    typeof error === 'string' ? error : error instanceof Error ? error.message : 'ra.notification.http_error';

export const InlineEditSection = ({ title, icon, view, form, validate, resource: resourceProp, disabled, fields, beforeSave }: Props) => {
    const record = useRecordContext();
    const resource = useResourceContext({ resource: resourceProp });
    const translate = useTranslate();
    const notify = useNotify();
    const refresh = useRefresh();
    const [update, { isPending }] = useUpdate();
    const [editing, setEditing] = useState(false);
    const { canAccess } = useCanAccess({ resource: resource ?? '', action: 'edit', record });
    const confirm = useConfirm();
    const dirty = useRef(false);

    // "Annuler", the X and Escape: unsaved changes are only dropped once the person says so.
    const stopEditing = async () => {
        if (dirty.current && !(await confirm(translate('app.inline.discard'), { confirm: 'app.inline.discard_yes', cancel: 'app.inline.keep_editing' }))) return;
        dirty.current = false;
        setEditing(false);
    };

    if (!record || !resource) return null;
    const editable = !disabled && canAccess;

    const handleSubmit = async (values: Partial<RaRecord>) => {
        if (beforeSave && !(await beforeSave(values))) return;
        await new Promise<void>((resolve) => {
            update(
                resource,
                { id: record.id, data: values, previousData: record },
                {
                    mutationMode: 'pessimistic',
                    onSuccess: () => {
                        notify('app.inline.saved', { type: 'success' });
                        dirty.current = false;
                        setEditing(false);
                        refresh(); // the history blocks show the change
                        resolve();
                    },
                    onError: (error) => {
                        notify(errorText(error), { type: 'error' });
                        resolve();
                    },
                },
            );
        });
    };

    if (!editing && fields && fields.every((field) => isBlank(record[field]))) {
        return (
            <SectionCard
                title={title}
                icon={icon}
                subtitle={translate('app.inline.empty')}
                action={
                    editable ? (
                        <Button size="small" startIcon={<AddIcon />} onClick={() => setEditing(true)} sx={{ flexShrink: 0 }}>
                            {translate('app.inline.add')}
                        </Button>
                    ) : null
                }
                contentSx={{ p: 0, pb: 0.75 }}
            />
        );
    }

    if (!editing) {
        return (
            <SectionCard title={title} icon={icon} action={editable ? <EditPencil onClick={() => setEditing(true)} /> : null}>
                {view}
            </SectionCard>
        );
    }

    return (
        <SectionCard
            title={title}
            icon={icon}
            highlighted
            action={
                <Tooltip title={translate('ra.action.cancel')}>
                    <IconButton size="small" onClick={stopEditing} aria-label={translate('ra.action.cancel')}>
                        <CloseIcon fontSize="small" />
                    </IconButton>
                </Tooltip>
            }
        >
            <Box
                onKeyDown={(event) => {
                    if (event.key === 'Escape') {
                        event.stopPropagation();
                        void stopEditing();
                    }
                }}
            >
                <Form record={record} onSubmit={handleSubmit} validate={validate} resource={resource}>
                    <TrackDirty dirty={dirty} />
                    <Stack sx={{ pt: 0.5 }}>{form}</Stack>
                    <SectionActions onCancel={stopEditing} saving={isPending} />
                </Form>
            </Box>
        </SectionCard>
    );
};
