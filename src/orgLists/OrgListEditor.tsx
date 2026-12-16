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
import ArrowDownwardRoundedIcon from '@mui/icons-material/ArrowDownwardRounded';
import ArrowUpwardRoundedIcon from '@mui/icons-material/ArrowUpwardRounded';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import RestoreIcon from '@mui/icons-material/Restore';
import UnarchiveOutlinedIcon from '@mui/icons-material/UnarchiveOutlined';
import { useQuery } from '@tanstack/react-query';
import { useFormState, useWatch } from 'react-hook-form';
import {
    BooleanInput,
    TextInput,
    maxLength,
    required,
    useCanAccess,
    useCreate,
    useDataProvider,
    useGetIdentity,
    useInput,
    useNotify,
    useTranslate,
    useUpdate,
} from 'react-admin';
import type { ReactNode } from 'react';
import { Form, FormErrorSummary } from '../common/Form';
import { useCompact } from '../compact/useCompact';
import { useConfirm } from '../common/confirm';
import { SectionCard } from '../common/SectionCard';
import { PRACTICE_PALETTE } from '../domain';
import { isHexColor } from '../lib/color';
import { supabase } from '../lib/supabase';
import { ColorInput } from '../practices/PracticesCatalogue';
import { callRpc } from '../providers/dataProvider';
import { tint, tokens } from '../theme';
import { OptionTile } from './OptionTiles';
import { ORG_LISTS, OptionBadge, OptionChip, useOrgList, type OrgListKey, type OrgOptionRecord, type OrgOptionView } from './orgLists';

// One of the organization's lists in Paramètres, for admins: rename, describe,
// pick an emoji and a colour, add, archive, delete what nothing uses, put the
// defaults back. The order is the one of the pickers, changed with the arrows.
// System values (the app relies on them) keep their name and stay offered.

/** Emojis for partners, clients, meetings and documents; any other can be typed or pasted. */
const EMOJIS = [
    '💰', '🏦', '💳', '📈', '💯', '🔎', '✅', '📋', '🧭', '💡', '🎓', '🤝', '👥', '🧑‍🌾', '🏭', '🥛',
    '🌾', '🐄', '🚜', '🛒', '🚚', '🏛️', '⚖️', '🔬', '🧪', '🌱', '🌳', '♻️', '⚡', '💧', '🌍', '📣',
    '🛡️', '🏷️', '📊', '📄', '📁', '🧾', '🏅', '📷', '🔑', '📝', '💬', '📌', '📅', '☎️', '💻', '🌴',
] as const;

/** How many rows use each value (one count per value and per table that uses the list). */
const useUsage = (list: OrgListKey, codes: string[]) =>
    useQuery({
        queryKey: ['org-list-usage', list, codes.join(',')],
        enabled: codes.length > 0,
        queryFn: async () => {
            const { usage } = ORG_LISTS[list];
            const counts = new Map<string, number[]>(codes.map((code) => [code, usage.map(() => 0)]));
            await Promise.all(
                codes.flatMap((code) =>
                    usage.map(async (use, index) => {
                        const base = supabase.from(use.table).select('id', { count: 'exact', head: true });
                        const { count, error } = await (use.array ? base.overlaps(use.column, [code]) : base.eq(use.column, code));
                        if (error) throw error;
                        counts.get(code)![index] = count ?? 0;
                    }),
                ),
            );
            return counts;
        },
    });

