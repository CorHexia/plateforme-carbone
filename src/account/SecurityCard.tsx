import { useEffect, useState } from 'react';
import { Box, Button, CircularProgress, Stack, Typography } from '@mui/material';
import DevicesOtherOutlinedIcon from '@mui/icons-material/DevicesOtherOutlined';
import VerifiedUserOutlinedIcon from '@mui/icons-material/VerifiedUserOutlined';
import { useLocaleState, useNotify, useTranslate } from 'react-admin';
import { useSecondFactorRequired } from '../auth/useSecondFactorRequired';
import { SectionCard } from '../common/SectionCard';
import { formatDate } from '../lib/format';
import { supabase } from '../lib/supabase';

/**
 * Paramètres > Mon compte: the authenticator app the account uses (required for
 * everyone when the organization turns the second factor on) and the other devices signed out.
 * A new phone is not set up from here: an admin of the organization or the
 * operators' console removes the old authenticator, and the person sets up the
 * new one at the next sign-in.
 */
export const SecurityCard = () => {
    const translate = useTranslate();
    const notify = useNotify();
    const [locale] = useLocaleState();
    // false when the organization does not require it: the sign-in asks for no code.
    const required = useSecondFactorRequired();
    const paused = required === false;
    // undefined while loading, null when the account has none (it then sets one up at its next sign-in).
    const [since, setSince] = useState<string | null | undefined>(undefined);
    const [signingOut, setSigningOut] = useState(false);

    useEffect(() => {
        void supabase.auth.mfa.listFactors().then(({ data }) => setSince(data?.totp[0]?.created_at ?? null));
    }, []);

    const signOutOthers = async () => {
        setSigningOut(true);
        // This device stays signed in; the database refuses the others' tokens at once.
        const { error } = await supabase.auth.signOut({ scope: 'others' });
        setSigningOut(false);
        notify(error ? error.message : 'app.mfa.signed_out_others', { type: error ? 'error' : 'success' });
    };

    return (
        <SectionCard
            title="app.mfa.card_title"
            icon={
                <Box sx={{ display: 'flex', color: 'text.secondary' }}>
                    <VerifiedUserOutlinedIcon />
                </Box>
            }
            subtitle={translate(paused ? 'app.mfa.card_paused' : 'app.mfa.card_hint')}
        >
            <Stack gap={1.75}>
                {since === undefined || required === undefined ? (
                    <CircularProgress size={20} />
                ) : (
                    <Typography variant="body2">
                        {since
                            ? translate(paused ? 'app.mfa.card_on_paused' : 'app.mfa.card_on', { date: formatDate(since, locale, { dateStyle: 'long' }) })
                            : translate(paused ? 'app.mfa.card_off_paused' : 'app.mfa.card_off')}
                    </Typography>
                )}
                <Stack direction="row" gap={1} flexWrap="wrap">
                    <Button color="inherit" startIcon={<DevicesOtherOutlinedIcon />} onClick={signOutOthers} disabled={signingOut}>
                        {translate('app.mfa.sign_out_others')}
                    </Button>
                </Stack>
                {!paused && (
                    <Typography variant="caption" color="text.secondary">
                        {translate('app.mfa.lost_phone')}
                    </Typography>
                )}
            </Stack>
        </SectionCard>
    );
};
