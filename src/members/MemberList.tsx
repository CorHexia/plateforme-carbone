import { Box, Chip, Typography } from '@mui/material';
import { CreateButton, Datagrid, FunctionField, List, RecordContextProvider, TopToolbar, useListContext, useTranslate } from 'react-admin';
import { useNavigate } from 'react-router-dom';
import { PhoneList, PhoneRow } from '../common/DataTable';
import { LocalDateField } from '../common/localized';
import { useCompact } from '../compact/useCompact';
import { MfaChip } from './MemberSecurity';
import { ResetPasswordButton } from './ResetPasswordButton';
import type { MemberRecord } from './types';

const roleLabel = (member: MemberRecord, translate: (key: string) => string) =>
    member.role === 'partner' && member.partner ? `${translate('app.role.partner')} · ${member.partner.name}` : translate(`app.role.${member.role}`);

const StatusChip = ({ member }: { member: MemberRecord }) => {
    const translate = useTranslate();
    return (
        <Chip
            size="small"
            variant="outlined"
            color={member.status === 'active' ? 'primary' : 'default'}
            label={translate(`app.member_status.${member.status}`)}
        />
    );
};

/** The users on a phone: one line each (name, e-mail, role, status); a tap opens the account. */
const MemberPhoneList = () => {
    const translate = useTranslate();
    const navigate = useNavigate();
    const { data = [] } = useListContext<MemberRecord>();
    return (
        <PhoneList>
            {data.map((member) => (
                <RecordContextProvider key={member.id} value={member}>
                    <PhoneRow
                        onClick={() => navigate(`/memberships/${member.id}`)}
                        main={
                            <Box sx={{ minWidth: 0 }}>
                                <Typography sx={{ fontWeight: 650, fontSize: 15 }} noWrap>
                                    {member.profile?.full_name || '—'}
                                </Typography>
                                <Typography sx={{ fontSize: 13, color: 'text.secondary' }} noWrap>
                                    {member.profile?.email ?? ''}
                                </Typography>
                            </Box>
                        }
                        details={
                            <>
                                <span>{roleLabel(member, translate)}</span>
                                <StatusChip member={member} />
                                <MfaChip member={member} />
                            </>
                        }
                        end={
                            <Box onClick={(event) => event.stopPropagation()}>
                                <ResetPasswordButton label="" />
                            </Box>
                        }
                    />
                </RecordContextProvider>
            ))}
        </PhoneList>
    );
};

export const MemberList = () => {
    const translate = useTranslate();
    const phone = useCompact();
    return (
        <List
            title="app.members.menu"
            sort={{ field: 'created_at', order: 'ASC' }}
            perPage={200}
            pagination={false}
            exporter={false}
            component={phone ? 'div' : undefined}
            actions={
                // On a phone "Ajouter" floats above the bottom bar: no toolbar to paint.
                phone ? (
                    false
                ) : (
                    <TopToolbar>
                        <CreateButton label="app.members.add" />
                    </TopToolbar>
                )
            }
        >
            {phone ? (
                <>
                    <MemberPhoneList />
                    <CreateButton label="app.members.add" />
                </>
            ) : (
                <Datagrid rowClick="edit" bulkActionButtons={false}>
                    <FunctionField<MemberRecord> label="app.members.name" render={(member) => member.profile?.full_name || '—'} />
                    <FunctionField<MemberRecord> label="app.members.email" render={(member) => member.profile?.email ?? ''} />
                    <FunctionField<MemberRecord> source="role" render={(member) => roleLabel(member, translate)} />
                    <FunctionField<MemberRecord> source="status" render={(member) => <StatusChip member={member} />} />
                    <FunctionField<MemberRecord> label="app.members.mfa" render={(member) => <MfaChip member={member} />} />
                    <LocalDateField source="created_at" />
                    <ResetPasswordButton label="" />
                </Datagrid>
            )}
        </List>
    );
};
