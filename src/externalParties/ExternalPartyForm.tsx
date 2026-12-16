import { SelectInput, TextInput, maxLength, required, useTranslate } from 'react-admin';
import { FormGrid } from '../common/SectionCard';
import { PARTNER_STATUSES, choices } from '../domain';
import { OptionTilesInput } from '../orgLists/OptionTiles';

// An external party's profile is laid out like a partner's (src/partners/PartnerForm),
// with its own types: what it does, among the organization's external party
// types. The other groups of inputs (contact person, coordinates, address,
// about, notes) are the partner's own: the same columns.

/** At least one type: it is what tells an auditor from a laboratory, and what a project's verifier is picked by. */
const atLeastOneType = (value: unknown) => (Array.isArray(value) && value.length > 0 ? undefined : 'app.external_parties.type_required');

export const ExternalPartyIdentityInputs = () => {
    const translate = useTranslate();
    return (
        <>
            <FormGrid>
                <TextInput source="name" validate={[required(), maxLength(200)]} />
                <TextInput source="legal_name" validate={maxLength(200)} />
            </FormGrid>
            <OptionTilesInput
                list="external_party_types"
                source="party_types"
                label={translate('resources.external_parties.fields.party_types')}
                helper={translate('app.external_parties.types_hint')}
                validate={atLeastOneType}
            />
            <FormGrid columns={3}>
                <SelectInput source="status" choices={choices(PARTNER_STATUSES, 'app.partner_status')} validate={required()} />
                <TextInput source="reference" validate={maxLength(50)} />
                <TextInput source="business_number" validate={maxLength(50)} />
            </FormGrid>
        </>
    );
};
