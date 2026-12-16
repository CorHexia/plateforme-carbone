import { SelectInput, TextInput, email, maxLength, required } from 'react-admin';
import { AddressFields } from '../address/AddressFields';
import { FormGrid } from '../common/SectionCard';
import { PARTNER_STATUSES, choices } from '../domain';
import { PartnerTypesInput } from '../partnerTypes/PartnerTypePicker';

export const PartnerIdentityInputs = () => (
    <>
        <FormGrid>
            <TextInput source="name" validate={[required(), maxLength(200)]} />
            <TextInput source="legal_name" validate={maxLength(200)} />
        </FormGrid>
        <PartnerTypesInput />
        <FormGrid columns={3}>
            <SelectInput source="status" choices={choices(PARTNER_STATUSES, 'app.partner_status')} validate={required()} />
            <TextInput source="reference" validate={maxLength(50)} />
            <TextInput source="business_number" validate={maxLength(50)} />
        </FormGrid>
    </>
);

export const PartnerContactPersonInputs = () => (
    <>
        <FormGrid>
            <TextInput source="contact_name" validate={maxLength(200)} />
            <TextInput source="contact_title" validate={maxLength(200)} />
        </FormGrid>
        <FormGrid>
            <TextInput source="contact_email" type="email" validate={[email(), maxLength(254)]} />
            <TextInput source="contact_phone" validate={maxLength(40)} />
        </FormGrid>
    </>
);

export const PartnerCoordinatesInputs = () => (
    <>
        <TextInput source="website" validate={maxLength(300)} placeholder="www.exemple.ca" />
        <FormGrid>
            <TextInput source="email" type="email" validate={[email(), maxLength(254)]} />
            <TextInput source="phone" validate={maxLength(40)} />
        </FormGrid>
    </>
);

export const PartnerAddressInputs = () => <AddressFields />;

export const PartnerAboutInputs = () => <TextInput source="description" multiline minRows={4} validate={maxLength(5000)} />;

export const PartnerNotesInputs = () => <TextInput source="notes" multiline minRows={3} validate={maxLength(5000)} />;

/** "ferme.example" → "https://ferme.example": people type addresses without the scheme. */
export const websiteHref = (website: string) => (/^https?:\/\//i.test(website) ? website : `https://${website}`);
