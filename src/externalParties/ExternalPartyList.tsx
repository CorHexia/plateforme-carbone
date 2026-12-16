import type { ReactNode } from 'react';
import { Box, Button, Card, Stack, Typography } from '@mui/material';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import { CreateButton, Datagrid, FunctionField, Pagination, useCanAccess, useListContext, useTranslate } from 'react-admin';
import { useNavigate } from 'react-router-dom';
import { DotLabel, Faint, PhoneList, PhoneRow } from '../common/DataTable';
import { FilterBar, MultiPicker, NoMatch, ToggleChips, ChipDivider, filtersActive } from '../common/FilterBar';
import { ListPage } from '../common/ListPage';
import { useCompact } from '../compact/useCompact';
import { PARTNER_STATUS_COLORS, PARTNER_STATUSES } from '../domain';
import { ExternalPartiesIcon } from '../icons';
import { OptionBadge, type OrgOptionView } from '../orgLists/orgLists';
import { PartnerLogo } from '../partners/PartnerLogo';
import { tokens } from '../theme';
import { ExternalPartyTypeChips, isVerifier, useExternalPartyTypes, verifiedCount, type ExternalParty } from './externalParty';

// The external parties: the outside organizations that are not partners
// (auditors, laboratories, consultants, public bodies…). One line each: who,
// what it does, whom to call, the projects it verifies when it is a verifier,
// its status; the rest on its page. Filters: words, status, and its types.

type TypeOption = OrgOptionView & { id: string };

const EmptyExternalParties = () => {
    const translate = useTranslate();
    const navigate = useNavigate();
    const { canAccess } = useCanAccess({ resource: 'external_parties', action: 'create' });
    return (
        <Box sx={{ p: { xs: 3, md: 5 }, textAlign: 'center' }}>
            <Box sx={{ display: 'inline-grid', placeItems: 'center', width: 64, height: 64, borderRadius: 4, bgcolor: tokens.surface, mb: 1.5 }}>
                <ExternalPartiesIcon size={36} />
            </Box>
            <Typography variant="h6">{translate('app.external_parties.empty_title')}</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 2, maxWidth: 560, mx: 'auto' }}>
                {translate('app.external_parties.empty_body')}
            </Typography>
            {canAccess && (
                <Button variant="contained" onClick={() => navigate('/external_parties/create')}>
                    {translate('app.external_parties.add')}
                </Button>
            )}
        </Box>
    );
};

const NoExternalParties = () => {
    const { filterValues } = useListContext();
    return filtersActive(filterValues) ? (
        <NoMatch title="app.external_parties.no_match_title" body="app.external_parties.no_match_body" />
    ) : (
        <EmptyExternalParties />
    );
};

const ExternalPartyFilterBar = ({ action }: { action?: ReactNode }) => {
    const translate = useTranslate();
    const phone = useCompact();
    const { total } = useListContext();
    // Every type of the organization's list, archived ones included: an external party may still have one.
    const partyTypes = useExternalPartyTypes();
    const types: TypeOption[] = partyTypes.types.map((type) => ({ ...partyTypes.view(type.code), id: type.code }));
    const typeOf = new Map(types.map((type) => [type.id, type]));
    return (
        <FilterBar
            placeholder={translate('app.external_parties.search')}
            count={translate('app.external_parties.count', { smart_count: total ?? 0 })}
            action={action}
            // On a phone the types fold away with the pickers, as a picker of their own.
            fields={
                phone ? (
                    <MultiPicker<TypeOption>
                        label={translate('resources.external_parties.fields.party_types')}
                        options={types}
                        column="party_types@ov"
                        name={(type) => type.name}
                        picture={(type, size) => <OptionBadge type={type} size={size} />}
                        count={(count) => translate('app.partners.type_count', { smart_count: count })}
                    />
                ) : null
            }
            toggles={
                <>
                    <ToggleChips
                        column="status"
                        values={PARTNER_STATUSES}
                        label={(status) => translate(`app.partner_status.${status}`)}
                        color={(status) => PARTNER_STATUS_COLORS[status]}
                    />
                    {!phone && types.length > 0 && (
                        <>
                            <ChipDivider />
                            <ToggleChips
                                column="party_types@ov"
                                values={types.map((type) => type.id)}
                                label={(code) => `${typeOf.get(code)?.emoji ?? ''} ${typeOf.get(code)?.name ?? code}`.trim()}
                                color={(code) => typeOf.get(code)?.color ?? PARTNER_STATUS_COLORS.inactive}
                                dot={false}
                            />
                        </>
                    )}
                </>
            }
        />
    );
};

