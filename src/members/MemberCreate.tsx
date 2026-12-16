import { useState } from 'react';
import { Box, Button, Card, CardContent, IconButton, InputAdornment, Stack, Tooltip, Typography } from '@mui/material';
import AutorenewIcon from '@mui/icons-material/Autorenew';
import {
    SaveButton,
    TextInput,
    Title,
    email,
    maxLength,
    minLength,
    required,
    useGetIdentity,
    useNotify,
    useRedirect,
    useTranslate,
} from 'react-admin';
import { useController, useFormContext, useWatch, type FieldValues } from 'react-hook-form';
import { Form, FormErrorSummary } from '../common/Form';
import { MIN_TEMPORARY_PASSWORD_LENGTH, generateTemporaryPassword } from '../lib/passwords';
import { callRpc } from '../providers/dataProvider';
import { AccessChoice, InvitationResult, afterAdding, type Access, type Added } from './access';
import { Credentials } from './Credentials';
import { RoleInputs } from './RoleInputs';
import { useTemporaryPasswordLife } from './temporaryPassword';

const TemporaryPasswordInput = () => {
    const translate = useTranslate();
    const life = useTemporaryPasswordLife();
    const { setValue } = useFormContext();
    return (
        <TextInput
            source="password"
            label="app.members.password"
            helperText={`${translate('app.members.password_hint')} ${life}`}
            validate={[required(), minLength(MIN_TEMPORARY_PASSWORD_LENGTH)]}
            InputProps={{
                sx: { fontFamily: 'ui-monospace, monospace' },
                endAdornment: (
                    <InputAdornment position="end">
                        <Tooltip title={translate('app.members.regenerate')}>
                            <IconButton
                                edge="end"
                                onClick={() => setValue('password', generateTemporaryPassword(), { shouldDirty: true })}
                            >
                                <AutorenewIcon fontSize="small" />
                            </IconButton>
                        </Tooltip>
                    </InputAdornment>
                ),
            }}
        />
    );
};

/**
 * How the person gets in. Under the choice, one slot of constant height: the
 * temporary password's field, or a word on the e-mail that will leave, so the
 * card does not jump when the choice changes.
 */
const AccessInputs = () => {
    const translate = useTranslate();
    const { field } = useController({ name: 'access' });
    const access = useWatch({ name: 'access' }) as Access;
    return (
        <>
            <AccessChoice value={access} onChange={field.onChange} />
            <Box sx={{ minHeight: 116 }}>
                {access === 'temporary' ? (
                    <TemporaryPasswordInput />
                ) : (
                    <Typography variant="body2" color="text.secondary" sx={{ pt: 0.5 }}>
                        {translate('app.members.invite_note')}
                    </Typography>
                )}
            </Box>
        </>
    );
};

const TITLES: Record<Added['kind'], string> = {
    invited: 'app.members.invited_title',
    not_sent: 'app.members.invite_failed_title',
    temporary: 'app.members.created_title',
    existing: 'app.members.existing_title',
};

export const MemberCreate = () => {
    const translate = useTranslate();
    const notify = useNotify();
    const redirect = useRedirect();
    const { identity } = useGetIdentity();
    const [defaults] = useState(() => ({ role: 'advisor', access: 'email' as Access, password: generateTemporaryPassword() }));
    const [result, setResult] = useState<Added | null>(null);
    const [formKey, setFormKey] = useState(0);

    const handleSubmit = async (values: FieldValues) => {
        // An invitation by e-mail gives no password: the person chooses theirs from the link.
        const password = values.access === 'temporary' ? String(values.password) : null;
        const address = String(values.email).trim().toLowerCase();
        try {
            const outcome = await callRpc<{ created: boolean; needs_password?: boolean }>('add_member', {
                p_organization_id: identity?.organizationId,
                p_email: values.email,
                p_full_name: values.full_name ?? '',
                p_role: values.role,
                p_temporary_password: password,
                p_partner_id: values.role === 'partner' ? values.partner_id : null,
            });
            setResult(await afterAdding(outcome, address, password, translate));
        } catch (error) {
            notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });
        }
    };

    const addAnother = () => {
        setResult(null);
        setFormKey((key) => key + 1);
    };

    return (
        <Box sx={{ mt: 2, maxWidth: 600 }}>
            <Title title="app.members.add" />
            <Card>
                <CardContent>
                    {result ? (
                        <Stack gap={2}>
                            <Typography variant="h6" component="h2">
                                {translate(TITLES[result.kind])}
                            </Typography>
                            {result.kind === 'temporary' && <Credentials email={result.email} password={result.password} />}
                            {result.kind === 'existing' && <Typography variant="body2">{translate('app.members.existing_body')}</Typography>}
                            {(result.kind === 'invited' || result.kind === 'not_sent') && <InvitationResult added={result} />}
                            <Stack direction="row" gap={1}>
                                <Button variant="contained" onClick={() => redirect('list', 'memberships')}>
                                    {translate('app.members.back')}
                                </Button>
                                <Button onClick={addAnother}>{translate('app.members.add_another')}</Button>
                            </Stack>
                        </Stack>
                    ) : (
                        <Form key={formKey} onSubmit={handleSubmit} defaultValues={{ ...defaults, password: formKey ? generateTemporaryPassword() : defaults.password }}>
                            <Stack>
                                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                                    {translate('app.members.intro')}
                                </Typography>
                                <TextInput source="full_name" label="app.members.name" validate={maxLength(200)} />
                                <TextInput source="email" label="app.members.email" type="email" validate={[required(), email()]} />
                                <RoleInputs roleLabel="resources.memberships.fields.role" />
                                <AccessInputs />
                                <Box sx={{ mt: 1, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1.5 }}>
                                    <SaveButton label="app.members.create" alwaysEnable />
                                    <FormErrorSummary />
                                </Box>
                            </Stack>
                        </Form>
                    )}
                </CardContent>
            </Card>
        </Box>
    );
};
