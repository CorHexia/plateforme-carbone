import { useState } from 'react';
import { Alert, FormControl, FormControlLabel, FormLabel, MenuItem, Radio, RadioGroup, Stack, TextField, Typography } from '@mui/material';
import { useTranslate } from 'react-admin';
import { generateTemporaryPassword } from '@app/lib/passwords';
import { PasswordBox } from '../common';
import { TEAM_ROLES, type Role } from '../types';
import { emailErrorKey, sendPasswordEmail } from './actions';

export type Access = 'email' | 'temporary';

export type Person = { email: string; fullName: string; role: Role; access: Access; password: string };

export const usePerson = (role: Role = 'admin') => {
    const [person, setPerson] = useState<Person>({ email: '', fullName: '', role, access: 'email', password: generateTemporaryPassword() });
    return [person, (change: Partial<Person>) => setPerson((current) => ({ ...current, ...change }))] as const;
};

export const validEmail = (email: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim());

/** E-mail, name, role (when asked), and how the person gets in: an e-mail link or a temporary password. */
export const PersonFields = ({ person, onChange, withRole = false }: { person: Person; onChange: (change: Partial<Person>) => void; withRole?: boolean }) => {
    const translate = useTranslate();
    return (
        <Stack gap={1.5}>
            <Stack direction={{ xs: 'column', sm: 'row' }} gap={1.5}>
                <TextField
                    label={translate('console.person.email')}
                    type="email"
                    value={person.email}
                    onChange={(event) => onChange({ email: event.target.value })}
                    required
                    autoComplete="off"
                />
                <TextField label={translate('console.person.full_name')} value={person.fullName} onChange={(event) => onChange({ fullName: event.target.value })} autoComplete="off" />
            </Stack>
            {withRole && (
                <>
                    <TextField select label={translate('console.person.role')} value={person.role} onChange={(event) => onChange({ role: event.target.value as Role })}>
                        {TEAM_ROLES.map((role) => (
                            <MenuItem key={role} value={role}>
                                {translate(`app.role.${role}`)}
                            </MenuItem>
                        ))}
                    </TextField>
                    <Typography variant="caption" color="text.secondary">
                        {translate('app.members.role_hint')} {translate('console.person.partner_hint')}
                    </Typography>
                </>
            )}
            <FormControl>
                <FormLabel sx={{ fontSize: 14, mb: 0.5 }}>{translate('console.person.access')}</FormLabel>
                <RadioGroup value={person.access} onChange={(event) => onChange({ access: event.target.value as Access })}>
                    <FormControlLabel
                        value="email"
                        control={<Radio size="small" />}
                        label={
                            <Stack sx={{ py: 0.5 }}>
                                <Typography variant="body2" fontWeight={600}>
                                    {translate('console.person.access_email')}
                                </Typography>
                                <Typography variant="caption" color="text.secondary">
                                    {translate('console.person.access_email_hint')}
                                </Typography>
                            </Stack>
                        }
                    />
                    <FormControlLabel
                        value="temporary"
                        control={<Radio size="small" />}
                        label={
                            <Stack sx={{ py: 0.5 }}>
                                <Typography variant="body2" fontWeight={600}>
                                    {translate('console.person.access_temporary')}
                                </Typography>
                                <Typography variant="caption" color="text.secondary">
                                    {translate('console.person.access_temporary_hint')}
                                </Typography>
                            </Stack>
                        }
                    />
                </RadioGroup>
            </FormControl>
            {person.access === 'temporary' && <PasswordBox value={person.password} onRegenerate={() => onChange({ password: generateTemporaryPassword() })} />}
            <Typography variant="caption" color="text.secondary">
                {translate('console.person.existing_hint')}
            </Typography>
        </Stack>
    );
};

export type AccessResult = { email: string; created: boolean; access: Access; password?: string; emailError?: string };

/** After the account exists: the e-mail goes out (new account, e-mail chosen). Never throws: a failed e-mail is part of the result. */
export const finishAccess = async (
    person: Person,
    result: { user_id: string; created_account: boolean },
    translate: ReturnType<typeof useTranslate>,
): Promise<AccessResult> => {
    const email = person.email.trim().toLowerCase();
    const outcome: AccessResult = { email, created: result.created_account, access: person.access };
    if (!result.created_account) return outcome;
    if (person.access === 'temporary') return { ...outcome, password: person.password };
    try {
        await sendPasswordEmail(result.user_id, email);
    } catch (error) {
        outcome.emailError = translate(emailErrorKey(error), { _: (error as Error)?.message });
    }
    return outcome;
};

/** What happened, and what to pass on. */
export const AccessOutcome = ({ outcome }: { outcome: AccessResult }) => {
    const translate = useTranslate();
    const { email } = outcome;
    if (!outcome.created) return <Alert severity="info">{translate('console.person.result_existing', { email })}</Alert>;
    if (outcome.password)
        return (
            <Stack gap={1.5}>
                <Typography variant="body2">{translate('console.person.result_temporary', { email })}</Typography>
                <PasswordBox value={outcome.password} />
            </Stack>
        );
    if (outcome.emailError) return <Alert severity="warning">{translate('console.person.result_email_failed', { error: outcome.emailError })}</Alert>;
    return <Alert severity="success">{translate('console.person.result_email_sent', { email })}</Alert>;
};
