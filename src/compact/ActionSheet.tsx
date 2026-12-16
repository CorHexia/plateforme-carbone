import type { ReactNode } from 'react';
import { Divider, List, ListItemButton, ListItemIcon, ListItemText } from '@mui/material';
import { BottomSheet } from './BottomSheet';

export type SheetAction = {
    key: string;
    icon: ReactNode;
    label: string;
    secondary?: string;
    onClick: () => void;
    disabled?: boolean;
    danger?: boolean;
    dividerBefore?: boolean;
};

/** The phone's twin of an anchored menu: the same items, rows big enough for a thumb. */
export const ActionSheet = ({
    open,
    onClose,
    title,
    subtitle,
    actions,
}: {
    open: boolean;
    onClose: () => void;
    title?: ReactNode;
    subtitle?: ReactNode;
    actions: SheetAction[];
}) => (
    <BottomSheet open={open} onClose={onClose} title={title} subtitle={subtitle} disablePadding>
        <List disablePadding>
            {actions.map((action) => [
                action.dividerBefore ? <Divider key={`${action.key}-divider`} sx={{ my: 0.5 }} /> : null,
                <ListItemButton
                    key={action.key}
                    disabled={action.disabled}
                    onClick={() => {
                        onClose();
                        action.onClick();
                    }}
                    sx={{ minHeight: 52, px: 2.25, color: action.danger ? 'error.main' : undefined }}
                >
                    <ListItemIcon sx={{ minWidth: 40, color: action.danger ? 'error.main' : undefined }}>{action.icon}</ListItemIcon>
                    <ListItemText primary={action.label} secondary={action.secondary} slotProps={{ primary: { sx: { fontWeight: 600 } } }} />
                </ListItemButton>,
            ])}
        </List>
    </BottomSheet>
);
