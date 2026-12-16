import { Box, Button } from '@mui/material';
import { SaveButton, useTranslate } from 'react-admin';
import { useNavigate } from 'react-router-dom';
import { tint, tokens } from '../theme';
import { FormErrorSummary } from './Form';

/** The bottom bar of a creation page: what is left to fix (after a refused save), back, and save. */
export const FormFooter = ({ saveLabel }: { saveLabel?: string }) => {
    const translate = useTranslate();
    const navigate = useNavigate();
    return (
        <Box
            sx={{
                position: 'sticky',
                // Above the phone's bottom bar (--app-bottom-nav-h is unset elsewhere).
                bottom: 'calc(var(--app-bottom-nav-h, 0px) + env(safe-area-inset-bottom, 0px))',
                zIndex: 5,
                mt: 2.5,
                py: 1.5,
                px: 2,
                display: 'flex',
                justifyContent: 'flex-end',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 1.5,
                bgcolor: tint(tokens.background, 92),
                backdropFilter: 'blur(6px)',
                borderTop: 1,
                borderColor: 'divider',
            }}
        >
            <FormErrorSummary />
            <Button color="inherit" onClick={() => navigate(-1)}>
                {translate('ra.action.cancel')}
            </Button>
            <SaveButton label={saveLabel} sx={{ px: 3 }} />
        </Box>
    );
};
