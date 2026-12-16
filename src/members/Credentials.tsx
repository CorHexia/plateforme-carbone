import { useState } from 'react';
import { Alert, Box, Button, Stack, Typography } from '@mui/material';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import { useTranslate } from 'react-admin';
import { useTemporaryPasswordLife } from './temporaryPassword';

/** What to send a colleague: the app's address, their e-mail and the temporary password. */
export const Credentials = ({ email, password }: { email: string; password: string }) => {
    const translate = useTranslate();
    const life = useTemporaryPasswordLife();
    const [copied, setCopied] = useState(false);
    const address = window.location.origin;
    const text = [
        `${translate('app.members.credentials_address')} ${address}`,
        `${translate('app.members.credentials_email')} ${email}`,
        `${translate('app.members.credentials_password')} ${password}`,
    ].join('\n');

    const copy = async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
    };

    return (
        <Stack gap={1.5}>
            <Box
                component="pre"
                sx={{ m: 0, p: 2, borderRadius: 1, bgcolor: 'background.default', fontFamily: 'ui-monospace, monospace', fontSize: 14, whiteSpace: 'pre-wrap' }}
            >
                {text}
            </Box>
            <Box>
                <Button startIcon={<ContentCopyIcon />} onClick={copy} variant="outlined" size="small">
                    {translate(copied ? 'app.members.copied' : 'app.members.copy')}
                </Button>
            </Box>
            <Alert severity="info">
                <Typography variant="body2">
                    {translate('app.members.must_change_note')} {life}
                </Typography>
            </Alert>
        </Stack>
    );
};
