import { useState } from 'react';
import { Box, Button, ButtonBase, Chip, Stack, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import { useCanAccess, useGetList, useLocaleState, useRecordContext, useTranslate } from 'react-admin';
import { SectionCard } from '../common/SectionCard';
import { CATEGORY_EMOJI } from '../domain';
import { LivestockIcon } from '../icons';
import { formatNumber } from '../lib/format';
import { tokens } from '../theme';
import { LivestockDialog, type LivestockRow } from './LivestockDialog';
import { useSuggestedYears } from './suggestedYear';

/** A farm's animals, year by year; a click on a row edits it. */
export const LivestockPanel = () => {
    const farm = useRecordContext();
    const translate = useTranslate();
    const [locale] = useLocaleState();
    // A row to edit, or the year to add animals to.
    const [editing, setEditing] = useState<{ row: LivestockRow | null; year?: number } | null>(null);
    const { canAccess } = useCanAccess({ resource: 'livestock_inventories', action: 'create' });
    const { data: rows = [] } = useGetList<LivestockRow>(
        'livestock_inventories',
        { filter: { farm_id: farm?.id }, pagination: { page: 1, perPage: 500 }, sort: { field: 'year', order: 'DESC' } },
        { enabled: Boolean(farm) },
    );
    const suggestedYears = useSuggestedYears(farm?.id);
    if (!farm) return null;

    const years = [...new Set(rows.map((row) => row.year))].sort((a, b) => b - a);

    return (
        <SectionCard
            title="app.tabs.livestock"
            icon={<LivestockIcon />}
            subtitle={translate('app.livestock.subtitle')}
            action={
                canAccess && (
                    <Button variant="contained" startIcon={<AddIcon />} onClick={() => setEditing({ row: null })}>
                        {translate('app.livestock.add')}
                    </Button>
                )
            }
        >
            {rows.length === 0 ? (
                <Box sx={{ py: 5, textAlign: 'center' }}>
                    <Typography sx={{ fontSize: 34, lineHeight: 1 }} aria-hidden>
                        🐄 🐑 🐖
                    </Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
                        {translate('app.farm.no_livestock')}
                    </Typography>
                </Box>
            ) : (
                <Stack gap={2.5}>
                    {years.map((year) => {
                        const ofYear = rows.filter((row) => row.year === year);
                        const heads = ofYear.reduce((sum, row) => sum + Number(row.head_count ?? 0), 0);
                        return (
                            <Box key={year}>
                                <Stack direction="row" alignItems="baseline" gap={1.5} sx={{ mb: 1 }}>
                                    <Typography variant="h6" sx={{ fontWeight: 800 }}>
                                        {year}
                                    </Typography>
                                    <Typography variant="body2" color="text.secondary">
                                        {translate('app.livestock.heads', { count: formatNumber(heads, locale, 1) })}
                                    </Typography>
                                    {canAccess && (
                                        <Button
                                            size="small"
                                            startIcon={<AddIcon />}
                                            onClick={() => setEditing({ row: null, year })}
                                            aria-label={translate('app.livestock.add_to_year', { year })}
                                            sx={{ ml: 'auto', alignSelf: 'center' }}
                                        >
                                            {translate('ra.action.add')}
                                        </Button>
                                    )}
                                </Stack>
                                <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(240px, 100%), 1fr))', gap: 1.25 }}>
                                    {ofYear.map((row) => (
                                        <ButtonBase
                                            key={row.id}
                                            onClick={() => canAccess && setEditing({ row })}
                                            disabled={!canAccess}
                                            sx={{
                                                justifyContent: 'flex-start',
                                                textAlign: 'left',
                                                gap: 1.5,
                                                p: 1.5,
                                                borderRadius: 3,
                                                border: `1px solid ${tokens.divider}`,
                                                bgcolor: 'background.paper',
                                                '&:hover': { borderColor: 'primary.main', bgcolor: tokens.surface },
                                            }}
                                        >
                                            <Box
                                                sx={{
                                                    width: 48,
                                                    height: 48,
                                                    flexShrink: 0,
                                                    borderRadius: '14px',
                                                    display: 'grid',
                                                    placeItems: 'center',
                                                    fontSize: 28,
                                                    bgcolor: tokens.surfaceSunken,
                                                }}
                                                aria-hidden
                                            >
                                                {CATEGORY_EMOJI[row.category_code] ?? '🐾'}
                                            </Box>
                                            <Box sx={{ minWidth: 0, flex: 1 }}>
                                                <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap>
                                                    {translate(`app.category_short.${row.category_code}`, { _: row.category_code })}
                                                </Typography>
                                                <Typography sx={{ fontWeight: 800, fontSize: 18, lineHeight: 1.3 }}>
                                                    {formatNumber(Number(row.head_count), locale, 2)}{' '}
                                                    <Box component="span" sx={{ fontSize: 12, fontWeight: 600, color: 'text.secondary' }}>
                                                        {translate('app.livestock.heads_unit')}
                                                    </Box>
                                                </Typography>
                                                <Chip
                                                    size="small"
                                                    variant="outlined"
                                                    label={translate(`app.manure_system.${row.manure_system}`, { _: row.manure_system })}
                                                    sx={{ mt: 0.5, maxWidth: '100%', height: 22, fontSize: 11.5 }}
                                                />
                                            </Box>
                                        </ButtonBase>
                                    ))}
                                </Box>
                            </Box>
                        );
                    })}
                </Stack>
            )}
            {editing && (
                <LivestockDialog
                    farmId={String(farm.id)}
                    row={editing.row}
                    existing={rows}
                    defaultYear={editing.year ?? suggestedYears.livestock}
                    onClose={() => setEditing(null)}
                />
            )}
        </SectionCard>
    );
};
