import type { ReactNode } from 'react';
import { Box, Typography } from '@mui/material';
import { useTranslate } from 'react-admin';

export const Section = ({ title }: { title: string }) => {
    const translate = useTranslate();
    return (
        <Typography
            variant="overline"
            component="h3"
            color="text.secondary"
            sx={{ display: 'block', width: '100%', mt: 2, mb: 0.5, lineHeight: 1.6 }}
        >
            {translate(title)}
        </Typography>
    );
};

/** Two inputs side by side on wide screens, stacked on phones. */
export const Row = ({ children }: { children: ReactNode }) => (
    <Box
        sx={{
            display: 'grid',
            gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'minmax(0, 1fr) minmax(0, 1fr)' },
            columnGap: 2,
            width: '100%',
        }}
    >
        {children}
    </Box>
);
