import { useState } from 'react';
import { Chip, FormControlLabel, Stack, Switch } from '@mui/material';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import { useTranslate } from 'react-admin';

const storageKey = (kind: string) => `plateforme-carbone.add-another.${kind}`;

const read = (kind: string) => {
    try {
        return window.localStorage.getItem(storageKey(kind)) === '1';
    } catch {
        return false;
    }
};

/**
 * Whether an "add" dialog stays open for the next record once one is saved.
 * Remembered per kind of record on this device: someone entering a list keeps
 * it on, someone adding one record at a time never sees it again.
 */
export const useAddAnother = (kind: string) => {
    const [on, setOn] = useState(() => read(kind));
    const set = (value: boolean) => {
        setOn(value);
        try {
            window.localStorage.setItem(storageKey(kind), value ? '1' : '0');
        } catch {
            // Private browsing: the choice lasts as long as the page.
        }
    };
    return [on, set] as const;
};

/** The switch, at the left of the dialog's buttons. */
export const AddAnotherSwitch = ({ checked, onChange, label }: { checked: boolean; onChange: (on: boolean) => void; label: string }) => {
    const translate = useTranslate();
    return (
        <FormControlLabel
            control={<Switch size="small" checked={checked} onChange={(event) => onChange(event.target.checked)} />}
            label={translate(label)}
            slotProps={{ typography: { variant: 'body2', color: 'text.secondary' } }}
            sx={{ mr: 'auto', ml: 0, gap: 0.75 }}
        />
    );
};

/** What was saved since the dialog opened, so the user sees it went through. */
export const SavedChips = ({ labels }: { labels: string[] }) =>
    labels.length === 0 ? null : (
        <Stack direction="row" flexWrap="wrap" gap={0.75} sx={{ mb: 1.5 }} aria-live="polite">
            {labels.map((label, index) => (
                <Chip
                    key={`${label}-${index}`}
                    size="small"
                    color="success"
                    variant="outlined"
                    icon={<CheckRoundedIcon />}
                    label={label}
                    sx={{ fontWeight: 600, maxWidth: '100%' }}
                />
            ))}
        </Stack>
    );
