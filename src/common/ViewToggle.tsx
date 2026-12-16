import type { ReactNode } from 'react';
import { Box, ToggleButton, ToggleButtonGroup } from '@mui/material';
import TableChartOutlinedIcon from '@mui/icons-material/TableChartOutlined';
import ViewAgendaOutlinedIcon from '@mui/icons-material/ViewAgendaOutlined';
import ViewListRoundedIcon from '@mui/icons-material/ViewListRounded';
import { useStore, useTranslate } from 'react-admin';

/**
 * How a list of the program is shown: "simple" (the essentials in a table,
 * details one click away, the default), "detailed" (every field of every row,
 * in cards) or, for the workbook's sheets, "sheet" (the Excel columns).
 */
export type ListView = 'simple' | 'detailed' | 'sheet';

const ICONS: Record<ListView, ReactNode> = {
    simple: <ViewListRoundedIcon fontSize="small" />,
    detailed: <ViewAgendaOutlinedIcon fontSize="small" />,
    sheet: <TableChartOutlinedIcon fontSize="small" />,
};

/** The view chosen for the practice lists (project, farm, producer), remembered per user. */
export const usePracticesView = () => {
    const [view, setView] = useStore<ListView>('practices.view', 'simple');
    return [view === 'detailed' ? 'detailed' : 'simple', setView] as const;
};

/** "Vue simple | Vue détaillée (| Vue Excel)"; on a phone, the icons only. */
export const ViewToggle = ({ value, views, onChange }: { value: ListView; views: ListView[]; onChange: (view: ListView) => void }) => {
    const translate = useTranslate();
    return (
        <ToggleButtonGroup
            exclusive
            size="small"
            value={value}
            onChange={(_event, next: ListView | null) => next && onChange(next)}
            aria-label={translate('app.views.label')}
            sx={{ flexShrink: 0 }}
        >
            {views.map((view) => (
                <ToggleButton
                    key={view}
                    value={view}
                    aria-label={translate(`app.views.${view}`)}
                    title={translate(`app.views.${view}_hint`)}
                    sx={{ gap: 0.75, px: 1.25, py: 0.5 }}
                >
                    {ICONS[view]}
                    <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>
                        {translate(`app.views.${view}`)}
                    </Box>
                </ToggleButton>
            ))}
        </ToggleButtonGroup>
    );
};
