import type { ReactNode } from 'react';
import { Box, Card, Stack, Typography, type SxProps, type Theme } from '@mui/material';
import { useTranslate } from 'react-admin';
import { useCompact } from '../compact/useCompact';
import { tokens } from '../theme';

type SectionCardProps = {
    /** i18n key or text. */
    title?: ReactNode;
    icon?: ReactNode;
    /** Top-right: a pencil, a "see all" link… */
    action?: ReactNode;
    subtitle?: ReactNode;
    children?: ReactNode;
    highlighted?: boolean;
    sx?: SxProps<Theme>;
    contentSx?: SxProps<Theme>;
};

export const IconTile = ({ children, size = 36 }: { children: ReactNode; size?: number }) => (
    <Box
        aria-hidden
        sx={{
            width: size,
            height: size,
            flexShrink: 0,
            display: 'grid',
            placeItems: 'center',
            borderRadius: '11px',
            bgcolor: tokens.surface,
            border: `1px solid ${tokens.divider}`,
        }}
    >
        {children}
    </Box>
);

/** A card with an icon, a title and an optional action in its header. */
export const SectionCard = ({ title, icon, action, subtitle, children, highlighted, sx, contentSx }: SectionCardProps) => {
    const translate = useTranslate();
    const compact = useCompact();
    return (
        <Card
            sx={[
                { overflow: 'visible', minWidth: 0 },
                highlighted ? (theme) => ({ borderColor: theme.palette.primary.main, boxShadow: `0 0 0 3px ${theme.palette.primary.main}1f` }) : {},
                ...(Array.isArray(sx) ? sx : [sx]),
            ]}
        >
            {(title || action) && (
                // When the title and the action do not both fit (a phone), the action takes the next line.
                <Stack
                    direction="row"
                    alignItems="center"
                    flexWrap="wrap"
                    columnGap={1.25}
                    rowGap={1}
                    sx={{ px: compact ? 2 : 2.5, pt: compact ? 1.75 : 2, pb: 1.25 }}
                >
                    {icon && <IconTile>{icon}</IconTile>}
                    <Box sx={{ flex: '1 1 160px', minWidth: 0 }}>
                        {title && (
                            <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 700, lineHeight: 1.3 }}>
                                {typeof title === 'string' ? translate(title, { _: title }) : title}
                            </Typography>
                        )}
                        {subtitle && (
                            <Typography variant="caption" color="text.secondary" component="p">
                                {subtitle}
                            </Typography>
                        )}
                    </Box>
                    {action && <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1, ml: 'auto', maxWidth: '100%' }}>{action}</Box>}
                </Stack>
            )}
            <Box
                sx={[
                    { px: compact ? 2 : 2.5, pb: compact ? 2 : 2.5, pt: title || action ? 0.5 : compact ? 2 : 2.5 },
                    ...(Array.isArray(contentSx) ? contentSx : [contentSx]),
                ]}
            >
                {children}
            </Box>
        </Card>
    );
};

/** Label and value pairs, two per row on wide screens. */
export const InfoGrid = ({ children, columns = 2 }: { children: ReactNode; columns?: 1 | 2 | 3 }) => (
    <Box
        sx={{
            display: 'grid',
            gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: `repeat(${columns}, minmax(0, 1fr))` },
            columnGap: 3,
            rowGap: 2,
        }}
    >
        {children}
    </Box>
);

const isEmpty = (value: ReactNode) => value === null || value === undefined || value === '' || value === false;

export const Info = ({ label, children, full = false }: { label: string; children?: ReactNode; full?: boolean }) => {
    const translate = useTranslate();
    return (
        <Box sx={{ minWidth: 0, gridColumn: full ? '1 / -1' : undefined }}>
            <Typography
                variant="caption"
                component="div"
                sx={{ color: 'text.secondary', fontWeight: 600, letterSpacing: 0.2, mb: 0.25 }}
            >
                {translate(label, { _: label })}
            </Typography>
            <Box sx={{ typography: 'body2', wordBreak: 'break-word', color: isEmpty(children) ? 'text.disabled' : 'text.primary' }}>
                {isEmpty(children) ? '—' : children}
            </Box>
        </Box>
    );
};

/** Inputs of an edited section, two per row on wide screens. */
export const FormGrid = ({ children, columns = 2 }: { children: ReactNode; columns?: 1 | 2 | 3 }) => (
    <Box
        sx={{
            display: 'grid',
            gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: `repeat(${columns}, minmax(0, 1fr))` },
            columnGap: 2,
            width: '100%',
            '& > .ra-input, & > .MuiFormControl-root': { m: 0, mb: 1 },
        }}
    >
        {children}
    </Box>
);
