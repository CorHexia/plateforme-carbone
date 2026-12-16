import { Box, Tooltip, Typography } from '@mui/material';
import { useTranslate } from 'react-admin';
import { textOn } from '../lib/color';

export type Practice = {
    id: string;
    code: string;
    name: string;
    color: string;
    description?: string | null;
    active?: boolean;
    sort_order?: number;
    /** What the practice acts on: only field practices use "Champs" and "Superficie". */
    scope?: 'herd' | 'fields' | 'manure' | 'energy' | 'other';
};

/**
 * A practice as the program writes it ("A1: Optimiser la ration"): the code on
 * the practice's colour, then its name. The description shows on hover.
 */
export const PracticeChip = ({
    practice,
    withName = true,
    size = 'medium',
    tooltip = true,
}: {
    practice: Pick<Practice, 'code' | 'name' | 'color' | 'description' | 'active'> | null | undefined;
    withName?: boolean;
    size?: 'small' | 'medium';
    tooltip?: boolean;
}) => {
    const translate = useTranslate();
    if (!practice) return null;
    const small = size === 'small';
    const chip = (
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 1, minWidth: 0, maxWidth: '100%' }}>
            <Box
                component="span"
                sx={{
                    flexShrink: 0,
                    px: small ? 0.75 : 1,
                    py: small ? 0.1 : 0.25,
                    borderRadius: 1.5,
                    bgcolor: practice.color,
                    color: textOn(practice.color),
                    fontWeight: 800,
                    fontSize: small ? 12 : 13,
                    letterSpacing: 0.3,
                    lineHeight: 1.5,
                    opacity: practice.active === false ? 0.6 : 1,
                }}
            >
                {practice.code}
            </Box>
            {withName && (
                <Typography component="span" variant={small ? 'body2' : 'body1'} sx={{ fontWeight: 600, minWidth: 0 }} noWrap>
                    {practice.name}
                    {practice.active === false && (
                        <Box component="span" sx={{ color: 'text.secondary', fontWeight: 500, ml: 0.75 }}>
                            ({translate('app.practices.archived')})
                        </Box>
                    )}
                </Typography>
            )}
        </Box>
    );
    if (!tooltip || !practice.description) return chip;
    return (
        <Tooltip title={practice.description} arrow placement="top-start">
            {chip}
        </Tooltip>
    );
};
