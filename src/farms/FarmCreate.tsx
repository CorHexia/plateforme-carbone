import { Box } from '@mui/material';
import { Create } from 'react-admin';
import { Form } from '../common/Form';
import { FormFooter } from '../common/FormFooter';
import { SectionCard } from '../common/SectionCard';
import { ClimateIcon, FarmsIcon, LocationIcon, NotesIcon } from '../icons';
import { FarmClimateInputs, FarmGeneralInputs, FarmLocationInputs, FarmNotesInputs } from './FarmForm';

// Opened from a producer's Farms tab (which passes producer_id in the route
// state) or from the farms list, where the producer is picked.
export const FarmCreate = () => (
    <Create redirect="show" component="div" title="app.farm.create_title">
        <Form defaultValues={{ country_code: 'CA', production_types: [] }}>
            <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) minmax(0, 1fr)' }, alignItems: 'start' }}>
                <SectionCard title="app.farm.general" icon={<FarmsIcon />} sx={{ gridColumn: '1 / -1' }}>
                    <FarmGeneralInputs isCreate />
                </SectionCard>
                <SectionCard title="app.sections.location" icon={<LocationIcon />}>
                    <FarmLocationInputs />
                </SectionCard>
                <SectionCard title="app.farm.climate" icon={<ClimateIcon />}>
                    <FarmClimateInputs />
                </SectionCard>
                <SectionCard title="app.sections.notes" icon={<NotesIcon />} sx={{ gridColumn: '1 / -1' }}>
                    <FarmNotesInputs />
                </SectionCard>
            </Box>
            <FormFooter />
        </Form>
    </Create>
);
