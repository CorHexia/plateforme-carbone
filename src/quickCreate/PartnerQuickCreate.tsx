import { TextInput, maxLength, required, useGetIdentity, useNotify, useTranslate } from 'react-admin';
import { useWatch } from 'react-hook-form';
import { FormGrid } from '../common/SectionCard';
import { PartnerAboutInputs, PartnerAddressInputs, PartnerContactPersonInputs, PartnerCoordinatesInputs, PartnerNotesInputs } from '../partners/PartnerForm';
import type { PartnerLike } from '../partners/PartnerLogo';
import { PartnerTypesInput } from '../partnerTypes/PartnerTypePicker';
import { DetailsHeading, MoreDetails, QuickCreateDialog, QuickCreateForm } from './QuickCreateForm';
import { SameNameNotice, useSameName } from './sameName';

/** A partner as the pickers read it. */
export type QuickPartner = PartnerLike & { partner_types: string[]; city: string | null; status: string };

/** What an organization's page asks beyond its name and types: the same groups of inputs as its creation page. */
export const OrganizationDetails = () => (
    <MoreDetails>
        <TextInput source="legal_name" validate={maxLength(200)} />
        <FormGrid>
            <TextInput source="reference" validate={maxLength(50)} />
            <TextInput source="business_number" validate={maxLength(50)} />
        </FormGrid>
        <DetailsHeading label="app.partners.contact" />
        <PartnerContactPersonInputs />
        <DetailsHeading label="app.sections.contact" />
        <PartnerCoordinatesInputs />
        <DetailsHeading label="app.sections.address" />
        <PartnerAddressInputs />
        <DetailsHeading label="app.partners.about" />
        <PartnerAboutInputs />
        <PartnerNotesInputs />
    </MoreDetails>
);

const NameTaken = () => {
    const translate = useTranslate();
    const same = useSameName<QuickPartner>('partners', 'name', useWatch({ name: 'name' }));
    if (!same) return null;
    const inactive = same.status === 'inactive' ? translate('app.partner_status.inactive').toLowerCase() : undefined;
    return <SameNameNotice kind="partner" name={same.name} detail={inactive} />;
};

type Props = {
    /** What was typed in the picker: the name to start from. */
    typed?: string;
    /** Under the title: what becomes of the partner once created. */
    intro?: string;
    /** The button, by what it does. */
    saveLabel?: string;
    /** Called when the dialog closes: with the partner when it was created. */
    onClose: (partner: QuickPartner | null) => void;
};

/**
 * A partner created from a picker, over the form that needs it: its name and
 * what it does (its types become its roles in a project), the rest of its
 * page folded away. It belongs to the user's organization and starts active,
 * as on its creation page.
 */
export const PartnerQuickCreate = ({ typed = '', intro = 'app.quick_create.intro.pick', saveLabel = 'app.quick_create.create_pick', onClose }: Props) => {
    const translate = useTranslate();
    const notify = useNotify();
    const { identity } = useGetIdentity();
    return (
        <QuickCreateDialog onClose={() => onClose(null)}>
            {(close) => (
                <QuickCreateForm<QuickPartner>
                    resource="partners"
                    title={translate('app.partners.create_title')}
                    intro={translate(intro)}
                    defaults={{ name: typed, status: 'active', country_code: 'CA', partner_types: [] }}
                    toRecord={(values) => ({ ...values, organization_id: identity?.organizationId })}
                    saveLabel={saveLabel}
                    onCreated={(partner) => {
                        notify('app.quick_create.created.partner', { type: 'success', messageArgs: { name: partner.name } });
                        onClose(partner);
                    }}
                    onCancel={close}
                >
                    <TextInput source="name" validate={[required(), maxLength(200)]} />
                    <NameTaken />
                    <PartnerTypesInput />
                    <OrganizationDetails />
                </QuickCreateForm>
            )}
        </QuickCreateDialog>
    );
};
