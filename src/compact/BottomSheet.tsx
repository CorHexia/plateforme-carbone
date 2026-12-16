import type { ReactNode } from 'react';
import { Box, SwipeableDrawer, Typography, type SxProps, type Theme } from '@mui/material';
import { tokens } from '../theme';

type BottomSheetProps = {
    open: boolean;
    onClose: () => void;
    title?: ReactNode;
    /** Under the title, smaller. */
    subtitle?: ReactNode;
    children: ReactNode;
    /** A row of buttons kept at the bottom. */
    actions?: ReactNode;
    /** No padding around the body, for lists that run edge to edge. */
    disablePadding?: boolean;
    sx?: SxProps<Theme>;
};

/** The phone's stand-in for menus, popovers and side panels: a sheet that slides up, swiped down to close. */
export const BottomSheet = ({ open, onClose, title, subtitle, children, actions, disablePadding, sx }: BottomSheetProps) => (
    <SwipeableDrawer
        anchor="bottom"
        open={open}
        onClose={onClose}
        onOpen={() => undefined}
        disableSwipeToOpen
        disableDiscovery
        slotProps={{
            paper: {
                sx: [
                    {
                        borderTopLeftRadius: 18,
                        borderTopRightRadius: 18,
                        maxHeight: '88dvh',
                        bgcolor: tokens.paper,
                        backgroundImage: 'none',
                        display: 'flex',
                        flexDirection: 'column',
                        pb: 'env(safe-area-inset-bottom)',
                    },
                    ...(Array.isArray(sx) ? sx : [sx]),
                ],
            },
        }}
    >
        <Box aria-hidden sx={{ width: 40, height: 4, borderRadius: 2, bgcolor: tokens.borderStrong, opacity: 0.6, mx: 'auto', mt: 1, mb: 1, flexShrink: 0 }} />
        {title && (
            <Box sx={{ px: 2.25, pb: 1, flexShrink: 0 }}>
                <Typography component="h2" sx={{ fontSize: 17, fontWeight: 700, lineHeight: 1.3 }}>
                    {title}
                </Typography>
                {subtitle && (
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
                        {subtitle}
                    </Typography>
                )}
            </Box>
        )}
        <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain', px: disablePadding ? 0 : 2.25, pb: disablePadding ? 1 : 2 }}>
            {children}
        </Box>
        {actions && (
            <Box sx={{ flexShrink: 0, display: 'flex', gap: 1, justifyContent: 'flex-end', px: 2.25, py: 1.5, borderTop: `1px solid ${tokens.divider}` }}>
                {actions}
            </Box>
        )}
    </SwipeableDrawer>
);
