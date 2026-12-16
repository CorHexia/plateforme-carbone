import { useMemo, useRef, useState } from 'react';
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, InputBase, MenuItem, Select, Stack, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import { useController, useFormState } from 'react-hook-form';
import { BooleanInput, DateInput, SelectInput, TextInput, maxLength, required, useGetList, useNotify, useTranslate, type RaRecord } from 'react-admin';
import { AddAnotherSwitch, SavedChips, useAddAnother } from '../common/AddAnother';
import { Form, FormErrorSummary } from '../common/Form';
import { Section } from '../common/layout';
import { FormGrid } from '../common/SectionCard';
import { useCompact } from '../compact/useCompact';
import { tokens } from '../theme';
import { useDeliverableActions, type StepDraft } from './data';
import { LinksInput } from './LinksInput';
import { WEIGHT_CHOICES, targetsOf, type Deliverable, type LinkValue } from './model';

// Adding a livrable, or changing one: what it is, when it is due, who sees it
// through, what it concerns, whether partners see it, and (when adding) its
// first steps. Its steps are then followed in the livrable itself.

type Values = Record<string, unknown>;

const SaveButton = ({ label }: { label: string }) => {
    const translate = useTranslate();
    const { isSubmitting } = useFormState();
    return (
        <Button type="submit" variant="contained" disabled={isSubmitting}>
            {translate(label)}
        </Button>
    );
};

type Member = RaRecord & { user_id: string; profile: { full_name: string | null; email: string } | null };

/** The team, by name: who may be responsible for a livrable or a step (partner users may not). */
export const useTeamMembers = () => {
    const { data = [], isPending } = useGetList<Member>('memberships', {
        filter: { status: 'active', role: ['admin', 'manager', 'advisor', 'viewer'] },
        pagination: { page: 1, perPage: 1000 },
        sort: { field: 'created_at', order: 'ASC' },
    });
    const members = useMemo(
        () =>
            data
                .map((member) => ({ id: member.user_id, name: member.profile?.full_name || member.profile?.email || '' }))
                .filter((member) => member.name)
                .sort((a, b) => a.name.localeCompare(b.name)),
        [data],
    );
    return { members, isPending };
};

/** The livrable's links, held by the form under `links`. */
const LinksField = ({ known }: { known: { kind: LinkValue['kind']; id: string; name: string }[] }) => {
    const { field } = useController({ name: 'links' });
    return <LinksInput value={(field.value as LinkValue[]) ?? []} onChange={field.onChange} known={known} />;
};

/** The first steps, typed one per line: Entrée goes to the next line; each with its weight. */
const StepsField = () => {
    const translate = useTranslate();
    const phone = useCompact();
    const { field } = useController({ name: 'steps_draft' });
    const steps = ((field.value as StepDraft[]) ?? []).length > 0 ? (field.value as StepDraft[]) : [{ name: '', weight: 1 }];
    const inputs = useRef<(HTMLInputElement | null)[]>([]);
    const set = (next: StepDraft[]) => field.onChange(next);
    const addAfter = (index: number) => {
        const next = [...steps];
        next.splice(index + 1, 0, { name: '', weight: 1 });
        set(next);
        setTimeout(() => inputs.current[index + 1]?.focus());
    };
    return (
        <Box>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                {translate('app.deliverables.steps_draft_hint')}
            </Typography>
            <Stack gap={0.75}>
                {steps.map((step, index) => (
                    <Stack
                        key={index}
                        direction="row"
                        alignItems="center"
                        gap={1}
                        sx={{ pl: 1.25, pr: 0.5, minHeight: 44, borderRadius: 2, border: `1px solid ${tokens.divider}`, bgcolor: tokens.paper }}
                    >
                        <Box sx={{ width: 18, height: 18, borderRadius: '50%', border: '2px solid', borderColor: 'text.disabled', flexShrink: 0 }} />
                        <InputBase
                            inputRef={(element: HTMLInputElement | null) => {
                                inputs.current[index] = element;
                            }}
                            value={step.name}
                            placeholder={translate(index === 0 ? 'app.deliverables.step_first_placeholder' : 'app.deliverables.step_next_placeholder')}
                            onChange={(event) => set(steps.map((item, at) => (at === index ? { ...item, name: event.target.value.slice(0, 200) } : item)))}
                            onKeyDown={(event) => {
                                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                                    event.preventDefault();
                                    if (step.name.trim()) addAfter(index);
                                }
                                if (event.key === 'Backspace' && !step.name && steps.length > 1) {
                                    event.preventDefault();
                                    set(steps.filter((_item, at) => at !== index));
                                    setTimeout(() => inputs.current[Math.max(0, index - 1)]?.focus());
                                }
                            }}
                            inputProps={{ 'aria-label': translate('app.deliverables.step_name') }}
                            sx={{ flex: 1, fontSize: 14.5 }}
                        />
                        <Select
                            size="small"
                            variant="standard"
                            disableUnderline
                            value={step.weight ?? 1}
                            onChange={(event) => set(steps.map((item, at) => (at === index ? { ...item, weight: Number(event.target.value) } : item)))}
                            renderValue={(weight) => (phone ? `×${weight}` : translate('app.deliverables.weight_value', { weight }))}
                            inputProps={{ 'aria-label': translate('app.deliverables.weight') }}
                            sx={{ fontSize: 13, color: 'text.secondary', flexShrink: 0, '& .MuiSelect-select': { py: 0.5 } }}
                        >
                            {WEIGHT_CHOICES.map((weight) => (
                                <MenuItem key={weight} value={weight}>
                                    {translate('app.deliverables.weight_value', { weight })}
                                </MenuItem>
                            ))}
                        </Select>
                        <IconButton
                            size="small"
                            onClick={() => set(steps.length > 1 ? steps.filter((_item, at) => at !== index) : [{ name: '', weight: 1 }])}
                            aria-label={translate('app.deliverables.remove_step_line')}
                        >
                            <CloseRoundedIcon fontSize="small" />
                        </IconButton>
                    </Stack>
                ))}
            </Stack>
            <Button size="small" startIcon={<AddRoundedIcon />} onClick={() => addAfter(steps.length - 1)} sx={{ mt: 1 }}>
                {translate('app.deliverables.add_step_line')}
            </Button>
        </Box>
    );
};

