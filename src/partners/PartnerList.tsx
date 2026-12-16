import { Box, Button, Card, CardActionArea, Chip, Stack, Typography } from '@mui/material';
import { CreateButton, List, Pagination, useCanAccess, useListContext, useTranslate } from 'react-admin';
import { useNavigate } from 'react-router-dom';
import { filtersActive, NoMatch } from '../common/FilterBar';
import { PartnersIcon } from '../icons';
import { PartnerTypeChips } from '../partnerTypes/partnerTypes';
import { tokens } from '../theme';
import { PartnerFilterBar } from './PartnerFilters';
import { PartnerLogo, type PartnerLike } from './PartnerLogo';

type PartnerRow = PartnerLike & {
    partner_types: string[];
    status: 'active' | 'inactive';
    city: string | null;
    region: string | null;
    contact_name: string | null;
    projects: { project_id: string }[] | null;
};

const EmptyPartners = () => {
    const translate = useTranslate();
    const navigate = useNavigate();
    const { canAccess } = useCanAccess({ resource: 'partners', action: 'create' });
    return (
        <Card sx={{ p: { xs: 3, md: 5 }, textAlign: 'center' }}>
            <Box sx={{ display: 'inline-grid', placeItems: 'center', width: 64, height: 64, borderRadius: 4, bgcolor: tokens.surface, mb: 1.5 }}>
                <PartnersIcon size={36} />
            </Box>
            <Typography variant="h6">{translate('app.partners.empty_title')}</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 2 }}>
                {translate('app.partners.empty_body')}
            </Typography>
            {canAccess && (
                <Button variant="contained" onClick={() => navigate('/partners/create')}>
                    {translate('app.partners.add')}
                </Button>
            )}
        </Card>
    );
};

/** Each partner as a card: logo, name, what it does, where, and how many projects. */
const PartnerCards = () => {
    const { data = [], isPending, filterValues } = useListContext<PartnerRow>();
    const translate = useTranslate();
    const navigate = useNavigate();
    if (isPending) return null;
    if (data.length === 0) {
        return filtersActive(filterValues) ? (
            <Card>
                <NoMatch title="app.partners.no_match_title" body="app.partners.no_match_body" />
            </Card>
        ) : (
            <EmptyPartners />
        );
    }
    return (
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: 'repeat(auto-fill, minmax(min(300px, 100%), 1fr))' }}>
            {data.map((partner) => {
                const projects = new Set((partner.projects ?? []).map((row) => row.project_id)).size;
                return (
                    <Card key={partner.id} sx={{ opacity: partner.status === 'inactive' ? 0.72 : 1 }}>
                        <CardActionArea onClick={() => navigate(`/partners/${partner.id}/show`)} sx={{ p: 2, height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'stretch', justifyContent: 'flex-start' }}>
                            <Stack direction="row" gap={1.5} alignItems="center">
                                <PartnerLogo partner={partner} size={52} />
                                <Box sx={{ minWidth: 0, flex: 1 }}>
                                    <Typography sx={{ fontWeight: 800 }} noWrap>
                                        {partner.name}
                                    </Typography>
                                    <Typography variant="caption" color="text.secondary" component="p" noWrap>
                                        {[partner.city, partner.region].filter(Boolean).join(', ') || partner.contact_name || '—'}
                                    </Typography>
                                </Box>
                            </Stack>
                            <Box sx={{ mt: 1.5, mb: 1.5, minHeight: 24 }}>
                                <PartnerTypeChips codes={partner.partner_types} />
                            </Box>
                            <Stack direction="row" gap={1} alignItems="center" sx={{ mt: 'auto', pt: 1.25, borderTop: `1px solid ${tokens.divider}` }}>
                                <Typography variant="body2" sx={{ fontWeight: 700 }}>
                                    {translate('app.partners.projects_count', { smart_count: projects })}
                                </Typography>
                                {partner.status === 'inactive' && <Chip size="small" label={translate('app.partner_status.inactive')} sx={{ ml: 'auto' }} />}
                            </Stack>
                        </CardActionArea>
                    </Card>
                );
            })}
        </Box>
    );
};

export const PartnerList = () => (
    <List
        title="app.partners.list_title"
        sort={{ field: 'name', order: 'ASC' }}
        perPage={48}
        // react-admin's default choices (5, 10, 25, 50) don't hold 48: its box showed empty.
        pagination={<Pagination rowsPerPageOptions={[24, 48, 96]} />}
        exporter={false}
        empty={false}
        actions={false}
        component="div"
    >
        <PartnerFilterBar action={<CreateButton variant="contained" label="app.partners.add" />} />
        <PartnerCards />
    </List>
);
