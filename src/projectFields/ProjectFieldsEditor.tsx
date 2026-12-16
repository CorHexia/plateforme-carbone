import { useState, type ReactNode } from 'react';
import { Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Stack, Tooltip, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ArchiveOutlinedIcon from '@mui/icons-material/ArchiveOutlined';
import ArrowDownwardRoundedIcon from '@mui/icons-material/ArrowDownwardRounded';
import ArrowUpwardRoundedIcon from '@mui/icons-material/ArrowUpwardRounded';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import UnarchiveOutlinedIcon from '@mui/icons-material/UnarchiveOutlined';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useFormState, useWatch } from 'react-hook-form';
import {
    BooleanInput,
    RadioButtonGroupInput,
    TextInput,
    maxLength,
    required,
    useCreate,
    useDataProvider,
    useGetIdentity,
    useNotify,
    useTranslate,
    useUpdate,
} from 'react-admin';
import { useConfirm } from '../common/confirm';
import { Form, FormErrorSummary } from '../common/Form';
import { SectionCard } from '../common/SectionCard';
import { useCompact } from '../compact/useCompact';
import { readAll } from '../providers/dataProvider';
import { tokens } from '../theme';
import { ProjectFieldsIcon } from './ProjectFieldsIcon';
import { FIELD_TYPES, LIMITS, choicesFromText, useProjectFields, type ProjectField } from './projectFields';

// Paramètres → Champs des projets, for admins (settings.manage): the fields the
// organization keeps about each project beyond the platform's own. Add one,
// rename it, give it a hint, change a list's choices, put the fields in order,
// archive one (no longer offered; its values stay), delete one no project has
// filled in. A field's type is chosen once. The database holds the same rules
// (20261214130100).

/** How many projects hold a value for each field (a field in use is archived, not deleted). */
const useUsage = () =>
    useQuery({
        queryKey: ['project-fields-usage'],
        queryFn: async () => {
            const rows = (await readAll('projects', 'id, custom_values')) as { custom_values: Record<string, unknown> | null }[];
            const counts = new Map<string, number>();
            for (const row of rows) for (const key of Object.keys(row.custom_values ?? {})) counts.set(key, (counts.get(key) ?? 0) + 1);
            return counts;
        },
    });

const validateChoices = (value: unknown, values: Record<string, unknown>) => {
    if (values.field_type !== 'list') return undefined;
    const choices = choicesFromText(value);
    if (choices.length === 0) return 'app.project_fields.choices_required';
    if (choices.length > LIMITS.choices) return 'app.project_fields.choices_too_many';
    if (choices.some((choice) => choice.length > LIMITS.choice)) return 'app.project_fields.choices_too_long';
    const seen = new Set<string>();
    for (const choice of choices) {
        const folded = choice.toLocaleLowerCase();
        if (seen.has(folded)) return { message: 'app.project_fields.choices_twice', args: { choice } };
        seen.add(folded);
    }
    return undefined;
};

/** The type, with what each one is for; chosen once. */
const TypeInput = ({ locked }: { locked: boolean }) => {
    const translate = useTranslate();
    return (
        <RadioButtonGroupInput
            source="field_type"
            label="app.project_fields.type"
            disabled={locked}
            helperText={locked ? 'app.project_fields.type_locked' : false}
            translateChoice={false}
            choices={FIELD_TYPES.map((type) => ({ id: type, name: type }))}
            optionText={(choice: { id: string }) => (
                <Box component="span" sx={{ display: 'block', py: 0.25 }}>
                    <Box component="span" sx={{ display: 'block', fontWeight: 600 }}>
                        {translate(`app.project_fields.types.${choice.id}`)}
                    </Box>
                    <Box component="span" sx={{ display: 'block', typography: 'caption', color: 'text.secondary' }}>
                        {translate(`app.project_fields.type_hints.${choice.id}`)}
                    </Box>
                </Box>
            )}
            row={false}
        />
    );
};

const ChoicesInput = ({ editing }: { editing: boolean }) => {
    const type = useWatch({ name: 'field_type' });
    if (type !== 'list') return null;
    return (
        <TextInput
            source="choices_text"
            label="app.project_fields.choices"
            multiline
            minRows={4}
            validate={validateChoices}
            helperText={editing ? 'app.project_fields.choices_kept' : 'app.project_fields.choices_hint'}
        />
    );
};

const SaveButton = () => {
    const translate = useTranslate();
    const { isSubmitting } = useFormState();
    return (
        <Button type="submit" variant="contained" disabled={isSubmitting}>
            {translate('ra.action.save')}
        </Button>
    );
};

const isNameTaken = (error: unknown) => /project_fields_org_name_key/.test(String((error as { body?: { message?: string } })?.body?.message ?? ''));

