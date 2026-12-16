import { useState } from 'react';
import {
    Alert,
    Box,
    Button,
    ButtonBase,
    Chip,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    Stack,
    TextField,
    Tooltip,
    Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ArchiveOutlinedIcon from '@mui/icons-material/ArchiveOutlined';
import CheckIcon from '@mui/icons-material/Check';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import RestoreIcon from '@mui/icons-material/Restore';
import UnarchiveOutlinedIcon from '@mui/icons-material/UnarchiveOutlined';
import { useQuery } from '@tanstack/react-query';
import { useFormState, useWatch } from 'react-hook-form';
import {
    BooleanInput,
    SelectInput,
    TextInput,
    maxLength,
    minValue,
    required,
    useCanAccess,
    useCreate,
    useDelete,
    useGetIdentity,
    useInput,
    useNotify,
    useTranslate,
    useUpdate,
} from 'react-admin';
import { useConfirm } from '../common/confirm';
import { DecimalInput } from '../common/DecimalInput';
import { Form, FormErrorSummary } from '../common/Form';
import { FormGrid, SectionCard } from '../common/SectionCard';
import { PRACTICE_PALETTE, PRACTICE_SCOPE_EMOJI, PRACTICE_SCOPES } from '../domain';
import { PracticesIcon } from '../icons';
import { isHexColor, textOn } from '../lib/color';
import { callRpc, readAll } from '../providers/dataProvider';
import { tokens } from '../theme';
import { PracticeChip, type Practice } from './PracticeChip';
import { usePracticeCatalogue } from './usePracticeCatalogue';

/** How many farm practices use each catalogue entry (only the column needed). */
const usePracticeUsage = () =>
    useQuery({
        queryKey: ['practice-usage'],
        queryFn: async () => {
            // Read in steps: one request stops at the API's limit (1,000 rows), and the counts with it.
            const rows = await readAll<{ practice_id: string; farm_id: string }>('farm_practices', 'practice_id, farm_id');
            const farms = new Map<string, Set<string>>();
            for (const row of rows) {
                const set = farms.get(row.practice_id) ?? new Set<string>();
                set.add(row.farm_id);
                farms.set(row.practice_id, set);
            }
            return new Map([...farms].map(([practiceId, set]) => [practiceId, set.size]));
        },
    });

/** The palette as swatches, plus the browser's colour picker for anything else. */
export const ColorInput = ({ label = 'resources.practices.fields.color' }: { label?: string }) => {
    const translate = useTranslate();
    const { field } = useInput({ source: 'color', validate: required() });
    const value = isHexColor(field.value) ? field.value : PRACTICE_PALETTE[0];
    return (
        <Box className="ra-input ra-input-color" data-label={translate(label)} sx={{ mb: 1.5 }}>
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }} component="div">
                {translate(label)}
            </Typography>
            <Stack direction="row" flexWrap="wrap" gap={0.75} sx={{ mt: 0.75 }} alignItems="center">
                {PRACTICE_PALETTE.map((color) => (
                    <ButtonBase
                        key={color}
                        onClick={() => field.onChange(color)}
                        aria-label={color}
                        aria-pressed={value.toLowerCase() === color}
                        sx={{
                            width: 30,
                            height: 30,
                            borderRadius: 2,
                            bgcolor: color,
                            color: textOn(color),
                            outline: value.toLowerCase() === color ? `3px solid ${color}55` : 'none',
                            outlineOffset: 2,
                        }}
                    >
                        {value.toLowerCase() === color && <CheckIcon sx={{ fontSize: 18 }} />}
                    </ButtonBase>
                ))}
                <Tooltip title={translate('app.practices.custom_color')}>
                    <Box
                        component="label"
                        sx={{
                            position: 'relative',
                            width: 30,
                            height: 30,
                            borderRadius: 2,
                            cursor: 'pointer',
                            border: `2px dashed ${tokens.borderStrong}`,
                            background: PRACTICE_PALETTE.includes(value.toLowerCase() as never)
                                ? 'conic-gradient(#e0902c, #c2416b, #5845b3, #2c5f96, #22706a, #2f6b3a, #e0902c)'
                                : value,
                        }}
                    >
                        <Box
                            component="input"
                            type="color"
                            value={value}
                            onChange={(event) => field.onChange(event.target.value)}
                            sx={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer' }}
                        />
                    </Box>
                </Tooltip>
                <TextField
                    size="small"
                    value={field.value ?? ''}
                    onChange={(event) => field.onChange(event.target.value.trim())}
                    sx={{ width: 120, m: 0 }}
                    slotProps={{ htmlInput: { maxLength: 7, 'aria-label': translate(label) } }}
                    error={!isHexColor(field.value)}
                />
            </Stack>
        </Box>
    );
};