/** The palette of emojis, plus a field for any other. */
const EmojiInput = () => {
    const translate = useTranslate();
    const { field } = useInput({ source: 'emoji', validate: [required(), maxLength(16)] });
    const value = typeof field.value === 'string' ? field.value : '';
    const [color] = useWatch({ name: ['color'] });
    const tone = isHexColor(color) ? color : PRACTICE_PALETTE[0];
    return (
        <Box className="ra-input ra-input-emoji" data-label={translate('app.org_lists.emoji')} sx={{ mb: 2 }}>
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }} component="div">
                {translate('app.org_lists.emoji')}
            </Typography>
            <Box role="radiogroup" aria-label={translate('app.org_lists.emoji')} sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(38px, 1fr))', gap: 0.5, mt: 0.75 }}>
                {EMOJIS.map((emoji) => {
                    const on = value === emoji;
                    return (
                        <ButtonBase
                            key={emoji}
                            role="radio"
                            aria-checked={on}
                            aria-label={emoji}
                            onClick={() => field.onChange(emoji)}
                            sx={{
                                height: 38,
                                borderRadius: 2,
                                fontSize: 20,
                                border: `1.5px solid ${on ? tone : 'transparent'}`,
                                bgcolor: on ? tint(tone, 14, tokens.paper) : 'transparent',
                                '&:hover': { bgcolor: tint(tone, on ? 18 : 8, tokens.paper) },
                            }}
                        >
                            {emoji}
                        </ButtonBase>
                    );
                })}
            </Box>
            <TextField
                size="small"
                label={translate('app.org_lists.other_emoji')}
                value={value}
                onChange={(event) => field.onChange(event.target.value.trim())}
                error={!value}
                sx={{ mt: 1.25, width: 160 }}
                slotProps={{ htmlInput: { maxLength: 16 } }}
            />
        </Box>
    );
};

/** What the value will look like, as a tile and as a chip, while it is edited. */
const LivePreview = ({ system }: { system: boolean }) => {
    const translate = useTranslate();
    const [name, description, emoji, color] = useWatch({ name: ['name', 'description', 'emoji', 'color'] });
    const type: OrgOptionView = {
        code: 'preview',
        name: String(name ?? '').trim() || '…',
        description: description || null,
        emoji: emoji || '🏷️',
        color: isHexColor(color) ? color : PRACTICE_PALETTE[0],
        active: true,
        system,
    };
    return (
        <Box sx={{ p: 1.5, borderRadius: 2, bgcolor: tokens.surface, border: `1px solid ${tokens.divider}`, mb: 2 }}>
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, display: 'block', mb: 1 }}>
                {translate('app.org_lists.preview')}
            </Typography>
            <Stack direction={{ xs: 'column', sm: 'row' }} gap={1.5} alignItems={{ sm: 'center' }}>
                <Box sx={{ width: { xs: '100%', sm: 280 }, pointerEvents: 'none' }}>
                    <OptionTile type={type} on compact={false} onToggle={() => undefined} />
                </Box>
                <Box>
                    <OptionChip type={type} />
                </Box>
            </Stack>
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