/**
 * The form's dialog. `links` are those a new livrable starts with (the page it
 * is added from); `name` what was typed in the quick line.
 */
export const DeliverableFormDialog = ({
    deliverable,
    links = [],
    name = '',
    onClose,
    onSaved,
    onCreated,
}: {
    /** The livrable changed; null to add one. */
    deliverable: Deliverable | null;
    links?: LinkValue[];
    name?: string;
    onClose: () => void;
    /** After an add, when the dialog closes: the new livrable's id (to open it). */
    onSaved?: (id: string) => void;
    /** Each livrable added, "add another" ones included. */
    onCreated?: (id: string) => void;
}) => {
    const translate = useTranslate();
    const notify = useNotify();
    const phone = useCompact();
    const { create, update } = useDeliverableActions();
    const { members } = useTeamMembers();
    const [another, setAnother] = useAddAnother('deliverables');
    const [saved, setSaved] = useState<string[]>([]);
    const [round, setRound] = useState(0);

    const known = deliverable ? targetsOf(deliverable).map((target) => ({ kind: target.kind, id: target.id, name: target.name })) : [];
    const record = deliverable
        ? { ...deliverable, links: known.map(({ kind, id }) => ({ kind, id })) }
        : { name: round === 0 ? name : '', links, shared_with_partners: false, steps_draft: [] };

    const handleSubmit = async (values: Values) => {
        const fields = {
            name: String(values.name ?? '').trim(),
            description: (values.description as string | null) || null,
            due_date: (values.due_date as string | null) || null,
            responsible_id: (values.responsible_id as string | null) || null,
            shared_with_partners: Boolean(values.shared_with_partners),
        };
        const chosen = (values.links as LinkValue[]) ?? [];
        if (deliverable) {
            await update(deliverable, fields, chosen);
            notify('ra.notification.updated', { type: 'success', messageArgs: { smart_count: 1 } });
            onClose();
            return;
        }
        const steps = ((values.steps_draft as StepDraft[]) ?? []).filter((step) => step.name.trim()).map((step) => ({ ...step, name: step.name.trim() }));
        const id = await create(fields, chosen, steps);
        if (!id) return;
        onCreated?.(id);
        if (another) {
            setSaved((current) => [...current, fields.name]);
            setRound((current) => current + 1);
        } else {
            notify('app.deliverables.created', { type: 'success' });
            onSaved?.(id);
            onClose();
        }
    };

    return (
        <Dialog
            open
            onClose={onClose}
            fullWidth
            maxWidth="md"
            fullScreen={phone}
            scroll="paper"
            aria-labelledby="deliverable-form-title"
            // The form holds the title, the fields and the buttons: only the fields scroll, the buttons stay in sight.
            slotProps={{ paper: { sx: { '& > form': { display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0 } } } }}
        >
            <Form key={round} record={record} onSubmit={handleSubmit} resource="deliverables">
                <DialogTitle id="deliverable-form-title">{translate(deliverable ? 'app.deliverables.edit_title' : 'app.deliverables.add_title')}</DialogTitle>
                <DialogContent>
                    <SavedChips labels={saved} />
                    <TextInput source="name" validate={[required(), maxLength(200)]} autoFocus />
                    <FormGrid>
                        <DateInput source="due_date" helperText="app.deliverables.due_hint" />
                        <SelectInput
                            source="responsible_id"
                            choices={members}
                            optionText="name"
                            translateChoice={false}
                            emptyText="app.deliverables.no_responsible"
                            helperText="app.deliverables.responsible_hint"
                        />
                    </FormGrid>
                    <Box sx={{ mt: 1 }}>
                        <LinksField known={known} />
                    </Box>
                    <TextInput source="description" multiline minRows={2} validate={maxLength(5000)} sx={{ mt: 2 }} />
                    <BooleanInput source="shared_with_partners" helperText="app.deliverables.shared_hint" />
                    {!deliverable && (
                        <>
                            <Section title="app.deliverables.steps" />
                            <StepsField />
                        </>
                    )}
                </DialogContent>
                <DialogActions sx={{ px: 3, pb: 2, flexWrap: 'wrap', gap: 1 }}>
                    <FormErrorSummary />
                    {!deliverable && <AddAnotherSwitch checked={another} onChange={setAnother} label="app.deliverables.add_another" />}
                    <Button onClick={onClose} color="inherit">
                        {translate(saved.length > 0 ? 'ra.action.close' : 'ra.action.cancel')}
                    </Button>
                    <SaveButton label={deliverable ? 'ra.action.save' : 'app.deliverables.add'} />
                </DialogActions>
            </Form>
        </Dialog>
    );
};
