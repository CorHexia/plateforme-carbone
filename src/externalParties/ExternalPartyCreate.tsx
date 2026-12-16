import { Box } from '@mui/material';
import { Create, LinearProgress, useGetIdentity, useTranslate } from 'react-admin';
import { useLocation } from 'react-router-dom';
import { Form } from '../common/Form';
import { FormFooter } from '../common/FormFooter';
import { SectionCard } from '../common/SectionCard';
import { ContactIcon, ExternalPartiesIcon, IdentityIcon, LocationIcon, NotesIcon } from '../icons';
import {
    PartnerAboutInputs,
    PartnerAddressInputs,
    PartnerContactPersonInputs,
    PartnerCoordinatesInputs,
    PartnerNotesInputs,
} from '../partners/PartnerForm';
import { ExternalPartyIdentityInputs } from './ExternalPartyForm';

// A new external party belongs to the user's organization (RLS checks it).
// Its logo is added on its page, once it exists. `?type=verifier` in the
// address picks a type beforehand (the link under a project's verifier field).
export const ExternalPartyCreate = () => {
    const { identity, isPending } = useGetIdentity();
    const translate = useTranslate();
    const type = new URLSearchParams(useLocation().search).get('type');
    if (isPending) return <LinearProgress />;

    return (
        <Create
            redirect="show"
            component="div"
            title="app.external_parties.create_title"
            transform={(data) => ({ ...data, organization_id: identity?.organizationId })}
        >
            <Form defaultValues={{ status: 'active', country_code: 'CA', party_types: type ? [type] : [] }}>
                <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) minmax(0, 1fr)' }, alignItems: 'start' }}>
                    <SectionCard title="app.sections.identity" icon={<ExternalPartiesIcon />} subtitle={translate('app.external_parties.what')} sx={{ gridColumn: '1 / -1' }}>
                        <ExternalPartyIdentityInputs />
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
