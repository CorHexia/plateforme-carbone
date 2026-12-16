import type { ReactNode } from 'react';
import { Box, ButtonBase, Checkbox, SvgIcon, Tooltip, Typography, keyframes } from '@mui/material';
import { useTranslate } from 'react-admin';
import { PRACTICE_SCOPE_EMOJI } from '../domain';
import { PracticeChip, type Practice } from '../practices/PracticeChip';
import { tokens } from '../theme';

/** A tag comes in as the frame changes colour, not all at once. */
const appear = keyframes`from { opacity: 0; } to { opacity: 1; }`;

/** A closed lock, drawn in the box's place. */
const LockedIcon = () => (
    <SvgIcon>
        <path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z" />
    </SvgIcon>
);

/**
 * A practice of the catalogue as a card to tick, as in the workbook's
 * drop-down list: its code and name, what it acts on and what it is.
 *
 * The card keeps one shape whatever its state, so a grid of them holds still
 * from one farm (or project) to the next: its size comes from the practice's
 * own text only. A practice already followed (years, notes or documents) is
 * locked, it stays: a lock takes the box's place. `note` (what is worth
 * knowing about it on this farm, in a few words; `noteDetail` says it in
 * full on hover) is a tag on the card's top edge, outside the text's room.
 */
export const PracticeTile = ({
    practice,
    checked,
    locked = false,
    note,
    noteDetail,
    onToggle,
}: {
    practice: Practice;
    checked: boolean;
    locked?: boolean;
    note?: ReactNode;
    noteDetail?: ReactNode;
    onToggle: () => void;
}) => {
    const translate = useTranslate();
    const frame = checked ? practice.color : tokens.divider;
    return (
        <ButtonBase
            onClick={() => {
                if (!locked) onToggle();
            }}
            aria-pressed={checked}
            aria-disabled={locked || undefined}
            disableRipple={locked}
            sx={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 1,
                p: 1.5,
                textAlign: 'left',
                borderRadius: 3,
                border: `2px solid ${frame}`,
                bgcolor: checked ? `${practice.color}0f` : 'background.paper',
                cursor: locked ? 'default' : 'pointer',
                transition: 'border-color 0.15s, background-color 0.15s',
            }}
        >
            {/* The span takes the pointer for the hint: a disabled box does not. */}
            <Tooltip title={locked ? translate('app.farm_practices.keep_with_data') : ''} placement="bottom-start">
                <Box component="span" sx={{ display: 'inline-flex', flexShrink: 0 }}>
                    <Checkbox
                        checked={checked}
                        disabled={locked}
                        tabIndex={-1}
                        checkedIcon={locked ? <LockedIcon /> : undefined}
                        sx={{ p: 0.25, color: practice.color, '&.Mui-checked': { color: practice.color } }}
                    />
                </Box>
            </Tooltip>
            <Box sx={{ minWidth: 0, flex: 1 }}>
                {/* The code on its colour, then the whole name (wrapping: long names are what tells practices apart). */}
                <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}>
                    {/* The code keeps its width: beside a name that wraps, it was squeezed onto the name. */}
                    <Box component="span" sx={{ flexShrink: 0, display: 'inline-flex' }}>
                        <PracticeChip practice={practice} size="small" withName={false} tooltip={false} />
                    </Box>
                    <Typography variant="body2" component="span" sx={{ fontWeight: 600, minWidth: 0 }}>
                        {practice.name}
                        {practice.active === false && (
                            <Box component="span" sx={{ color: 'text.secondary', fontWeight: 500, ml: 0.75 }}>
                                ({translate('app.practices.archived')})
                            </Box>
                        )}
                    </Typography>
                </Box>
                <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.5 }}>
                    {practice.scope ? `${PRACTICE_SCOPE_EMOJI[practice.scope]} ${translate(`app.practice_scope.${practice.scope}`)} · ` : ''}
                    {practice.description}
                </Typography>
            </Box>
            {note && (
                <Tooltip title={noteDetail ?? note}>
                    <Box
                        component="span"
                        sx={{
                            position: 'absolute',
                            // Astride the frame, past its rounded corner.
                            top: -1,
                            right: 22,
                            transform: 'translateY(-50%)',
                            maxWidth: 'calc(100% - 60px)',
                            px: 1,
                            borderRadius: 999,
                            border: `1px solid ${frame}`,
                            bgcolor: 'background.paper',
                            color: 'text.secondary',
                            fontSize: 11,
                            fontWeight: 600,
                            lineHeight: '16px',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            transition: 'border-color 0.15s',
                            animation: `${appear} 0.15s ease-out`,
                            '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
                        }}
                    >
                        {note}
                    </Box>
                </Tooltip>
            )}
        </ButtonBase>
    );
};
