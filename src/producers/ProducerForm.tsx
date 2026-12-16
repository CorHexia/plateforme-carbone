import { DateInput, RadioButtonGroupInput, SelectInput, TextInput, email, maxLength, required } from 'react-admin';
import { useWatch } from 'react-hook-form';
import { AddressFields } from '../address/AddressFields';
import { FormGrid } from '../common/SectionCard';
import { PRODUCER_KINDS, PRODUCER_STATUSES, choices } from '../domain';

const isBlank = (value: unknown) => typeof value !== 'string' || value.trim() === '';

// The database enforces the same rule (constraint producers_named).
export const validateProducer = (values: Record<string, unknown>) =>
    values.kind === 'individual' && isBlank(values.first_name) && isBlank(values.last_name)
        ? { last_name: 'app.validation.name_required' }
        : {};

/**
 * A person is named by first and last name; a company by its legal and trade
 * names. The people to deal with are the producer's contacts (ProducerContacts).
 */
const NameFields = () => {
    const kind = useWatch({ name: 'kind' });

    if (kind === 'company') {
        return (
            <>
                <FormGrid>
                    <TextInput source="legal_name" validate={[required('app.validation.legal_name_required'), maxLength(200)]} />
                    <TextInput source="trade_name" validate={maxLength(200)} />
                </FormGrid>
                <FormGrid>
                    <TextInput source="business_number" validate={maxLength(50)} />
                </FormGrid>
            </>
        );
    }

    return (
        <FormGrid>
            <TextInput source="first_name" validate={maxLength(100)} />
            <TextInput source="last_name" validate={maxLength(100)} />
        </FormGrid>
    );
};

export const IdentityInputs = () => (
    <>
        <RadioButtonGroupInput source="kind" choices={choices(PRODUCER_KINDS, 'app.kind')} validate={required()} sx={{ mt: 0 }} />
        <NameFields />
    </>
);

export const ProgramInputs = () => (
    <>
        <FormGrid>
            <SelectInput source="status" choices={choices(PRODUCER_STATUSES, 'app.status')} validate={required()} />
            <DateInput source="joined_on" size="medium" />
        </FormGrid>
        <TextInput source="reference" validate={maxLength(50)} />
    </>
);

// One per line: the contact card is half as wide as the page.
export const ContactInputs = () => (
    <>
        <TextInput source="email" type="email" validate={[email(), maxLength(254)]} />
        <TextInput source="phone" validate={maxLength(40)} />
    </>
);

export const AddressInputs = () => <AddressFields />;

export const NotesInputs = () => <TextInput source="notes" multiline minRows={4} validate={maxLength(5000)} />;
