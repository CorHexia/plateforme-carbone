import { Box } from '@mui/material';
import { Create, LinearProgress, useGetIdentity, useTranslate } from 'react-admin';
import { Form } from '../common/Form';
import { FormFooter } from '../common/FormFooter';
import { SectionCard } from '../common/SectionCard';
import { FarmsIcon, NotesIcon, PartnersIcon, ProgramIcon, ProjectsIcon } from '../icons';
import { VerifierInput } from '../externalParties/ProjectVerifier';
import { ProjectCustomFieldsCard } from '../projectFields/ProjectCustomFields';
import { FarmPicker, PartnerPicker, ProjectDescriptionInputs, ProjectGeneralInputs, ProjectIncentiveInputs } from './ProjectForm';

// A project is created with its partners and farms in one go (the data
// provider calls public.create_project), with whatever has been entered:
// both lists are optional and can be filled in later from the project's page.
// Farms are picked producer by producer. The incentive amounts are the
// project's own: empty until someone enters them.
export const ProjectCreate = () => {
    const translate = useTranslate();
    const { identity, isPending } = useGetIdentity();
    if (isPending) return <LinearProgress />;
    const optional = translate('app.project_empty.optional');

    return (
        <Create
            redirect="show"
            component="div"
            title="app.projects.create_title"
            transform={(data) => ({ ...data, organization_id: identity?.organizationId })}
        >
            <Form
                defaultValues={{
                    status: 'planned',
                    partner_list: [],
                    farm_list: [],
                }}
            >
                <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) minmax(0, 1fr)' }, alignItems: 'start' }}>
                    <SectionCard title="app.projects.general" icon={<ProjectsIcon />} sx={{ gridColumn: '1 / -1' }}>
                        <ProjectGeneralInputs />
                    </SectionCard>
                    {/* Who works with the project from outside the farms: its partners, then its optional third-party verifier. */}
                    <SectionCard title="app.tabs.partners" subtitle={optional} icon={<PartnersIcon />}>
                        <PartnerPicker />
                        <Box sx={{ mt: 2.5 }}>
                            <VerifierInput />
                        </Box>
                    </SectionCard>
                    <SectionCard title="app.tabs.farms" subtitle={optional} icon={<FarmsIcon />}>
                        <FarmPicker />
                    </SectionCard>
                    <SectionCard title="app.projects.incentives" icon={<ProgramIcon />}>
                        <ProjectIncentiveInputs />
                    </SectionCard>
                    <SectionCard title="resources.projects.fields.description" icon={<NotesIcon />}>
                        <ProjectDescriptionInputs />
                    </SectionCard>
                    {/* The organization's own fields, across the page; saved with the project (custom_values). */}
                    <ProjectCustomFieldsCard />
                </Box>
                <FormFooter />
            </Form>
        </Create>
    );
};
