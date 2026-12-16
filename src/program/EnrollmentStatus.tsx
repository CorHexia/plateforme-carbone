import { useState } from 'react';
import { Box, ButtonBase, Menu, MenuItem } from '@mui/material';
import ArrowDropDownRoundedIcon from '@mui/icons-material/ArrowDropDownRounded';
import { useNotify, useTranslate, useUpdate } from 'react-admin';
import { DotLabel } from '../common/DataTable';
import { ENROLLMENT_STATUS_COLORS, ENROLLMENT_STATUSES } from '../domain';
import { tint, tokens } from '../theme';
import type { FarmEnrollment } from './useFarmProjects';

/**
 * Where an enrolled farm stands in a project (inscrite, retirée, terminée): a
 * dot and its word, as in the tables; for managers, a click opens the choices
 * and saves the one picked. `name` says what the menu is about to screen readers.
 */
export const EnrollmentStatusCell = ({ row, name, editable, onChanged }: { row: FarmEnrollment; name: string; editable: boolean; onChanged: () => void }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const [update] = useUpdate();
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const label = <DotLabel color={ENROLLMENT_STATUS_COLORS[row.status]} label={translate(`app.enrollment_status.${row.status}`)} />;
    if (!editable) return label;
    return (
        <>
            <ButtonBase
                onClick={(event) => setAnchor(event.currentTarget)}
                aria-haspopup="menu"
                aria-label={translate('app.projects.change_status', { name })}
                sx={{
                    ml: -1,
                    pl: 1,
                    pr: 0.25,
                    py: 0.5,
                    borderRadius: '8px',
                    font: 'inherit',
                    maxWidth: '100%',
                    '&:hover, &.Mui-focusVisible': { bgcolor: tint(tokens.primary, 8, tokens.paper) },
                }}
            >
                {label}
                <ArrowDropDownRoundedIcon fontSize="small" sx={{ color: 'text.secondary' }} />
            </ButtonBase>
            <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)}>
                {ENROLLMENT_STATUSES.map((status) => (
                    <MenuItem
                        key={status}
                        selected={status === row.status}
                        onClick={() => {
                            setAnchor(null);
                            if (status === row.status) return;
                            update(
                                'project_farms',
                                { id: row.id, data: { status }, previousData: row },
                                {
                                    mutationMode: 'pessimistic',
                                    onSuccess: onChanged,
                                    onError: (error) => notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' }),
                                },
                            );
                        }}
                    >
                        <DotLabel color={ENROLLMENT_STATUS_COLORS[status]} label={translate(`app.enrollment_status.${status}`)} />
                    </MenuItem>
                ))}
            </Menu>
        </>
    );
};

/**
 * "Retiré", beside a farm that has left the project it is listed under: it
 * keeps its line there (its bilans and practices stay readable) and is left
 * out of the counts (src/projects/participation.ts).
 */
export const WithdrawnMark = () => {
    const translate = useTranslate();
    return (
        <Box component="span" sx={{ flexShrink: 0, fontSize: 12.5, fontWeight: 500, color: 'text.secondary', whiteSpace: 'nowrap' }}>
            <DotLabel color={ENROLLMENT_STATUS_COLORS.withdrawn} label={translate('app.enrollment_status.withdrawn')} />
        </Box>
    );
};