/** What the practice acts on: only field practices fill "Champs" and "Superficie" on a farm. */
const ScopeInput = () => {
    const translate = useTranslate();
    return (
        <SelectInput
            source="scope"
            choices={PRACTICE_SCOPES.map((scope) => ({ id: scope, name: `${PRACTICE_SCOPE_EMOJI[scope]} ${translate(`app.practice_scope.${scope}`)}` }))}
            translateChoice={false}
            validate={required()}
        />
    );
};

/** What the chip will look like while the form is edited. */
const LivePreview = () => {
    const [code, name, color, description] = useWatch({ name: ['code', 'name', 'color', 'description'] });
    return (
        <Box sx={{ p: 1.5, borderRadius: 2, bgcolor: tokens.surface, border: `1px solid ${tokens.divider}`, mb: 2 }}>
            <PracticeChip
                practice={{ code: code || '…', name: name || '…', color: isHexColor(color) ? color : PRACTICE_PALETTE[0], description }}
                tooltip={false}
            />
        </Box>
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

const PracticeDialog = ({ practice, nextOrder, onClose }: { practice: Practice | null; nextOrder: number; onClose: () => void }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const { identity } = useGetIdentity();
    const [create] = useCreate();
    const [update] = useUpdate();

    const handleSubmit = (values: Record<string, unknown>) =>
        new Promise<void>((resolve) => {
            const done = {
                onSuccess: () => {
                    notify('ra.notification.updated', { type: 'success', messageArgs: { smart_count: 1 } });
                    onClose();
                    resolve();
                },
                onError: (error: unknown) => {
                    notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });
                    resolve();
                },
            };
            const data = { ...values, code: String(values.code ?? '').trim(), name: String(values.name ?? '').trim() };
            if (practice) update('practices', { id: practice.id, data, previousData: practice }, { mutationMode: 'pessimistic', ...done });
            else create('practices', { data: { ...data, organization_id: identity?.organizationId } }, done);
        });

    return (
        <Dialog open onClose={onClose} fullWidth maxWidth="sm">
            <Form
                record={practice ?? { color: PRACTICE_PALETTE[nextOrder % PRACTICE_PALETTE.length], sort_order: (nextOrder + 1) * 10, active: true, scope: 'herd' }}
                onSubmit={handleSubmit}
                resource="practices"
            >
                <DialogTitle>{translate(practice ? 'app.practices.edit' : 'app.practices.add')}</DialogTitle>
                <DialogContent>
                    <LivePreview />
                    <FormGrid columns={3}>
                        <TextInput source="code" validate={[required(), maxLength(20)]} />
                        <TextInput source="name" validate={[required(), maxLength(200)]} sx={{ gridColumn: { sm: 'span 2' } }} />
                    </FormGrid>
                    <TextInput source="description" multiline minRows={3} validate={maxLength(5000)} />
                    <ScopeInput />
                    <ColorInput />
                    <FormGrid>
                        <DecimalInput source="sort_order" integer validate={[required(), minValue(0)]} />
                        <BooleanInput source="active" helperText="app.practices.archived_hint" sx={{ mt: 1 }} />
                    </FormGrid>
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

/** The organization's catalogue of reduction practices (settings). */
export const PracticesCatalogue = () => {
    const translate = useTranslate();
    const confirm = useConfirm();
    const notify = useNotify();
    const { identity } = useGetIdentity();
    const { practices, isPending, refetch } = usePracticeCatalogue();
    const { data: usage, refetch: refetchUsage } = usePracticeUsage();
    const { canAccess: canEdit } = useCanAccess({ resource: 'practices', action: 'edit' });
    const [editing, setEditing] = useState<Practice | null | undefined>(undefined);
    const [update] = useUpdate();
    const [remove] = useDelete();

    const failed = (error: unknown) => notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });

    const toggleActive = (practice: Practice) =>
        update(
            'practices',
            { id: practice.id, data: { active: !practice.active }, previousData: practice },
            { mutationMode: 'pessimistic', onSuccess: () => refetch(), onError: failed },
        );

    const deletePractice = async (practice: Practice) => {
        if (!(await confirm(translate('app.practices.confirm_delete', { code: practice.code }), { confirm: 'ra.action.delete', danger: true }))) return;
        remove('practices', { id: practice.id, previousData: practice }, { mutationMode: 'pessimistic', onSuccess: () => { refetch(); refetchUsage(); }, onError: failed });
    };

    const restore = async () => {
        if (!identity?.organizationId || !(await confirm(translate('app.practices.restore_confirm'), { confirm: 'app.practices.restore' }))) return;
        try {
            const added = await callRpc<number>('restore_default_practices', { p_organization_id: identity.organizationId });
            notify(added > 0 ? 'app.practices.restored' : 'app.practices.nothing_to_restore', {
                type: added > 0 ? 'success' : 'info',
                messageArgs: { smart_count: added },
            });
            refetch();
        } catch (error) {
            failed(error);
        }
    };

    return (
        <SectionCard
            title="app.practices.title"
            icon={<PracticesIcon />}
            subtitle={translate('app.practices.subtitle')}
            action={
                canEdit ? (
                    <Stack direction="row" gap={1}>
                        <Button startIcon={<RestoreIcon />} color="inherit" onClick={restore} sx={{ display: { xs: 'none', md: 'inline-flex' } }}>
                            {translate('app.practices.restore')}
                        </Button>
                        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setEditing(null)}>
                            {translate('app.practices.add')}
                        </Button>
                    </Stack>
                ) : null
            }
        >
            {!canEdit && (
                <Alert severity="info" sx={{ mb: 2 }}>
                    {translate('app.practices.read_only')}
                </Alert>
            )}
            {!isPending && practices.length === 0 && (
                <Typography variant="body2" color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
                    {translate('app.practices.empty')}
                </Typography>
            )}
            <Stack divider={<Box sx={{ borderTop: `1px solid ${tokens.divider}` }} />}>
                {practices.map((practice) => {
                    const farms = usage?.get(practice.id) ?? 0;
                    return (
                        <Stack key={practice.id} direction="row" gap={2} alignItems="flex-start" sx={{ py: 1.5, opacity: practice.active ? 1 : 0.7 }}>
                            <Box sx={{ flex: 1, minWidth: 0 }}>
                                <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">
                                    <PracticeChip practice={practice} tooltip={false} />
                                    {practice.scope && (
                                        <Chip
                                            size="small"
                                            variant="outlined"
                                            label={`${PRACTICE_SCOPE_EMOJI[practice.scope]} ${translate(`app.practice_scope.${practice.scope}`)}`}
                                        />
                                    )}
                                    {!practice.active && <Chip size="small" label={translate('app.practices.archived')} />}
                                    {farms > 0 && <Chip size="small" variant="outlined" label={translate('app.practices.used_by', { smart_count: farms })} />}
                                </Stack>
                                {practice.description && (
                                    <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75, maxWidth: 820 }}>
                                        {practice.description}
                                    </Typography>
                                )}
                            </Box>
                            {canEdit && (
                                <Stack direction="row" gap={0.25} sx={{ flexShrink: 0 }}>
                                    <Tooltip title={translate('app.practices.edit')}>
                                        <IconButton size="small" onClick={() => setEditing(practice)} aria-label={translate('app.practices.edit')}>
                                            <EditOutlinedIcon fontSize="small" />
                                        </IconButton>
                                    </Tooltip>
                                    <Tooltip title={translate(practice.active ? 'app.practices.archive' : 'app.practices.unarchive')}>
                                        <IconButton
                                            size="small"
                                            onClick={() => toggleActive(practice)}
                                            aria-label={translate(practice.active ? 'app.practices.archive' : 'app.practices.unarchive')}
                                        >
                                            {practice.active ? <ArchiveOutlinedIcon fontSize="small" /> : <UnarchiveOutlinedIcon fontSize="small" />}
                                        </IconButton>
                                    </Tooltip>
                                    <Tooltip title={translate(farms > 0 ? 'app.practices.in_use' : 'ra.action.delete')}>
                                        <span>
                                            <IconButton
                                                size="small"
                                                disabled={farms > 0}
                                                onClick={() => deletePractice(practice)}
                                                aria-label={translate('ra.action.delete')}
                                                sx={{ color: 'error.main' }}
                                            >
                                                <DeleteOutlineIcon fontSize="small" />
                                            </IconButton>
                                        </span>
                                    </Tooltip>
                                </Stack>
                            )}
                        </Stack>
                    );
                })}
            </Stack>
            {canEdit && (
                <Button startIcon={<RestoreIcon />} color="inherit" onClick={restore} sx={{ mt: 1, display: { xs: 'inline-flex', md: 'none' } }}>
                    {translate('app.practices.restore')}
                </Button>
            )}
            {editing !== undefined && (
                <PracticeDialog
                    practice={editing}
                    nextOrder={practices.length}
                    onClose={() => {
                        setEditing(undefined);
                        refetch();
                    }}
                />
            )}
        </SectionCard>
    );
};
