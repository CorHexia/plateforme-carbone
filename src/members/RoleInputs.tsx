import { useState } from 'react';
import { Alert } from '@mui/material';
import { ReferenceInput, SelectInput, required, useCanAccess, useCreateSuggestionContext, useGetList, useTranslate } from 'react-admin';
import { useFormContext, useWatch } from 'react-hook-form';
import { ROLES, choices } from '../domain';
import { CreateLink, PartnerQuickCreate } from '../quickCreate';

/** The dialog react-admin opens when the list's "Nouveau partenaire" is chosen. */
const NewPartner = () => {
    const { onCancel, onCreate } = useCreateSuggestionContext();
    return <PartnerQuickCreate intro="app.quick_create.intro.member_partner" onClose={(partner) => (partner ? onCreate(partner) : onCancel())} />;
};

/**
 * The role, and for a partner user the partner they represent: they will
 * read that partner's projects and nothing else (the database enforces it).
 * A partner that does not exist yet is created from here, over the form, by
 * those who manage partners.
 */
export const RoleInputs = ({ roleLabel }: { roleLabel?: string }) => {
    const translate = useTranslate();
    const role = useWatch({ name: 'role' });
    const { setValue } = useFormContext();
    const { total = 0, isPending } = useGetList('partners', { pagination: { page: 1, perPage: 1 } }, { enabled: role === 'partner' });
    const { canAccess: canCreate } = useCanAccess({ resource: 'partners', action: 'create' });
    // The organization's first partner, created from the notice that says there is none.
    const [creating, setCreating] = useState(false);
    return (
        <>
            <SelectInput
                source="role"
                label={roleLabel}
                choices={choices(ROLES, 'app.role')}
                validate={required()}
                helperText="app.members.role_hint"
            />
            {role === 'partner' &&
                (!isPending && total === 0 ? (
                    <Alert severity="warning" sx={{ mb: 2 }}>
                        {translate(canCreate ? 'app.quick_create.no_partner_yet' : 'app.members.no_partners')}
                        {canCreate && (
                            <>
                                {' '}
                                <CreateLink kind="partner" onClick={() => setCreating(true)} />
                            </>
                        )}
                    </Alert>
                ) : (
                    <ReferenceInput source="partner_id" reference="partners" sort={{ field: 'name', order: 'ASC' }} perPage={500}>
                        <SelectInput
                            optionText="name"
                            label="app.members.partner"
                            helperText="app.members.partner_hint"
                            validate={required()}
                            create={canCreate ? <NewPartner /> : undefined}
                            createLabel="app.quick_create.new.partner"
                        />
                    </ReferenceInput>
                ))}
            {creating && (
                <PartnerQuickCreate
                    intro="app.quick_create.intro.member_partner"
                    onClose={(partner) => {
                        setCreating(false);
                        if (partner) setValue('partner_id', partner.id, { shouldDirty: true, shouldValidate: true });
                    }}
                />
            )}
        </>
    );
};
