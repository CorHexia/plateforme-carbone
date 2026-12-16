import { useRef, useState } from 'react';
import { Box, Stack, Typography } from '@mui/material';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import { TextInput, maxLength, minValue, required, useNotify, useTranslate, type Identifier, type RaRecord } from 'react-admin';
import { useWatch } from 'react-hook-form';
import { AddAnotherSwitch, SavedChips, useAddAnother } from '../common/AddAnother';
import { DecimalInput } from '../common/DecimalInput';
import { FormGrid } from '../common/SectionCard';
import { FarmClimateInputs, FarmLocationInputs, FarmNotesInputs, ProductionTypesInput } from '../farms/FarmForm';
import { ProducerAvatar } from '../producers/ProducerAvatar';
import { tokens } from '../theme';
import { DetailsHeading, MoreDetails, QuickCreateDialog, QuickCreateForm } from './QuickCreateForm';
import { SameNameNotice, useSameName } from './sameName';

/** A farm as the pickers read it. */
export type QuickFarm = RaRecord & { producer_id: string; organization_id: string; name: string; city: string | null };

/** The producer a farm is created for: enough to name them, and their picture when the picker has it. */
export type FarmOwner = { id: Identifier; display_name: string; organization_id?: string; avatar_path?: string | null; kind?: string };

/** Whose farm it is: the producer is set by where the dialog was opened, never asked. */
const OwnerLine = ({ owner, justCreated }: { owner: FarmOwner; justCreated: boolean }) => {
    const translate = useTranslate();
    return (
        <Stack
            direction="row"
            gap={1.25}
            alignItems="center"
            sx={{ mb: 2, p: 1.25, borderRadius: 2.5, border: `1px solid ${tokens.divider}`, bgcolor: tokens.surface }}
        >
            <ProducerAvatar
                producer={{ id: owner.id, display_name: owner.display_name, organization_id: owner.organization_id ?? '', avatar_path: owner.avatar_path ?? null }}
                size={34}
            />
            <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="caption" color="text.secondary" component="p" sx={{ lineHeight: 1.2 }}>
                    {translate('resources.farms.fields.producer_id')}
                </Typography>
                <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap>
                    {owner.display_name}
                </Typography>
            </Box>
            {justCreated && (
                <Stack direction="row" gap={0.5} alignItems="center" sx={{ color: 'success.main', flexShrink: 0 }}>
                    <CheckCircleRoundedIcon sx={{ fontSize: 18 }} />
                    <Typography variant="caption" sx={{ fontWeight: 700 }}>
                        {translate('app.quick_create.just_created')}
                    </Typography>
                </Stack>
            )}
        </Stack>
    );
};

const NameTaken = ({ ownerId }: { ownerId: Identifier }) => {
    const same = useSameName<QuickFarm>('farms', 'name', useWatch({ name: 'name' }), { producer_id: ownerId }, 100);
    return same ? <SameNameNotice kind="farm" name={same.name} /> : null;
};

type FormProps = {
    owner: FarmOwner;
    /** What was typed where the dialog was opened: the name to start from. */
    typed?: string;
    /** The producer was created a moment ago in this dialog: their first farm. */
    justCreated?: boolean;
    intro?: string;
    saveLabel?: string;
    /** The farms created since the dialog opened. */
    saved: QuickFarm[];
    onSaved: (farm: QuickFarm) => void;
    /** Closes the dialog once the last farm is created. */
    onFinish: () => void;
    /** Closes it on request (asking first when something was typed). */
    cancel: () => void;
};

/**
 * A farm's form inside a QuickCreateDialog: its name, productions and area,
 * the rest (address, climate, notes) folded away. Several farms in a row with
 * the "add another" switch: each one saved shows as a chip.
 */
export const FarmQuickForm = ({
    owner,
    typed = '',
    justCreated = false,
    intro,
    saveLabel = 'app.quick_create.create_farm',
    saved,
    onSaved,
    onFinish,
    cancel,
}: FormProps) => {
    const translate = useTranslate();
    const notify = useNotify();
    const [another, setAnother] = useAddAnother('quick_farms');
    const [round, setRound] = useState(0);
    // A company's first farm often bears its name ("Ferme Tremblay").
    const suggested = round > 0 ? '' : typed || (justCreated && owner.kind === 'company' ? owner.display_name : '');

    return (
        <QuickCreateForm<QuickFarm>
            key={round}
            resource="farms"
            title={translate('app.farm.create_title')}
            intro={intro}
            defaults={{ name: suggested, country_code: 'CA', production_types: [] }}
            toRecord={(values) => ({ ...values, producer_id: owner.id })}
            saveLabel={saveLabel}
            cancelLabel={saved.length > 0 ? 'app.quick_create.done' : justCreated ? 'app.quick_create.skip_farm' : 'ra.action.cancel'}
            actionsStart={<AddAnotherSwitch checked={another} onChange={setAnother} label="app.quick_create.farm_another" />}
            onCreated={(farm) => {
                onSaved(farm);
                // Staying open for the next farm, the dialog shows this one as a chip: a notification would sit on its buttons.
                if (another) {
                    setRound((value) => value + 1);
                    return;
                }
                notify('app.quick_create.created.farm', { type: 'success', messageArgs: { name: farm.name } });
                onFinish();
            }}
            onCancel={cancel}
        >
            <OwnerLine owner={owner} justCreated={justCreated} />
            <SavedChips labels={saved.map((farm) => farm.name)} />
            <TextInput source="name" validate={[required(), maxLength(200)]} />
            <NameTaken ownerId={owner.id} />
            <ProductionTypesInput />
            <FormGrid>
                <DecimalInput source="total_area_ha" unit="ha" validate={minValue(0)} />
            </FormGrid>
            <MoreDetails hint="app.quick_create.more_hint_farm">
                <DetailsHeading label="app.sections.location" />
                <FarmLocationInputs />
                <DetailsHeading label="app.farm.climate" />
                <FarmClimateInputs />
                <DetailsHeading label="app.sections.notes" />
                <FarmNotesInputs />
            </MoreDetails>
        </QuickCreateForm>
    );
};

/** The farms created in a dialog: as state for its chips, and at hand when it closes in the same breath as the last save. */
export const useSavedFarms = () => {
    const [saved, setSaved] = useState<QuickFarm[]>([]);
    const latest = useRef<QuickFarm[]>([]);
    const add = (farm: QuickFarm) => {
        latest.current = [...latest.current, farm];
        setSaved(latest.current);
    };
    return { saved, add, all: () => latest.current };
};

type Props = {
    owner: FarmOwner;
    typed?: string;
    /** Under the title: what becomes of the farm once created. */
    intro?: string;
    saveLabel?: string;
    /** Called when the dialog closes, with the farms created in it (none when it was cancelled). */
    onClose: (farms: QuickFarm[]) => void;
};

/** A farm created for a known producer, over the form that needs it. */
export const FarmQuickCreate = ({ owner, typed, intro = 'app.quick_create.intro.farm', saveLabel, onClose }: Props) => {
    const translate = useTranslate();
    const farms = useSavedFarms();
    return (
        <QuickCreateDialog onClose={() => onClose(farms.all())}>
            {(close) => (
                <FarmQuickForm
                    owner={owner}
                    typed={typed}
                    intro={translate(intro)}
                    saveLabel={saveLabel}
                    saved={farms.saved}
                    onSaved={farms.add}
                    onFinish={() => onClose(farms.all())}
                    cancel={close}
                />
            )}
        </QuickCreateDialog>
    );
};
