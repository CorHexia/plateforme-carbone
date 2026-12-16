import { useState } from 'react';
import { Button, Chip, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useCreate, useDelete, useGetList, useNotify, usePermissions, useRecordContext, useTranslate, type RaRecord } from 'react-admin';

type WithProfile = RaRecord & { user_id: string; profile: { full_name: string | null; email: string } | null };

const nameOf = (row: WithProfile) => row.profile?.full_name || row.profile?.email || '';

/** Advisors only see the producers they are assigned to; admins assign them here. */
export const AssignedAdvisors = () => {
    const producer = useRecordContext();
    const translate = useTranslate();
    const notify = useNotify();
    const { permissions } = usePermissions<string[]>();
    const canManage = Array.isArray(permissions) && permissions.includes('members.manage');
    const [picked, setPicked] = useState('');
    const [create, { isPending: creating }] = useCreate();
    const [remove] = useDelete();

    const { data: assignments, refetch } = useGetList<WithProfile>(
        'producer_assignments',
        { filter: { producer_id: producer?.id }, pagination: { page: 1, perPage: 50 }, sort: { field: 'created_at', order: 'ASC' } },
        { enabled: Boolean(producer) },
    );
    const { data: advisors } = useGetList<WithProfile>(
        'memberships',
        { filter: { role: 'advisor', status: 'active' }, pagination: { page: 1, perPage: 200 }, sort: { field: 'created_at', order: 'ASC' } },
        { enabled: canManage },
    );

    if (!producer) return null;

    const assigned = new Set((assignments ?? []).map((assignment) => assignment.user_id));
    const available = (advisors ?? []).filter((advisor) => !assigned.has(advisor.user_id));
    const failed = () => notify('app.errors.not_allowed', { type: 'error' });

    const assign = () =>
        create(
            'producer_assignments',
            { data: { producer_id: producer.id, user_id: picked } },
            { onSuccess: () => { setPicked(''); refetch(); }, onError: failed },
        );

    return (
        <Stack gap={1.5}>
            <Stack direction="row" flexWrap="wrap" gap={1}>
                {(assignments ?? []).length === 0 && (
                    <Typography variant="body2" color="text.secondary">
                        {translate('app.assignments.none')}
                    </Typography>
                )}
                {(assignments ?? []).map((assignment) => (
                    <Chip
                        key={assignment.id}
                        label={nameOf(assignment)}
                        onDelete={
                            canManage
                                ? () =>
                                      remove(
                                          'producer_assignments',
                                          { id: assignment.id, previousData: assignment },
                                          { onSuccess: () => refetch(), onError: failed },
                                      )
                                : undefined
                        }
                    />
                ))}
            </Stack>
            {canManage && available.length > 0 && (
                <Stack direction="row" gap={1} alignItems="center">
                    <TextField
                        select
                        size="small"
                        label={translate('app.assignments.add')}
                        value={picked}
                        onChange={(event) => setPicked(event.target.value)}
                        sx={{ minWidth: 240 }}
                    >
                        {available.map((advisor) => (
                            <MenuItem key={advisor.user_id} value={advisor.user_id}>
                                {nameOf(advisor)}
                            </MenuItem>
                        ))}
                    </TextField>
                    <Button onClick={assign} disabled={!picked || creating}>
                        {translate('app.assignments.assign')}
                    </Button>
                </Stack>
            )}
            {canManage && (advisors ?? []).length === 0 && (
                <Typography variant="caption" color="text.secondary">
                    {translate('app.assignments.no_advisors')}
                </Typography>
            )}
        </Stack>
    );
};
