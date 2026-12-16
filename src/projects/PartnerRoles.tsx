import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Box, Button, CircularProgress, Stack, Typography, type SxProps, type Theme } from '@mui/material';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import { useDataProvider, useNotify, useTranslate, type Identifier } from 'react-admin';
import { ToggleChip } from '../common/FilterBar';
import { PartnerTypeChips, usePartnerTypes } from '../partnerTypes/partnerTypes';

// What a partner does in a project (project_partners.roles): any of the
// organization's partner types (Paramètres > Types de partenaire), several at
// once, or none at all ("no specific role").

/** A project_partners row's roles: its codes, once each. */
export const rolesOf = (row: { roles?: readonly string[] | null } | null | undefined): string[] => [...new Set(row?.roles ?? [])];

type PickerProps = {
    value: string[];
    onChange: (roles: string[]) => void;
    /** Shown after the title, e.g. whether the change is saved. */
    status?: ReactNode;
    sx?: SxProps<Theme>;
};

/** Every role offered as a chip of its colour to tick, several at once; all of them, or none, in one click. */
export const RolePicker = ({ value, onChange, status, sx }: PickerProps) => {
    const translate = useTranslate();
    const { offered, order, view } = usePartnerTypes();
    const picked = new Set(value);
    const offeredCodes = offered.map((type) => type.code);
    // The roles offered, then those the partner holds that are no longer offered (archived).
    const shown = [...offeredCodes, ...order(value).filter((code) => !offeredCodes.includes(code))];
    const toggle = (code: string) => onChange(order(picked.has(code) ? value.filter((item) => item !== code) : [...value, code]));

    return (
        <Box role="group" aria-label={translate('app.projects.roles')} sx={sx}>
            <Stack direction="row" alignItems="center" gap={1} sx={{ mb: 0.75 }}>
                <Typography variant="caption" sx={{ fontWeight: 700, color: 'text.secondary' }}>
                    {translate('app.projects.roles')}
                    {value.length === 0 && <Box component="span" sx={{ fontWeight: 400 }}>{` · ${translate('app.projects.no_role')}`}</Box>}
                </Typography>
                <Box aria-live="polite" sx={{ display: 'inline-flex', alignItems: 'center' }}>
                    {status}
                </Box>
                <Box sx={{ flex: 1 }} />
                <Button
                    size="small"
                    onClick={() => onChange(order([...value, ...offeredCodes]))}
                    disabled={offeredCodes.every((code) => picked.has(code))}
                    sx={{ minWidth: 0, py: 0 }}
                >
                    {translate('app.projects.roles_all')}
                </Button>
                <Button size="small" onClick={() => onChange([])} disabled={value.length === 0} sx={{ minWidth: 0, py: 0 }}>
                    {translate('app.projects.roles_none')}
                </Button>
            </Stack>
            <Stack direction="row" flexWrap="wrap" gap={0.75}>
                {shown.map((code) => {
                    const type = view(code);
                    return <ToggleChip key={code} label={`${type.emoji} ${type.name}`} color={type.color} dot={false} on={picked.has(code)} onClick={() => toggle(code)} />;
                })}
            </Stack>
        </Box>
    );
};

type PartnerLink = { id: Identifier; roles?: readonly string[] | null };

/**
 * The roles of a partner already in the project, saved as they are ticked.
 * Quick clicks are folded together: one request at a time, the last state wins.
 */
export const SavedRolePicker = ({ row, sx }: { row: PartnerLink; sx?: SxProps<Theme> }) => {
    const translate = useTranslate();
    const dataProvider = useDataProvider();
    const notify = useNotify();
    const storedKey = rolesOf(row).join(',');
    const [roles, setRoles] = useState(() => rolesOf(row));
    const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle');
    // What the database holds, as far as this page knows; the provider only sends what differs from it.
    const saved = useRef(roles);
    const queued = useRef<string[] | null>(null);
    const busy = useRef(false);

    // The row was read again (another tab, a refresh): follow it, unless a change is on its way.
    useEffect(() => {
        if (busy.current) return;
        const stored = storedKey ? storedKey.split(',') : [];
        saved.current = stored;
        setRoles(stored);
    }, [storedKey]);

    useEffect(() => {
        if (state !== 'saved') return;
        const timer = window.setTimeout(() => setState('idle'), 2000);
        return () => window.clearTimeout(timer);
    }, [state]);

    const flush = async () => {
        if (busy.current) return;
        busy.current = true;
        setState('saving');
        try {
            while (queued.current) {
                const next = queued.current;
                queued.current = null;
                await dataProvider.update('project_partners', { id: row.id, data: { roles: next }, previousData: { ...row, roles: saved.current } });
                saved.current = next;
            }
            setState('saved');
        } catch (error) {
            queued.current = null;
            setRoles(saved.current);
            setState('idle');
            notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });
        } finally {
            busy.current = false;
        }
    };

    return (
        <RolePicker
            value={roles}
            onChange={(next) => {
                setRoles(next);
                queued.current = next;
                void flush();
            }}
            status={
                state === 'saving' ? (
                    <CircularProgress size={12} aria-label={translate('app.projects.roles_saving')} />
                ) : state === 'saved' ? (
                    <Typography variant="caption" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25, color: 'success.main', fontWeight: 600 }}>
                        <CheckRoundedIcon sx={{ fontSize: 14 }} />
                        {translate('app.projects.roles_saved')}
                    </Typography>
                ) : null
            }
            sx={sx}
        />
    );
};

/** The roles, read-only, in the list's order. */
export const RoleChips = ({ roles }: { roles: readonly string[] | null | undefined }) => {
    const translate = useTranslate();
    return <PartnerTypeChips codes={roles} empty={translate('app.projects.no_role')} />;
};
