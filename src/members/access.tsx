import { useState } from 'react';
import { Alert, Box, Button, FormControl, FormControlLabel, FormLabel, Radio, RadioGroup, Stack, Typography } from '@mui/material';
import ForwardToInboxOutlinedIcon from '@mui/icons-material/ForwardToInboxOutlined';
import { useNotify, useTranslate } from 'react-admin';
import { passwordEmailErrorKey, sendPasswordEmail } from '../auth/passwordEmail';

/** How a new person gets in: an invitation by e-mail (the usual way), or a temporary password to pass on. */
export type Access = 'email' | 'temporary';

/** What adding someone came to: an e-mail left, one did not, a temporary password to pass on, or the account already existed. */
export type Added =
    | { kind: 'invited'; email: string }
    | { kind: 'not_sent'; email: string; reason: string }
    | { kind: 'temporary'; email: string; password: string }
    | { kind: 'existing'; email: string };

/**
 * After add_member: when the account still needs a password and none was given,
 * the e-mail is asked for now. A refusal to send does not undo the account.
 */
export const afterAdding = async (
    outcome: { created?: boolean; needs_password?: boolean },
    email: string,
    password: string | null,
    translate: (key: string) => string,
): Promise<Added> => {
    if (password !== null) return outcome.created ? { kind: 'temporary', email, password } : { kind: 'existing', email };
    if (!outcome.needs_password) return { kind: 'existing', email };
    try {
        await sendPasswordEmail(email);
        return { kind: 'invited', email };
    } catch (error) {
        const key = passwordEmailErrorKey(error);
        return { kind: 'not_sent', email, reason: key ? translate(key) : error instanceof Error ? error.message : '' };
    }
};

/** The two ways in, as two radio lines with a word on each. */
export const AccessChoice = ({ value, onChange, disabled }: { value: Access; onChange: (value: Access) => void; disabled?: boolean }) => {
    const translate = useTranslate();
    const option = (access: Access) => (
        <FormControlLabel
            value={access}
            control={<Radio size="small" />}
            disabled={disabled}
            sx={{ alignItems: 'flex-start', mr: 0, '& .MuiRadio-root': { mt: 0.25 } }}
            label={
                <Stack sx={{ py: 0.75 }}>
                    <Typography variant="body2" fontWeight={600}>
                        {translate(`app.members.access_${access}`)}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                        {translate(`app.members.access_${access}_hint`)}
                    </Typography>
                </Stack>
            }
        />
    );
    return (
        <FormControl sx={{ mt: 0.5, mb: 1 }}>
            <FormLabel sx={{ fontSize: 13, fontWeight: 600, mb: 0.25 }}>{translate('app.members.access_label')}</FormLabel>
            <RadioGroup value={value} onChange={(event) => onChange(event.target.value as Access)}>
                {option('email')}
                {option('temporary')}
            </RadioGroup>
        </FormControl>
    );
};

/** The e-mail that left (with a way to send it again), or the one that did not. */
export const InvitationResult = ({ added }: { added: Extract<Added, { kind: 'invited' | 'not_sent' }> }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const [sending, setSending] = useState(false);
    const [failure, setFailure] = useState<string | null>(added.kind === 'not_sent' ? added.reason : null);
    const [sent, setSent] = useState(added.kind === 'invited');

    const resend = async () => {
        setSending(true);
        try {
            await sendPasswordEmail(added.email);
            setSent(true);
            setFailure(null);
            notify('app.members.invite_resent', { type: 'success', messageArgs: { email: added.email } });
        } catch (error) {
            const key = passwordEmailErrorKey(error);
            setFailure(key ? translate(key) : error instanceof Error ? error.message : '');
        } finally {
            setSending(false);
        }
    };

    return (
        <Stack gap={1.5}>
            {sent ? (
                <Alert severity="success" icon={<ForwardToInboxOutlinedIcon fontSize="inherit" />}>
                    {translate('app.members.invited_body', { email: added.email })}
                </Alert>
            ) : (
                <Alert severity="warning">{translate('app.members.invite_failed_body', { email: added.email })}</Alert>
            )}
            {/* Always there, so the panel keeps its height whether or not a resend was refused. */}
            <Typography variant="caption" color={failure ? 'error' : 'text.secondary'} sx={{ minHeight: 20 }}>
                {failure ?? translate('app.members.invite_resend_hint')}
            </Typography>
            <Box>
                <Button variant="outlined" size="small" onClick={resend} disabled={sending} startIcon={<ForwardToInboxOutlinedIcon />}>
                    {translate('app.members.invite_resend')}
                </Button>
            </Box>
        </Stack>
    );
};