const NameCell = ({ party }: { party: ExternalParty }) => (
    <Stack direction="row" gap={1.25} alignItems="center" sx={{ minWidth: 0 }}>
        <PartnerLogo partner={party} size={34} />
        <Box sx={{ minWidth: 0 }}>
            <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap>
                {party.name}
            </Typography>
            <Typography variant="caption" color="text.secondary" component="p" noWrap>
                {[party.city, party.region].filter(Boolean).join(', ') || party.legal_name || ''}
            </Typography>
        </Box>
    </Stack>
);

const StatusCell = ({ party }: { party: ExternalParty }) => {
    const translate = useTranslate();
    return <DotLabel color={PARTNER_STATUS_COLORS[party.status]} label={translate(`app.partner_status.${party.status}`)} />;
};

const ExternalPartyTable = () => {
    const translate = useTranslate();
    return (
        <Datagrid rowClick="show" bulkActionButtons={false} empty={<NoExternalParties />} sx={{ '& .RaDatagrid-rowCell': { py: 1 } }}>
            <FunctionField<ExternalParty> source="name" label="resources.external_parties.fields.name" render={(party) => <NameCell party={party} />} />
            <FunctionField<ExternalParty>
                label="resources.external_parties.fields.party_types"
                sortable={false}
                render={(party) => (party.party_types.length > 0 ? <ExternalPartyTypeChips codes={party.party_types} /> : <Faint />)}
            />
            <FunctionField<ExternalParty>
                source="contact_name"
                label="app.partners.contact"
                render={(party) =>
                    party.contact_name || party.contact_email ? (
                        <Box sx={{ minWidth: 0 }}>
                            <Typography variant="body2" noWrap>
                                {party.contact_name || party.contact_email}
                            </Typography>
                            {party.contact_name && party.contact_email && (
                                <Typography variant="caption" color="text.secondary" component="p" noWrap>
                                    {party.contact_email}
                                </Typography>
                            )}
                        </Box>
                    ) : (
                        <Faint />
                    )
                }
            />
            {/* Only a verifier is named on projects: a dash for the others. */}
            <FunctionField<ExternalParty>
                label="app.external_parties.projects_verified"
                sortable={false}
                textAlign="right"
                render={(party) =>
                    verifiedCount(party) > 0 ? (
                        <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                            {translate('app.external_parties.projects_count', { smart_count: verifiedCount(party) })}
                        </Typography>
                    ) : (
                        <Faint />
                    )
                }
            />
            <FunctionField<ExternalParty> source="status" label="resources.external_parties.fields.status" render={(party) => <StatusCell party={party} />} />
        </Datagrid>
    );
};

/** On a phone: one line each, nothing that scrolls sideways. */
const ExternalPartyPhoneList = () => {
    const { data = [], isPending } = useListContext<ExternalParty>();
    const translate = useTranslate();
    const navigate = useNavigate();
    const partyTypes = useExternalPartyTypes();
    if (isPending) return null;
    if (data.length === 0) {
        return (
            <Card>
                <NoExternalParties />
            </Card>
        );
    }
    return (
        <PhoneList>
            {data.map((party) => (
                <PhoneRow
                    key={party.id}
                    onClick={() => navigate(`/external_parties/${party.id}/show`)}
                    main={<NameCell party={party} />}
                    details={
                        <>
                            {party.party_types.length > 0 && <Box component="span">{partyTypes.names(party.party_types)}</Box>}
                            {isVerifier(party) && verifiedCount(party) > 0 && (
                                <Box component="span">{translate('app.external_parties.projects_count', { smart_count: verifiedCount(party) })}</Box>
                            )}
                            {party.status === 'inactive' && <StatusCell party={party} />}
                        </>
                    }
                    end={<ChevronRightRoundedIcon sx={{ color: 'text.secondary' }} />}
                />
            ))}
        </PhoneList>
    );
};

export const ExternalPartyList = () => {
    const phone = useCompact();
    return (
        <ListPage
            title="app.external_parties.list_title"
            sort={{ field: 'name', order: 'ASC' }}
            perPage={50}
            pagination={<Pagination rowsPerPageOptions={[25, 50, 100]} />}
            exporter={false}
            empty={false}
            actions={false}
            component="div"
        >
            <ExternalPartyFilterBar action={<CreateButton variant="contained" label="app.external_parties.add" />} />
            {phone ? (
                <ExternalPartyPhoneList />
            ) : (
                <Card>
                    <ExternalPartyTable />
                </Card>
            )}
        </ListPage>
    );
};
