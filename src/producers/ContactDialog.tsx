import { useEffect, useState } from 'react';
import { Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import { useFormContext, useFormState, useWatch } from 'react-hook-form';
import {
    BooleanInput,
    SelectInput,
    TextInput,
    email,
    maxLength,
    required,
    useCreate,
    useDelete,
    useNotify,
    useRefresh,
    useTranslate,
    useUpdate,
    type RaRecord,
} from 'react-admin';
import { AddAnotherSwitch, SavedChips, useAddAnother } from '../common/AddAnother';
import { useConfirm } from '../common/confirm';
import { DecimalInput } from '../common/DecimalInput';
import { Form, FormErrorSummary } from '../common/Form';
import { FormGrid } from '../common/SectionCard';
import { CONTACT_ROLES, choices, type ContactRole } from '../domain';
import { formatPercent } from '../lib/format';

export type ContactRow = RaRecord & {
    producer_id: string;
    full_name: string;
    role: ContactRole | null;
    ownership_share: number | null;
    email: string | null;
    phone: string | null;
    is_primary: boolean;
    notes: string | null;
};

/** Only an owner holds a share (the database refuses it otherwise): leaving that role clears it. */
const ClearShareOfNonOwner = () => {
    const role = useWatch({ name: 'role' });
    const { setValue, getValues } = useFormContext();
    useEffect(() => {
        if (role !== 'owner' && getValues('ownership_share') != null) setValue('ownership_share', null, { shouldDirty: true });
    }, [role, getValues, setValue]);
    return null;
};

/** The share field, for an owner: what the other owners hold caps it at 100 %. */
const ShareInput = ({ othersShare, locale }: { othersShare: number; locale: string }) => {
    const translate = useTranslate();
    const role = useWatch({ name: 'role' });
    if (role !== 'owner') return null;
    const left = Math.max(0, 100 - othersShare);
    const withinShares = (value: unknown) => {
        if (value === null || value === undefined) return undefined;
        const share = Number(value);
        if (share <= 0) return 'app.contacts.share_positive';
        if (share > left + 1e-9) return { message: 'app.contacts.share_too_high', args: { left: formatPercent(left / 100, locale, 2) } };
        return undefined;
    };
    return (
        <DecimalInput
            source="ownership_share"
            unit="%"
            validate={withinShares}
            helperText={othersShare > 0 ? translate('app.contacts.share_others', { share: formatPercent(othersShare / 100, locale, 2) }) : 'app.contacts.share_hint'}
        />
    );
};

type ActionsProps = {
    onClose: () => void;
    onDelete?: () => void;
    deleting: boolean;
    /** Adding: whether the dialog stays open for the next person. */
    addAnother?: { on: boolean; set: (on: boolean) => void };
};

const Actions = ({ onClose, onDelete, deleting, addAnother }: ActionsProps) => {
    const translate = useTranslate();
    const { isSubmitting } = useFormState();
    return (
        <DialogActions sx={{ px: 3, pb: 2 }}>
            <FormErrorSummary />
            {addAnother && <AddAnotherSwitch checked={addAnother.on} onChange={addAnother.set} label="app.contacts.add_another" />}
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

type Props = {
    producerId: string;
    /** The contact to edit; without one the dialog adds a contact. */
    row?: ContactRow | null;
    /** The producer's other contacts: their shares cap this one's, and the first contact is primary by default. */
    others: ContactRow[];
    locale: string;
    onClose: () => void;
};

/** Adds or edits one contact person of a producer. */
export const ContactDialog = ({ producerId, row, others, locale, onClose }: Props) => {
    const translate = useTranslate();
    const confirm = useConfirm();
    const notify = useNotify();
    const refresh = useRefresh();
    const [create] = useCreate();
    const [update] = useUpdate();
    const [remove, { isPending: deleting }] = useDelete();
    const [addAnother, setAddAnother] = useAddAnother('producer_contacts');
    // People added since the dialog opened: they count with the others until the list is read again.
    const [added, setAdded] = useState<ContactRow[]>([]);
    const [round, setRound] = useState(0);
    const everyone = [...others, ...added.filter((contact) => !others.some((other) => other.id === contact.id))];

    const othersShare = everyone.reduce((sum, contact) => sum + (contact.role === 'owner' ? Number(contact.ownership_share ?? 0) : 0), 0);
    const fail = (error: unknown) => notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });

    const handleSubmit = (values: Record<string, unknown>) =>
        new Promise<void>((resolve) => {
            const done = {
                onSuccess: (data: ContactRow) => {
                    notify(row ? 'ra.notification.updated' : 'ra.notification.created', { type: 'success', messageArgs: { smart_count: 1 } });
                    refresh(); // the other contact loses its primary mark; the history shows the change
                    if (!row && addAnother) {
                        // A primary newcomer takes the mark from the others, as the database does.
                        setAdded((list) => [...list.map((contact) => (data.is_primary ? { ...contact, is_primary: false } : contact)), data]);
                        setRound((value) => value + 1);
                    } else onClose();
                    resolve();
                },
                onError: (error: unknown) => {
                    fail(error);
                    resolve();
                },
            };
            if (row) update('producer_contacts', { id: row.id, data: values, previousData: row }, { mutationMode: 'pessimistic', ...done });
            else create('producer_contacts', { data: { ...values, producer_id: producerId } }, done);
        });

    const handleDelete = async () => {
        if (!row || !(await confirm(translate('app.contacts.confirm_delete', { name: row.full_name }), { confirm: 'ra.action.delete', danger: true }))) return;
        remove(
            'producer_contacts',
            { id: row.id, previousData: row },
            {
                mutationMode: 'pessimistic',
                onSuccess: () => {
                    notify('ra.notification.deleted', { type: 'success', messageArgs: { smart_count: 1 } });
                    refresh();
                    onClose();
                },
                onError: fail,
            },
        );
    };

    const record = row ?? {
        full_name: '',
        role: null,
        ownership_share: null,
        email: null,
        phone: null,
        is_primary: !everyone.some((contact) => contact.is_primary),
        notes: null,
    };

    return (
        <Dialog open onClose={onClose} fullWidth maxWidth="sm">
            <Form key={round} record={record} onSubmit={handleSubmit} resource="producer_contacts">
                <ClearShareOfNonOwner />
                <DialogTitle>{translate(row ? 'app.contacts.edit' : 'app.contacts.add')}</DialogTitle>
                <DialogContent>
                    <SavedChips labels={added.map((contact) => contact.full_name)} />
                    <TextInput source="full_name" validate={[required(), maxLength(200)]} autoFocus sx={{ mt: 1 }} />
                    <FormGrid>
                        <SelectInput source="role" choices={choices(CONTACT_ROLES, 'app.contact_role')} emptyText="app.contacts.no_role" helperText={false} />
                        <ShareInput othersShare={othersShare} locale={locale} />
                    </FormGrid>
                    <FormGrid>
                        <TextInput source="email" type="email" validate={[email(), maxLength(254)]} />
                        <TextInput source="phone" validate={maxLength(40)} />
                    </FormGrid>
                    <BooleanInput source="is_primary" helperText="app.contacts.primary_hint" />
                    <TextInput source="notes" multiline minRows={2} validate={maxLength(1000)} />
                </DialogContent>
                <Actions
                    onClose={onClose}
                    onDelete={row ? handleDelete : undefined}
                    deleting={deleting}
                    addAnother={row ? undefined : { on: addAnother, set: setAddAnother }}
                />
            </Form>
        </Dialog>
    );
};
