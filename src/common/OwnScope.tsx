import type { ReactNode } from 'react';
import { Box, Typography } from '@mui/material';
import { usePermissions } from 'react-admin';
import { COMPACT_SEL } from '../compact/compactSx';
import { ProducersIcon } from '../icons';
import { tint, tokens } from '../theme';

/**
 * Whether the reader sees only the producers they follow (an advisor: those
 * assigned to them, and those they added), not every producer of the
 * organization. The database decides what they read (public.producers'
 * policies); this only tells the pages that add things up, so they can say
 * whose totals they show.
 */
export const useOwnProducersOnly = () => {
    const { permissions } = usePermissions<string[]>();
    return Array.isArray(permissions) && permissions.length > 0 && !permissions.includes('producers.read_all');
};

/**
 * Said at the top of a page of totals read by someone who follows some of the
 * producers only: these are their producers' figures, not the program's.
 */
export const OwnScopeNote = ({ title, children }: { title: string; children: ReactNode }) => (
    <Box
        role="note"
        className="own-scope-note"
        sx={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 1.25,
            mb: 2.5,
            px: 1.75,
            py: 1.25,
            borderRadius: '14px',
            border: `1px solid ${tint(tokens.primary, 30, tokens.paper)}`,
            bgcolor: tint(tokens.primary, 7, tokens.paper),
            [COMPACT_SEL]: { mb: 1.5, px: 1.5 },
        }}
    >
        <Box sx={{ display: 'flex', flexShrink: 0, pt: '1px' }} aria-hidden>
            <ProducersIcon size={20} />
        </Box>
        <Typography variant="body2" component="p" sx={{ minWidth: 0, m: 0 }}>
            <Box component="span" sx={{ fontWeight: 700 }}>
                {title}
            </Box>{' '}
            <Box component="span" sx={{ color: 'text.secondary' }}>
                {children}
            </Box>
        </Typography>
    </Box>
);
