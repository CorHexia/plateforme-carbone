import { Chip } from '@mui/material';
import GroupsRoundedIcon from '@mui/icons-material/GroupsRounded';
import LockRoundedIcon from '@mui/icons-material/LockRounded';
import { useTranslate } from 'react-admin';

/** Who can see a template: the team, or its author alone. */
export const SharingChip = ({ shared }: { shared: boolean }) => {
    const translate = useTranslate();
    return (
        <Chip
            size="small"
            variant="outlined"
            icon={shared ? <GroupsRoundedIcon /> : <LockRoundedIcon />}
            label={translate(shared ? 'app.exports.shared' : 'app.exports.personal')}
            sx={{ fontWeight: 600, maxWidth: '100%' }}
        />
    );
};
