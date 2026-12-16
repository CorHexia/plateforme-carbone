import { Button, Snackbar } from '@mui/material';
import SmartphoneRoundedIcon from '@mui/icons-material/SmartphoneRounded';
import { useTranslate } from 'react-admin';
import { useForcedDesktopOnPhone, useLayoutMode } from './useCompact';

/**
 * The way back to the phone layout. Without it the "computer layout" switch
 * would be a one-way door on a phone: the bottom bar and its "Plus" sheet,
 * which hold the switch, are gone.
 */
export const MobileLayoutBanner = () => {
    const translate = useTranslate();
    const forced = useForcedDesktopOnPhone();
    const { setMode } = useLayoutMode();
    if (!forced) return null;
    return (
        <Snackbar open anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }} sx={{ zIndex: 1250, '@media print': { display: 'none' } }}>
            <Button
                variant="contained"
                size="small"
                startIcon={<SmartphoneRoundedIcon />}
                onClick={() => setMode('auto')}
                sx={{ borderRadius: 999, boxShadow: 4, opacity: 0.94 }}
            >
                {translate('app.compact.back_to_mobile')}
            </Button>
        </Snackbar>
    );
};
