import { Box } from '@mui/material';
import { Create, LinearProgress, useGetIdentity } from 'react-admin';
import { Form } from '../common/Form';
import { FormFooter } from '../common/FormFooter';
import { SectionCard } from '../common/SectionCard';
import { ContactIcon, IdentityIcon, LocationIcon, NotesIcon, ProgramIcon } from '../icons';
import { AddressInputs, ContactInputs, IdentityInputs, NotesInputs, ProgramInputs, validateProducer } from './ProducerForm';

// A new producer belongs to the user's organization (RLS checks it).
export const ProducerCreate = () => {
    const { identity, isPending } = useGetIdentity();
    if (isPending) return <LinearProgress />;

    return (
        <Create
            redirect="show"
            component="div"
            title="app.producer.create_title"
            transform={(data) => ({ ...data, organization_id: identity?.organizationId })}
        >
            <Form validate={validateProducer} defaultValues={{ kind: 'individual', status: 'prospect', country_code: 'CA' }}>
                <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) minmax(0, 1fr)' }, alignItems: 'start' }}>
                    <SectionCard title="app.sections.identity" icon={<IdentityIcon />}>
                        <IdentityInputs />
                    </SectionCard>
                    <SectionCard title="app.sections.program" icon={<ProgramIcon />}>
                        <ProgramInputs />
                    </SectionCard>
                    <SectionCard title="app.sections.contact" icon={<ContactIcon />}>
                        <ContactInputs />
                    </SectionCard>
                    <SectionCard title="app.sections.address" icon={<LocationIcon />}>
                        <AddressInputs />
                    </SectionCard>
                    <SectionCard title="app.sections.notes" icon={<NotesIcon />} sx={{ gridColumn: '1 / -1' }}>
                        <NotesInputs />
                    </SectionCard>
                </Box>
                <FormFooter />
            </Form>
        </Create>
    );
};
