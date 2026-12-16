import { useState } from 'react';
import { Box, Button, ButtonBase, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Radio, Stack, Typography } from '@mui/material';
import AutorenewRoundedIcon from '@mui/icons-material/AutorenewRounded';
import { useGetIdentity, useGetOne, useNotify, usePermissions, useTranslate, useUpdate, type RaRecord } from 'react-admin';
import { tint, tokens } from '../theme';

export type SharingDefault = 'none' | 'all';
export const SHARING_DEFAULTS: SharingDefault[] = ['none', 'all'];

type Organization = RaRecord & { document_sharing?: SharingDefault };

/**
 * What happens to a new document (organizations.document_sharing): shared
 * with no partner until someone shares it, or at once with every partner of
 * its projects. Admins change it.
 */
export const useSharingDefault = () => {
    const notify = useNotify();
    const { identity } = useGetIdentity();
    const { permissions } = usePermissions<string[]>();
    const organizationId = identity?.organizationId ? String(identity.organizationId) : '';
    const { data, isPending } = useGetOne<Organization>('organizations', { id: organizationId }, { enabled: Boolean(organizationId) });
    const [update, { isPending: saving }] = useUpdate<Organization>();
    const value: SharingDefault = data?.document_sharing === 'all' ? 'all' : 'none';
    const canChange = Array.isArray(permissions) && permissions.includes('members.manage');
    const change = (next: SharingDefault, onDone?: () => void) =>
        update(
            'organizations',
            { id: organizationId, data: { document_sharing: next }, previousData: data },
            {
                mutationMode: 'pessimistic',
                onSuccess: () => {
                    notify(`app.sharing.default_saved.${next}`, { type: 'success' });
                    onDone?.();
                },
                onError: (error) => notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' }),
            },
        );
    return { value, isPending: Boolean(organizationId) && isPending, canChange, change, saving };
};

/** The two choices, as cards to pick from. */
export const SharingDefaultChoice = ({ value, onChange, disabled }: { value: SharingDefault; onChange: (value: SharingDefault) => void; disabled?: boolean }) => {
    const translate = useTranslate();
    return (
        <Stack gap={1.25} role="radiogroup" aria-label={translate('app.sharing.default_title')}>
            {SHARING_DEFAULTS.map((option) => {
                const on = value === option;
                return (
                    <ButtonBase
                        key={option}
                        role="radio"
                        aria-checked={on}
                        disabled={disabled}
                        onClick={() => onChange(option)}
                        sx={{
                            justifyContent: 'flex-start',
                            alignItems: 'flex-start',
                            gap: 1,
                            p: 1.5,
                            pr: 2,
                            borderRadius: '12px',
                            textAlign: 'left',
                            border: '1.5px solid',
                            borderColor: on ? 'primary.main' : tokens.divider,
                            bgcolor: on ? tint(tokens.primary, 8, tokens.paper) : 'background.paper',
                            opacity: disabled && !on ? 0.6 : 1,
                        }}
                    >
                        <Radio checked={on} size="small" tabIndex={-1} sx={{ p: 0.25, mt: '1px' }} disabled={disabled} />
                        <Box sx={{ minWidth: 0 }}>
                            <Typography variant="body2" sx={{ fontWeight: 700 }}>
                                {translate(`app.sharing.default_option.${option}`)}
                            </Typography>
                            <Typography variant="caption" color="text.secondary" component="p">
                                {translate(`app.sharing.default_option_hint.${option}`)}
                            </Typography>
                        </Box>
                    </ButtonBase>
                );
            })}
            <Typography variant="caption" color="text.secondary">
                {translate('app.sharing.default_scope')}
            </Typography>
        </Stack>
    );
};

/** The default, in one line under a sharing list, with the way to change it (admins). */
export const SharingDefaultLine = () => {
    const translate = useTranslate();
    const { value, isPending, canChange, change, saving } = useSharingDefault();
    const [open, setOpen] = useState(false);
    const [picked, setPicked] = useState<SharingDefault>(value);
    if (isPending) return null;
    return (
        <>
            <Stack direction="row" gap={1} alignItems="center" sx={{ p: 1.25, borderRadius: '10px', bgcolor: tokens.surface, mt: 1.5 }}>
                <AutorenewRoundedIcon sx={{ fontSize: 18, color: 'text.secondary', flexShrink: 0 }} />
                <Typography variant="caption" sx={{ flex: 1, minWidth: 0, fontSize: 12.5 }}>
                    {translate(`app.sharing.default_now.${value}`)}
                </Typography>
                {canChange && (
                    <Button
                        size="small"
                        onClick={() => {
                            setPicked(value);
                            setOpen(true);
                        }}
                        sx={{ flexShrink: 0 }}
                    >
                        {translate('app.sharing.default_change')}
                    </Button>
                )}
            </Stack>
            {open && (
                <Dialog open onClose={saving ? undefined : () => setOpen(false)} fullWidth maxWidth="sm">
                    <DialogTitle>
                        {translate('app.sharing.default_title')}
                        <Typography variant="body2" color="text.secondary" component="p" sx={{ mt: 0.5 }}>
                            {translate('app.sharing.default_intro')}
                        </Typography>
                    </DialogTitle>
                    <DialogContent>
                        <SharingDefaultChoice value={picked} onChange={setPicked} disabled={saving} />
                    </DialogContent>
                    <DialogActions sx={{ px: 3, pb: 2 }}>
                        <Button onClick={() => setOpen(false)} color="inherit" disabled={saving}>
                            {translate('ra.action.cancel')}
                        </Button>
                        <Button
                            variant="contained"
                            disabled={saving || picked === value}
                            onClick={() => change(picked, () => setOpen(false))}
                            startIcon={saving ? <CircularProgress size={16} color="inherit" /> : undefined}
                        >
                            {translate('ra.action.save')}
                        </Button>
                    </DialogActions>
                </Dialog>
            )}
        </>
    );
};

/** The setting's card on the Paramètres page. */
export const SharingDefaultCard = () => {
    const translate = useTranslate();
    const { value, isPending, canChange, change, saving } = useSharingDefault();
    return (
        <Box sx={{ p: 2.5, borderRadius: '16px', border: `1px solid ${tokens.divider}`, bgcolor: 'background.paper', maxWidth: 760 }}>
            <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 700 }}>
                {translate('app.sharing.default_title')}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                {translate('app.sharing.default_intro')}
            </Typography>
            {isPending ? <CircularProgress size={22} /> : <SharingDefaultChoice value={value} onChange={(next) => next !== value && change(next)} disabled={!canChange || saving} />}
        </Box>
    );
};
