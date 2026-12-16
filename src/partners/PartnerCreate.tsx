import { Box } from '@mui/material';
import { Create, LinearProgress, useGetIdentity } from 'react-admin';
import { Form } from '../common/Form';
import { FormFooter } from '../common/FormFooter';
import { SectionCard } from '../common/SectionCard';
import { ContactIcon, IdentityIcon, LocationIcon, NotesIcon, PartnersIcon } from '../icons';
import {
    PartnerAboutInputs,
    PartnerAddressInputs,
    PartnerContactPersonInputs,
    PartnerCoordinatesInputs,
    PartnerIdentityInputs,
    PartnerNotesInputs,
} from './PartnerForm';

// A new partner belongs to the user's organization (RLS checks it). The logo
// is added on its page, once the partner exists.
export const PartnerCreate = () => {
    const { identity, isPending } = useGetIdentity();
    if (isPending) return <LinearProgress />;

    return (
        <Create
            redirect="show"
            component="div"
            title="app.partners.create_title"
            transform={(data) => ({ ...data, organization_id: identity?.organizationId })}
        >
            <Form defaultValues={{ status: 'active', country_code: 'CA', partner_types: [] }}>
                <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) minmax(0, 1fr)' }, alignItems: 'start' }}>
                    <SectionCard title="app.sections.identity" icon={<PartnersIcon />} sx={{ gridColumn: '1 / -1' }}>
                        <PartnerIdentityInputs />
                    </SectionCard>
                    <SectionCard title="app.partners.contact" icon={<IdentityIcon />}>
                        <PartnerContactPersonInputs />
                    </SectionCard>
                    <SectionCard title="app.sections.contact" icon={<ContactIcon />}>
                        <PartnerCoordinatesInputs />
                    </SectionCard>
                    <SectionCard title="app.sections.address" icon={<LocationIcon />}>
                        <PartnerAddressInputs />
                    </SectionCard>
                    <SectionCard title="app.partners.about" icon={<NotesIcon />}>
                        <PartnerAboutInputs />
                        <PartnerNotesInputs />
                    </SectionCard>
                </Box>
                <FormFooter />
            </Form>
        </Create>
    );
};
