import { useRef, useState } from 'react';
import { DateInput, SelectInput, TextInput, maxLength, required, useGetIdentity, useNotify, useTranslate, type RaRecord } from 'react-admin';
import { useWatch } from 'react-hook-form';
import { FormGrid } from '../common/SectionCard';
import { PRODUCER_STATUSES, choices } from '../domain';
import { AddressInputs, ContactInputs, IdentityInputs, NotesInputs, validateProducer } from '../producers/ProducerForm';
import { fold } from '../search/text';
import { FarmQuickForm, useSavedFarms, type QuickFarm } from './FarmQuickCreate';
import { DetailsHeading, MoreDetails, QuickCreateDialog, QuickCreateForm } from './QuickCreateForm';
import { SameNameNotice, useSameName } from './sameName';

/** A producer as the pickers read it. */
export type QuickProducer = RaRecord & {
    organization_id: string;
    kind: 'individual' | 'company';
    display_name: string;
    avatar_path: string | null;
    city: string | null;
    status: string;
};

/** What the dialog leaves behind: the producer, and the farms created for them in it. */
export type ProducerResult = { producer: QuickProducer; farms: QuickFarm[] };

// Words that tell a business from a person in what was typed ("Ferme Roy inc.", "Élevages Bouchard").
const COMPANY_WORDS = new RegExp(
    '\\b(' +
        'fermes?|inc|ltee|ltd|senc|enr|coop|cooperative|elevages?|bergerie|chevrerie|ecurie|vergers?|erabliere|porcherie|laiterie|' +
        'agricoles?|fils|societe|compagnie|cie|groupe|domaine|jardins?|serres?|volailles|ranch|farms?|entreprises?|gestion' +
        ')\\b',
);

/**
 * The name typed in the picker, as the form's starting values: a business
 * (its legal name) or a person (first name, last name). Both readings are
 * filled, so switching the kind keeps the name; only the kind's own fields
 * are saved.
 */
export const producerFromTyped = (typed: string) => {
    const name = typed.trim().replace(/\s+/g, ' ');
    if (!name) return { kind: 'individual' };
    const cut = name.lastIndexOf(' ');
    return {
        kind: /\d|&/.test(name) || COMPANY_WORDS.test(fold(name)) ? 'company' : 'individual',
        legal_name: name,
        first_name: cut < 0 ? '' : name.slice(0, cut),
        last_name: name.slice(cut + 1),
    };
};

const PERSON_FIELDS = ['first_name', 'last_name'];
const COMPANY_FIELDS = ['legal_name', 'trade_name', 'business_number'];

/** Without the fields of the other kind (a person has no legal name, a business no first name). */
const ownFields = (values: Record<string, unknown>) => {
    const dropped = values.kind === 'company' ? PERSON_FIELDS : COMPANY_FIELDS;
    return Object.fromEntries(Object.entries(values).filter(([key]) => !dropped.includes(key)));
};

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/** The name the database will give the producer (its generated display_name), from what is typed. */
const NameTaken = () => {
    const [kind, first, last, legal, trade] = useWatch({ name: ['kind', 'first_name', 'last_name', 'legal_name', 'trade_name'] });
    const name = kind === 'company' ? text(trade) || text(legal) : `${text(first)} ${text(last)}`.trim();
    const same = useSameName<QuickProducer>('producers', 'display_name', name, undefined, 2000);
    return same ? <SameNameNotice kind="producer" name={same.display_name} /> : null;
};

type Props = {
    /** What was typed in the picker: the name to start from. */
    typed?: string;
    /**
     * Goes on with the producer's farm in the same dialog: a project enrols
     * farms, so a producer without one could not be picked there.
     */
    thenFarms?: boolean;
    /** Under the title: what becomes of the producer once created. */
    intro?: string;
    /** Under the title of the farm step. */
    farmIntro?: string;
    saveLabel?: string;
    /** Called when the dialog closes: with the producer when one was created, and their farms. */
    onClose: (result: ProducerResult | null) => void;
};

/**
 * A producer created from a picker, over the form that needs them: who they
 * are and where they stand in the program, the rest of their page folded
 * away. They belong to the user's organization, as on their creation page.
 * With `thenFarms`, the dialog goes on with their farm (several with the
 * "add another" switch); leaving at that step keeps the producer.
 */
export const ProducerQuickCreate = ({ typed = '', thenFarms = false, intro, farmIntro = 'app.quick_create.intro.farm_step', saveLabel, onClose }: Props) => {
    const translate = useTranslate();
    const notify = useNotify();
    const { identity } = useGetIdentity();
    const [producer, setProducer] = useState<QuickProducer | null>(null);
    const created = useRef<QuickProducer | null>(null);
    const farms = useSavedFarms();
    const finish = () => onClose(created.current ? { producer: created.current, farms: farms.all() } : null);

    return (
        <QuickCreateDialog onClose={finish}>
            {(close) =>
                producer ? (
                    <FarmQuickForm
                        owner={producer}
                        justCreated
                        intro={translate(farmIntro, { name: producer.display_name })}
                        saved={farms.saved}
                        onSaved={farms.add}
                        onFinish={finish}
                        cancel={close}
                    />
                ) : (
                    <QuickCreateForm<QuickProducer>
                        resource="producers"
                        title={translate('app.producer.create_title')}
                        intro={translate(intro ?? (thenFarms ? 'app.quick_create.intro.producer_step' : 'app.quick_create.intro.pick'))}
                        defaults={{ status: 'prospect', country_code: 'CA', ...producerFromTyped(typed) }}
                        validate={validateProducer}
                        toRecord={(values) => ({ ...ownFields(values), organization_id: identity?.organizationId })}
                        saveLabel={saveLabel ?? (thenFarms ? 'app.quick_create.create_continue' : 'app.quick_create.create_pick')}
                        onCreated={(record) => {
                            created.current = record;
                            // Going on with the farm, the next step says the producer was created: a notification would sit on its buttons.
                            if (thenFarms) {
                                setProducer(record);
                                return;
                            }
                            notify('app.quick_create.created.producer', { type: 'success', messageArgs: { name: record.display_name } });
                            finish();
                        }}
                        onCancel={close}
                    >
                        <IdentityInputs />
                        <NameTaken />
                        <FormGrid>
                            <SelectInput source="status" choices={choices(PRODUCER_STATUSES, 'app.status')} validate={required()} />
                        </FormGrid>
                        <MoreDetails>
                            <FormGrid>
                                <DateInput source="joined_on" size="medium" />
                                <TextInput source="reference" validate={maxLength(50)} />
                            </FormGrid>
                            <DetailsHeading label="app.sections.contact" />
                            <FormGrid>
                                <ContactInputs />
                            </FormGrid>
                            <DetailsHeading label="app.sections.address" />
                            <AddressInputs />
                            <DetailsHeading label="app.sections.notes" />
                            <NotesInputs />
                        </MoreDetails>
                    </QuickCreateForm>
                )
            }
        </QuickCreateDialog>
    );
};
