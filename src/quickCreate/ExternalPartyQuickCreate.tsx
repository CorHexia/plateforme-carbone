import { TextInput, maxLength, required, useGetIdentity, useNotify, useTranslate } from 'react-admin';
import { useWatch } from 'react-hook-form';
import { VERIFIER_TYPE, type ExternalParty } from '../externalParties/externalParty';
import { OptionTilesInput } from '../orgLists/OptionTiles';
import { OrganizationDetails } from './PartnerQuickCreate';
import { QuickCreateDialog, QuickCreateForm } from './QuickCreateForm';
import { SameNameNotice, useSameName } from './sameName';

// The database asks for the same (external_parties' page: at least one type).
const atLeastOneType = (value: unknown) => (Array.isArray(value) && value.length > 0 ? undefined : 'app.external_parties.type_required');
/** Created to verify a project: it keeps the type a project picks its verifier by. */
const keepsVerifierType = (value: unknown) => (Array.isArray(value) && value.includes(VERIFIER_TYPE) ? undefined : 'app.quick_create.verifier_type_needed');

const NameTaken = () => {
    const translate = useTranslate();
    const same = useSameName<ExternalParty>('external_parties', 'name', useWatch({ name: 'name' }), undefined, 500);
    if (!same) return null;
    const inactive = same.status === 'inactive' ? translate('app.partner_status.inactive').toLowerCase() : undefined;
    return <SameNameNotice kind="external_party" name={same.name} detail={inactive} />;
};

type Props = {
    /** What was typed in the picker: the name to start from. */
    typed?: string;
    /** Created from a project's verifier field: the type "Audit et vérification" comes ticked and stays. */
    verifier?: boolean;
    intro?: string;
    saveLabel?: string;
    /** Called when the dialog closes: with the external party when it was created. */
    onClose: (party: ExternalParty | null) => void;
};

/**
 * An external party (an auditor, a laboratory… never a partner) created from
 * a picker: its name and its types, the rest of its page folded away. It
 * belongs to the user's organization and starts active.
 */
export const ExternalPartyQuickCreate = ({ typed = '', verifier = false, intro, saveLabel = 'app.quick_create.create_pick', onClose }: Props) => {
    const translate = useTranslate();
    const notify = useNotify();
    const { identity } = useGetIdentity();
    return (
        <QuickCreateDialog onClose={() => onClose(null)}>
            {(close) => (
                <QuickCreateForm<ExternalParty>
                    resource="external_parties"
                    title={translate(verifier ? 'app.quick_create.new.verifier' : 'app.external_parties.create_title')}
                    intro={translate(intro ?? (verifier ? 'app.quick_create.intro.verifier' : 'app.quick_create.intro.pick'))}
                    defaults={{ name: typed, status: 'active', country_code: 'CA', party_types: verifier ? [VERIFIER_TYPE] : [] }}
                    toRecord={(values) => ({ ...values, organization_id: identity?.organizationId })}
                    saveLabel={saveLabel}
                    onCreated={(party) => {
                        notify('app.quick_create.created.external_party', { type: 'success', messageArgs: { name: party.name } });
                        onClose(party);
                    }}
                    onCancel={close}
                >
                    <TextInput source="name" validate={[required(), maxLength(200)]} />
                    <NameTaken />
                    <OptionTilesInput
                        list="external_party_types"
                        source="party_types"
                        label={translate('resources.external_parties.fields.party_types')}
                        helper={translate(verifier ? 'app.quick_create.verifier_type_hint' : 'app.external_parties.types_hint')}
                        validate={verifier ? [atLeastOneType, keepsVerifierType] : atLeastOneType}
                    />
                    <OrganizationDetails />
                </QuickCreateForm>
            )}
        </QuickCreateDialog>
    );
};