const OptionDialog = ({ list, type, nextOrder, onClose }: { list: OrgListKey; type: OrgOptionRecord | null; nextOrder: number; onClose: () => void }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const { identity } = useGetIdentity();
    const [create] = useCreate();
    const [update] = useUpdate();
    const texts = ORG_LISTS[list].texts;
    const system = Boolean(type?.system);

    const handleSubmit = (values: Record<string, unknown>) =>
        new Promise<void>((resolve) => {
            const done = {
                onSuccess: () => {
                    notify(type ? 'ra.notification.updated' : 'ra.notification.created', { type: 'success', messageArgs: { smart_count: 1 } });
                    onClose();
                    resolve();
                },
                onError: (error: unknown) => {
                    notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });
                    resolve();
                },
            };
            const data = {
                // A system value keeps its name: it is not sent.
                ...(system ? {} : { name: String(values.name ?? '').trim(), active: values.active ?? true }),
                description: String(values.description ?? '').trim() || null,
                emoji: String(values.emoji ?? '').trim(),
                color: values.color,
            };
            if (type) update(list, { id: type.id, data, previousData: type }, { mutationMode: 'pessimistic', ...done });
            else create(list, { data: { ...data, organization_id: identity?.organizationId, sort_order: nextOrder } }, done);
        });

    return (
        <Dialog open onClose={onClose} fullWidth maxWidth="sm">
            <Form
                record={type ?? { emoji: '🏷️', color: PRACTICE_PALETTE[Math.floor(nextOrder / 10) % PRACTICE_PALETTE.length], active: true }}
                onSubmit={handleSubmit}
                resource={list}
            >
                <DialogTitle>{translate(type ? `${texts}.edit` : `${texts}.add`)}</DialogTitle>
                <DialogContent>
                    <LivePreview system={system} />
                    <TextInput
                        source="name"
                        label="app.org_lists.name"
                        validate={[required(), maxLength(80)]}
                        autoFocus={!type}
                        disabled={system}
                        helperText={system ? 'app.org_lists.name_locked' : false}
                    />
                    <TextInput source="description" label="app.org_lists.description" multiline minRows={2} validate={maxLength(1000)} helperText="app.org_lists.description_hint" />
                    <EmojiInput />
                    <ColorInput label="app.org_lists.color" />
                    {type && !system && <BooleanInput source="active" label="app.org_lists.offered" helperText={`${texts}.archived_hint`} sx={{ mt: 1 }} />}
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
    /** What the button does (its accessible name), when the tooltip says something else (why it is off). */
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

/** One of the organization's lists (settings). */
export const OrgListEditor = ({ list, icon }: { list: OrgListKey; icon: ReactNode }) => {
    const translate = useTranslate();
    const confirm = useConfirm();
    const notify = useNotify();
    const dataProvider = useDataProvider();
    const compact = useCompact();
    const { identity } = useGetIdentity();
    const config = ORG_LISTS[list];
    const texts = config.texts;
    const { types, isPending, refetch, view } = useOrgList(list);
    const { data: usage, refetch: refetchUsage } = useUsage(list, types.map((type) => type.code));
    const { canAccess: canEdit } = useCanAccess({ resource: list, action: 'edit' });
    const [editing, setEditing] = useState<OrgOptionRecord | null | undefined>(undefined);
    const [busy, setBusy] = useState(false);

    const run = async (work: () => Promise<unknown>) => {
        setBusy(true);
        try {
            await work();
        } catch (error) {
            notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });
        } finally {
            setBusy(false);
            refetch();
            refetchUsage();
        }
    };

    const toggleActive = (type: OrgOptionRecord) => run(() => dataProvider.update(list, { id: type.id, data: { active: !type.active }, previousData: type }));

    const remove = async (type: OrgOptionRecord) => {
        if (!(await confirm(translate(`${texts}.confirm_delete`, { name: view(type.code).name }), { confirm: 'ra.action.delete', danger: true }))) return;
        void run(() => dataProvider.delete(list, { id: type.id, previousData: type }));
    };

    /** Moves a value one place up or down; every order is rewritten 10, 20, 30… where it changed. */
    const move = (index: number, step: -1 | 1) => {
        const next = [...types];
        const [moved] = next.splice(index, 1);
        next.splice(index + step, 0, moved);
        void run(async () => {
            for (const [position, type] of next.entries()) {
                const order = (position + 1) * 10;
                if (type.sort_order !== order) await dataProvider.update(list, { id: type.id, data: { sort_order: order }, previousData: type });
            }
        });
    };

    const restore = async () => {
        if (!identity?.organizationId || !(await confirm(translate('app.org_lists.restore_confirm'), { confirm: 'app.org_lists.restore' }))) return;
        await run(async () => {
            const [rpc, args] = config.restore(String(identity.organizationId));
            const added = await callRpc<number>(rpc, args);
            notify(added > 0 ? 'app.org_lists.restored' : 'app.org_lists.nothing_to_restore', {
                type: added > 0 ? 'success' : 'info',
                messageArgs: { smart_count: added },
            });
        });
    };

    const nextOrder = Math.max(0, ...types.map((type) => type.sort_order)) + 10;
    const restoreButton = (
        <Button startIcon={<RestoreIcon />} color="inherit" onClick={restore} disabled={busy}>
            {translate('app.org_lists.restore')}
        </Button>
    );

    return (
        <SectionCard
            title={`${texts}.title`}
            icon={icon}
            subtitle={translate(`${texts}.subtitle`)}
            action={
                canEdit ? (
                    <Stack direction="row" gap={1}>
                        {!compact && restoreButton}
                        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setEditing(null)}>
                            {translate(`${texts}.add`)}
                        </Button>
                    </Stack>
                ) : null
            }
        >
            {!canEdit && (
                <Alert severity="info" sx={{ mb: 2 }}>
                    {translate('app.org_lists.read_only')}
                </Alert>
            )}
            {!isPending && types.length === 0 && (
                <Typography variant="body2" color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
                    {translate('app.org_lists.empty')}
                </Typography>
            )}
            <Stack divider={<Box sx={{ borderTop: `1px solid ${tokens.divider}` }} />}>
                {types.map((type, index) => {
                    const shown = view(type.code);
                    const counts = usage?.get(type.code) ?? [];
                    const used = counts.some((count) => count > 0);
                    const system = Boolean(type.system);
                    return (
                        <Stack key={type.id} direction="row" gap={1.5} alignItems="center" sx={{ py: 1.25, opacity: type.active ? 1 : 0.65 }} data-option={type.code}>
                            <OptionBadge type={shown} size={compact ? 36 : 42} />
                            <Box sx={{ flex: 1, minWidth: 0 }}>
                                <Stack direction="row" gap={0.75} alignItems="center" flexWrap="wrap">
                                    <Typography sx={{ fontWeight: 700 }}>{shown.name}</Typography>
                                    <Box aria-hidden sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: type.color, flexShrink: 0 }} />
                                    {system && (
                                        <Tooltip title={translate('app.org_lists.system_hint')}>
                                            <Chip size="small" variant="outlined" icon={<LockOutlinedIcon sx={{ fontSize: 14 }} />} label={translate('app.org_lists.system')} />
                                        </Tooltip>
                                    )}
                                    {!type.active && <Chip size="small" label={translate('app.org_lists.archived')} />}
                                </Stack>
                                {shown.description && (
                                    <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25, maxWidth: 760 }}>
                                        {shown.description}
                                    </Typography>
                                )}
                                {used && (
                                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25, fontWeight: 600 }}>
                                        {config.usage
                                            .map((use, at) => (counts[at] > 0 ? translate(`${texts}.${use.label}`, { smart_count: counts[at] }) : null))
                                            .filter(Boolean)
                                            .join(' · ')}
                                    </Typography>
                                )}
                            </Box>
                            {canEdit && (
                                <Stack direction="row" gap={0.25} sx={{ flexShrink: 0 }} justifyContent="flex-end">
                                    {!compact && (
                                        <>
                                            <RowAction title={translate('app.org_lists.move_up')} disabled={busy || index === 0} onClick={() => move(index, -1)}>
                                                <ArrowUpwardRoundedIcon fontSize="small" />
                                            </RowAction>
                                            <RowAction title={translate('app.org_lists.move_down')} disabled={busy || index === types.length - 1} onClick={() => move(index, 1)}>
                                                <ArrowDownwardRoundedIcon fontSize="small" />
                                            </RowAction>
                                        </>
                                    )}
                                    <RowAction title={translate(`${texts}.edit`)} onClick={() => setEditing(type)}>
                                        <EditOutlinedIcon fontSize="small" />
                                    </RowAction>
                                    <RowAction
                                        title={translate(system ? 'app.org_lists.system_hint' : type.active ? 'app.org_lists.archive' : 'app.org_lists.unarchive')}
                                        label={translate(type.active ? 'app.org_lists.archive' : 'app.org_lists.unarchive')}
                                        disabled={busy || system}
                                        onClick={() => toggleActive(type)}
                                    >
                                        {type.active ? <ArchiveOutlinedIcon fontSize="small" /> : <UnarchiveOutlinedIcon fontSize="small" />}
                                    </RowAction>
                                    <RowAction
                                        title={translate(system ? 'app.org_lists.system_hint' : used ? `${texts}.in_use` : 'ra.action.delete')}
                                        label={translate('ra.action.delete')}
                                        disabled={busy || used || system}
                                        onClick={() => remove(type)}
                                        danger
                                    >
                                        <DeleteOutlineIcon fontSize="small" />
                                    </RowAction>
                                </Stack>
                            )}
                        </Stack>
                    );
                })}
            </Stack>
            {canEdit && compact && <Box sx={{ mt: 1 }}>{restoreButton}</Box>}
            {editing !== undefined && (
                <OptionDialog
                    list={list}
                    type={editing}
                    nextOrder={nextOrder}
                    onClose={() => {
                        setEditing(undefined);
                        refetch();
                    }}
                />
            )}
        </SectionCard>
    );
};