const FieldDialog = ({ field, nextOrder, onClose }: { field: ProjectField | null; nextOrder: number; onClose: () => void }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const { identity } = useGetIdentity();
    const [create] = useCreate();
    const [update] = useUpdate();

    const handleSubmit = (values: Record<string, unknown>) =>
        new Promise<void>((resolve) => {
            const done = {
                onSuccess: () => {
                    notify(field ? 'ra.notification.updated' : 'ra.notification.created', { type: 'success', messageArgs: { smart_count: 1 } });
                    onClose();
                    resolve();
                },
                onError: (error: unknown) => {
                    notify(isNameTaken(error) ? 'app.project_fields.name_taken' : error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });
                    resolve();
                },
            };
            const type = field ? field.field_type : values.field_type;
            const data = {
                name: String(values.name ?? '').trim(),
                description: String(values.description ?? '').trim() || null,
                choices: type === 'list' ? choicesFromText(values.choices_text) : [],
            };
            if (field) update('project_fields', { id: field.id, data: { ...data, active: values.active ?? true }, previousData: field }, { mutationMode: 'pessimistic', ...done });
            else create('project_fields', { data: { ...data, field_type: type, organization_id: identity?.organizationId, sort_order: nextOrder } }, done);
        });

    return (
        <Dialog open onClose={onClose} fullWidth maxWidth="sm">
            <Form record={field ? { ...field, choices_text: field.choices.join('\n') } : { field_type: 'text', active: true }} onSubmit={handleSubmit} resource="project_fields">
                <DialogTitle>{translate(field ? 'app.project_fields.edit' : 'app.project_fields.add')}</DialogTitle>
                <DialogContent>
                    <TextInput source="name" label="app.project_fields.name" validate={[required(), maxLength(LIMITS.name)]} autoFocus={!field} />
                    <TypeInput locked={Boolean(field)} />
                    <ChoicesInput editing={Boolean(field)} />
                    <TextInput
                        source="description"
                        label="app.project_fields.description"
                        multiline
                        minRows={2}
                        validate={maxLength(LIMITS.description)}
                        helperText="app.project_fields.description_hint"
                    />
                    {field && <BooleanInput source="active" label="app.project_fields.offered" helperText="app.project_fields.archived_hint" sx={{ mt: 1 }} />}
                </DialogContent>
                <DialogActions sx={{ px: 3, pb: 2 }}>
                    <FormErrorSummary />
                    <Button onClick={onClose} color="inherit">
                        {translate('ra.action.cancel')}
                    </Button>
                    <SaveButton />
                </DialogActions>
            </Form>
        </Dialog>
    );
};

/** An icon button with its tooltip, which still shows when the button is off. */
const RowAction = ({
    title,
    label = title,
    disabled,
    onClick,
    children,
    danger,
}: {
    title: string;
    label?: string;
    disabled?: boolean;
    onClick: () => void;
    children: ReactNode;
    danger?: boolean;
}) => (
    <Tooltip title={title}>
        <span>
            <IconButton size="small" disabled={disabled} onClick={onClick} aria-label={label} sx={danger ? { color: 'error.main' } : undefined}>
                {children}
            </IconButton>
        </span>
    </Tooltip>
);

/** A list's first choices, then how many more. */
const choicesLine = (choices: string[]) => (choices.length > 6 ? `${choices.slice(0, 6).join(' · ')} · +${choices.length - 6}` : choices.join(' · '));

