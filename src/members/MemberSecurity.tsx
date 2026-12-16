import { useState, type MouseEvent } from 'react';
import { Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';
import PhonelinkEraseOutlinedIcon from '@mui/icons-material/PhonelinkEraseOutlined';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useGetIdentity, useLocaleState, useNotify, useRecordContext, useTranslate } from 'react-admin';
import { useSecondFactorRequired } from '../auth/useSecondFactorRequired';
import { formatDate, formatDateTime } from '../lib/format';
import { callRpc } from '../providers/dataProvider';
import type { MemberRecord } from './types';

type MemberSecurityRow = { user_id: string; mfa_enabled: boolean; mfa_enabled_at: string | null; last_sign_in_at: string | null };

/** Who has set up an authenticator, for the organization's admins (public.member_security). */
const useMemberSecurity = (organizationId?: string) =>
    useQuery({
        queryKey: ['member_security', organizationId],
        queryFn: async () => {
            const rows = await callRpc<MemberSecurityRow[]>('member_security', { p_organization_id: organizationId });
            return new Map(rows.map((row) => [row.user_id, row]));
        },
        enabled: Boolean(organizationId),
    });

const useSecurityOf = (member?: MemberRecord) => useMemberSecurity(member?.organization_id).data?.get(member?.user_id ?? '');

/** Why an account has no authenticator yet: asked at the next sign-in, or once the organization requires it. */
const useMfaOffHint = () => (useSecondFactorRequired() === false ? 'app.members.mfa_paused_hint' : 'app.members.mfa_off_hint');

/** "Activée" or "À configurer" (asked at the next sign-in). */
export const MfaChip = ({ member }: { member: MemberRecord }) => {
    const translate = useTranslate();
    const security = useSecurityOf(member);
    const offHint = useMfaOffHint();
    if (!security) return null;
    return (
        <Chip
            size="small"
            variant="outlined"
            color={security.mfa_enabled ? 'success' : 'default'}
            label={translate(security.mfa_enabled ? 'app.members.mfa_on' : 'app.members.mfa_off')}
            title={security.mfa_enabled ? undefined : translate(offHint)}
        />
    );
};

/**
 * Removes a member's authenticator (a lost or replaced phone) and signs them out
 * everywhere; at their next sign-in they set up a new one. Not for one's own
 * account (the operators' console does that), nor before the member has one.
 */
export const ResetMfaButton = () => {
    const member = useRecordContext<MemberRecord>();
    const translate = useTranslate();
    const notify = useNotify();
    const queryClient = useQueryClient();
    const { identity } = useGetIdentity();
    const security = useSecurityOf(member);
    const [open, setOpen] = useState(false);
    const [saving, setSaving] = useState(false);

    if (!member || !security?.mfa_enabled || member.user_id === identity?.id) return null;
    const email = member.profile?.email ?? '';

    const start = (event: MouseEvent) => {
        event.stopPropagation();
        setOpen(true);
    };

    const confirm = async () => {
        setSaving(true);
        try {
            await callRpc('reset_member_mfa', { p_organization_id: member.organization_id, p_user_id: member.user_id });
            await queryClient.invalidateQueries({ queryKey: ['member_security', member.organization_id] });
            notify('app.members.mfa_reset_done', { type: 'success', messageArgs: { email } });
            setOpen(false);
        } catch (error) {
            notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });
        } finally {
            setSaving(false);
        }
    };

    return (
        <>
            <Button size="small" startIcon={<PhonelinkEraseOutlinedIcon />} onClick={start} sx={{ whiteSpace: 'nowrap' }}>
                {translate('app.members.mfa_reset')}
            </Button>
            <Dialog open={open} onClose={() => setOpen(false)} onClick={(event) => event.stopPropagation()} fullWidth maxWidth="sm">
                <DialogTitle>{translate('app.members.mfa_reset_title', { email })}</DialogTitle>
                <DialogContent>
                    <Typography variant="body2">{translate('app.members.mfa_reset_body')}</Typography>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setOpen(false)} disabled={saving}>
                        {translate('ra.action.cancel')}
                    </Button>
                    <Button variant="contained" color="warning" onClick={confirm} disabled={saving}>
                        {translate('app.members.mfa_reset')}
                    </Button>
                </DialogActions>
            </Dialog>
        </>
    );
};

/** On the member's page: their authenticator, their last sign-in, and the reset. */
export const MemberSecuritySection = () => {
    const member = useRecordContext<MemberRecord>();
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const security = useSecurityOf(member);
    const offHint = useMfaOffHint();
    if (!member || !security) return null;
    return (
        <Box sx={{ mb: 2.5 }}>
            <Typography variant="subtitle2" sx={{ mb: 0.75 }}>
                {translate('app.members.mfa')}
            </Typography>
            <Stack direction="row" alignItems="center" gap={1.5} flexWrap="wrap">
                <MfaChip member={member} />
                <Typography variant="body2" color="text.secondary">
                    {security.mfa_enabled && security.mfa_enabled_at
                        ? translate('app.members.mfa_since', { date: formatDate(security.mfa_enabled_at, locale, { dateStyle: 'long' }) })
                        : translate(offHint)}
                </Typography>
                <ResetMfaButton />
            </Stack>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75 }}>
                {security.last_sign_in_at
                    ? translate('app.members.last_sign_in', { date: formatDateTime(security.last_sign_in_at, locale) })
                    : translate('app.members.never_signed_in')}
            </Typography>
        </Box>
    );
};