export const ProjectFieldsEditor = () => {
    const translate = useTranslate();
    const confirm = useConfirm();
    const notify = useNotify();
    const dataProvider = useDataProvider();
    const queryClient = useQueryClient();
    const compact = useCompact();
    const { fields, isPending, refetch } = useProjectFields();
    const { data: usage, refetch: refetchUsage } = useUsage();
    const [editing, setEditing] = useState<ProjectField | null | undefined>(undefined);
    const [busy, setBusy] = useState(false);

    // The exports offer the fields as columns: they read them again too.
    const refreshAll = () => {
        refetch();
        refetchUsage();
        void queryClient.invalidateQueries({ queryKey: ['exports', 'table', 'project_fields'] });
    };

    const run = async (work: () => Promise<unknown>) => {
        setBusy(true);
        try {
            await work();
        } catch (error) {
            notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });
        } finally {
            setBusy(false);
            refreshAll();
        }
    };

    const toggleActive = (field: ProjectField) => run(() => dataProvider.update('project_fields', { id: field.id, data: { active: !field.active }, previousData: field }));

    const remove = async (field: ProjectField) => {
        if (!(await confirm(translate('app.project_fields.confirm_delete', { name: field.name }), { confirm: 'ra.action.delete', danger: true }))) return;
        void run(() => dataProvider.delete('project_fields', { id: field.id, previousData: field }));
    };

    /** Moves a field one place up or down; every order is rewritten 10, 20, 30… where it changed. */
    const move = (index: number, step: -1 | 1) => {
        const next = [...fields];
        const [moved] = next.splice(index, 1);
        next.splice(index + step, 0, moved);
        void run(async () => {
            for (const [position, field] of next.entries()) {
                const order = (position + 1) * 10;
                if (field.sort_order !== order) await dataProvider.update('project_fields', { id: field.id, data: { sort_order: order }, previousData: field });
            }
        });
    };

    const nextOrder = Math.max(0, ...fields.map((field) => field.sort_order)) + 10;

    return (
        <SectionCard
            title="app.project_fields.title"
            icon={<ProjectFieldsIcon />}
            subtitle={translate('app.project_fields.subtitle')}
            action={
                <Button variant="contained" startIcon={<AddIcon />} onClick={() => setEditing(null)} sx={{ flexShrink: 0 }}>
                    {translate('app.project_fields.add')}
                </Button>
            }
        >
            {!isPending && fields.length === 0 ? (
                <Typography variant="body2" color="text.secondary" sx={{ py: 3, textAlign: 'center', maxWidth: 560, mx: 'auto' }}>
                    {translate('app.project_fields.empty')}
                </Typography>
            ) : (
                <Alert severity="info" variant="outlined" sx={{ mb: 1.5, borderColor: tokens.divider }}>
                    {translate('app.project_fields.in_exports')}
                </Alert>
            )}
            <Stack divider={<Box sx={{ borderTop: `1px solid ${tokens.divider}` }} />}>
                {fields.map((field, index) => {
                    const count = usage?.get(field.id) ?? 0;
                    const used = count > 0;
                    return (
                        <Stack key={field.id} direction="row" gap={1.5} alignItems="center" sx={{ py: 1.25, opacity: field.active ? 1 : 0.65 }} data-field={field.id}>
                            <Box sx={{ flex: 1, minWidth: 0 }}>
                                <Stack direction="row" gap={0.75} alignItems="center" flexWrap="wrap">
                                    <Typography sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{field.name}</Typography>
                                    <Chip size="small" variant="outlined" label={translate(`app.project_fields.types.${field.field_type}`)} />
                                    {!field.active && <Chip size="small" label={translate('app.project_fields.archived')} />}
                                </Stack>
                                {field.field_type === 'list' && (
                                    <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25, overflowWrap: 'anywhere' }}>
                                        {choicesLine(field.choices)}
                                    </Typography>
                                )}
                                {field.description && (
                                    <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25, maxWidth: 760, overflowWrap: 'anywhere' }}>
                                        {field.description}
                                    </Typography>
                                )}
                                {used && (
                                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25, fontWeight: 600 }}>
                                        {translate('app.project_fields.in_use', { smart_count: count })}
                                    </Typography>
                                )}
                            </Box>
                            <Stack direction="row" gap={0.25} sx={{ flexShrink: 0 }} justifyContent="flex-end">
                                {!compact && (
                                    <>
                                        <RowAction title={translate('app.project_fields.move_up')} disabled={busy || index === 0} onClick={() => move(index, -1)}>
                                            <ArrowUpwardRoundedIcon fontSize="small" />
                                        </RowAction>
                                        <RowAction title={translate('app.project_fields.move_down')} disabled={busy || index === fields.length - 1} onClick={() => move(index, 1)}>
                                            <ArrowDownwardRoundedIcon fontSize="small" />
                                        </RowAction>
                                    </>
                                )}
                                <RowAction title={translate('app.project_fields.edit')} onClick={() => setEditing(field)}>
                                    <EditOutlinedIcon fontSize="small" />
                                </RowAction>
                                <RowAction
                                    title={translate(field.active ? 'app.project_fields.archive' : 'app.project_fields.unarchive')}
                                    disabled={busy}
                                    onClick={() => toggleActive(field)}
                                >
                                    {field.active ? <ArchiveOutlinedIcon fontSize="small" /> : <UnarchiveOutlinedIcon fontSize="small" />}
                                </RowAction>
                                <RowAction
                                    title={translate(used ? 'app.project_fields.in_use_delete' : 'ra.action.delete')}
                                    label={translate('ra.action.delete')}
                                    disabled={busy || used || usage === undefined}
                                    onClick={() => remove(field)}
                                    danger
                                >
                                    <DeleteOutlineIcon fontSize="small" />
                                </RowAction>
                            </Stack>
                        </Stack>
                    );
                })}
            </Stack>
            {editing !== undefined && (
                <FieldDialog
                    field={editing}
                    nextOrder={nextOrder}
                    onClose={() => {
                        setEditing(undefined);
                        refreshAll();
                    }}
                />
            )}
        </SectionCard>
    );
};
