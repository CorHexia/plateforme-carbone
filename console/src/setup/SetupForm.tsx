import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
    Alert,
    Box,
    Button,
    CircularProgress,
    Divider,
    FormControlLabel,
    IconButton,
    InputAdornment,
    Stack,
    Switch,
    TextField,
    Typography,
} from '@mui/material';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import { useTranslate } from 'react-admin';
import { tokens } from '@app/theme';
import { validEmail } from '../accounts/PersonFields';
import { CountryField, LogoTile, logoDataUrl, logoErrorText } from '../organization/OrganizationPage';
import { callRpc, errorKey } from '../rpc';

type Field = 'code' | 'email' | 'password' | 'confirm' | 'name' | 'logo';

/** Which field a refusal of setup_platform is about. */
const FIELD_OF: Record<string, Field> = {
    SETUP_CODE_INVALID: 'code',
    ACCOUNT_EXISTS: 'email',
    'invalid e-mail address': 'email',
    'a password needs at least 12 characters': 'password',
    'the organization needs a name': 'name',
    'invalid image': 'logo',
    'the image is too large': 'logo',
};

const Section = ({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) => (
    <Stack gap={1.5}>
        <Box>
            <Typography variant="subtitle1">{title}</Typography>
            {hint && (
                <Typography variant="body2" color="text.secondary">
                    {hint}
                </Typography>
            )}
        </Box>
        {children}
    </Stack>
);

/**
 * The first run, before any account exists: the one-time code the installer reads in the
 * database, the console account, the organization (name, country, logo) and whether the
 * platform asks for the authenticator's code. setup_platform does it all at once; then the
 * person signs in here and sets up the authenticator the console always asks for.
 */
export const SetupForm = ({ onDone }: { onDone: (email: string, password: string) => void }) => {
    const translate = useTranslate();
    const [code, setCode] = useState('');
    const [email, setEmail] = useState('');
    const [fullName, setFullName] = useState('');
    const [password, setPassword] = useState('');
    const [confirm, setConfirm] = useState('');
    const [visible, setVisible] = useState(false);
    const [name, setName] = useState('');
    const [country, setCountry] = useState('CA');
    const [logo, setLogo] = useState<string | null>(null);
    const [secondFactor, setSecondFactor] = useState(true);
    const [busy, setBusy] = useState(false);
    const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
    const [failure, setFailure] = useState<string | null>(null);
    const refs = {
        code: useRef<HTMLInputElement>(null),
        email: useRef<HTMLInputElement>(null),
        password: useRef<HTMLInputElement>(null),
        confirm: useRef<HTMLInputElement>(null),
        name: useRef<HTMLInputElement>(null),
        logo: useRef<HTMLButtonElement>(null),
    };
    const fileInput = useRef<HTMLInputElement>(null);

    /** The refused fields, in red, the first one brought into view and focused. */
    const refuse = (found: Partial<Record<Field, string>>) => {
        setErrors(found);
        const first = (['code', 'email', 'password', 'confirm', 'name', 'logo'] as Field[]).find((field) => found[field]);
        if (first) {
            const element = refs[first].current;
            element?.scrollIntoView({ block: 'center', behavior: 'smooth' });
            element?.focus({ preventScroll: true });
        }
    };

    const pickLogo = async (file: File | undefined) => {
        if (!file) return;
        try {
            setLogo(await logoDataUrl(file));
            setErrors((current) => ({ ...current, logo: undefined }));
        } catch (caught) {
            refuse({ logo: logoErrorText(caught, translate) });
        }
    };

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (busy) return;
        setFailure(null);
        const found: Partial<Record<Field, string>> = {};
        if (!code.trim()) found.code = translate('console.setup.code_missing');
        if (!validEmail(email)) found.email = translate('console.errors.invalid_email');
        if (password.length < 12) found.password = translate('console.errors.password_too_short');
        else if (confirm !== password) found.confirm = translate('console.setup.confirm_mismatch');
        if (!name.trim()) found.name = translate('console.errors.name_required');
        if (Object.keys(found).length > 0) {
            refuse(found);
            return;
        }
        setErrors({});
        setBusy(true);
        try {
            await callRpc('setup_platform', {
                p_code: code,
                p_email: email.trim(),
                p_full_name: fullName.trim() || null,
                p_password: password,
                p_organization_name: name.trim(),
                p_country_code: country,
                p_logo: logo,
                p_second_factor_required: secondFactor,
            });
            onDone(email.trim(), password);
        } catch (caught) {
            const message = (caught as Error)?.message ?? '';
            const text = translate(errorKey(caught), { _: message });
            const field = FIELD_OF[message];
            if (field) refuse({ [field]: text });
            else setFailure(text);
        } finally {
            setBusy(false);
        }
    };

    const passwordAdornment = (
        <InputAdornment position="end">
            <IconButton aria-label={translate(visible ? 'app.login.hide_password' : 'app.login.show_password')} onClick={() => setVisible((shown) => !shown)} edge="end">
                {visible ? <VisibilityOffIcon /> : <VisibilityIcon />}
            </IconButton>
        </InputAdornment>
    );

    return (
        <form onSubmit={submit} noValidate>
            <Typography variant="h5" component="h2" fontWeight={700}>
                {translate('console.setup.title')}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 3 }}>
                {translate('console.setup.body')}
            </Typography>
            <Stack gap={3} divider={<Divider flexItem />}>
                <Section title={translate('console.setup.code_title')} hint={translate('console.setup.code_hint')}>
                    <Box
                        component="code"
                        sx={{ px: 1.5, py: 1, borderRadius: 1.5, bgcolor: tokens.surfaceSunken, border: `1px solid ${tokens.border}`, fontSize: 13, overflowWrap: 'anywhere' }}
                    >
                        select code from private.setup;
                    </Box>
                    <TextField
                        label={translate('console.setup.code')}
                        value={code}
                        onChange={(event) => setCode(event.target.value)}
                        inputRef={refs.code}
                        error={Boolean(errors.code)}
                        helperText={errors.code ?? translate('console.setup.code_format')}
                        autoComplete="off"
                        inputProps={{ spellCheck: false, style: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', letterSpacing: 1 } }}
                        required
                        autoFocus
                    />
                </Section>

                <Section title={translate('console.setup.account_title')} hint={translate('console.setup.account_hint')}>
                    <Stack direction={{ xs: 'column', sm: 'row' }} gap={1.5}>
                        <TextField
                            label={translate('app.auth.email')}
                            type="email"
                            value={email}
                            onChange={(event) => setEmail(event.target.value)}
                            inputRef={refs.email}
                            error={Boolean(errors.email)}
                            helperText={errors.email ?? ' '}
                            autoComplete="username"
                            required
                            sx={{ flex: 1 }}
                        />
                        <TextField
                            label={translate('console.person.full_name')}
                            value={fullName}
                            onChange={(event) => setFullName(event.target.value)}
                            helperText=" "
                            autoComplete="name"
                            sx={{ flex: 1 }}
                        />
                    </Stack>
                    <Stack direction={{ xs: 'column', sm: 'row' }} gap={1.5}>
                        <TextField
                            label={translate('app.auth.password')}
                            type={visible ? 'text' : 'password'}
                            value={password}
                            onChange={(event) => setPassword(event.target.value)}
                            inputRef={refs.password}
                            error={Boolean(errors.password)}
                            helperText={errors.password ?? translate('console.setup.password_hint')}
                            autoComplete="new-password"
                            InputProps={{ endAdornment: passwordAdornment }}
                            required
                            sx={{ flex: 1 }}
                        />
                        <TextField
                            label={translate('console.setup.confirm')}
                            type={visible ? 'text' : 'password'}
                            value={confirm}
                            onChange={(event) => setConfirm(event.target.value)}
                            inputRef={refs.confirm}
                            error={Boolean(errors.confirm)}
                            helperText={errors.confirm ?? ' '}
                            autoComplete="new-password"
                            required
                            sx={{ flex: 1 }}
                        />
                    </Stack>
                </Section>

                <Section title={translate('console.setup.organization_title')} hint={translate('console.setup.organization_hint')}>
                    <Stack direction={{ xs: 'column', sm: 'row' }} gap={1.5}>
                        <TextField
                            label={translate('console.organization.name')}
                            value={name}
                            onChange={(event) => setName(event.target.value)}
                            inputRef={refs.name}
                            error={Boolean(errors.name)}
                            helperText={errors.name ?? ' '}
                            inputProps={{ maxLength: 200 }}
                            required
                            sx={{ flex: 1, minWidth: 0 }}
                        />
                        <CountryField value={country} onChange={setCountry} />
                    </Stack>
                    <Stack direction="row" gap={2} alignItems="center">
                        <LogoTile src={logo} size={72} label={translate('console.organization.logo_of', { name: name.trim() })} />
                        <Stack gap={0.75} sx={{ minWidth: 0 }}>
                            <Stack direction="row" gap={1} flexWrap="wrap">
                                <Button ref={refs.logo} variant="outlined" size="small" startIcon={<ImageOutlinedIcon />} onClick={() => fileInput.current?.click()}>
                                    {translate(logo ? 'console.organization.logo_replace' : 'console.setup.logo_choose')}
                                </Button>
                                {logo && (
                                    <Button size="small" color="inherit" startIcon={<DeleteOutlineIcon />} onClick={() => setLogo(null)}>
                                        {translate('console.setup.logo_remove')}
                                    </Button>
                                )}
                            </Stack>
                            <Typography variant="caption" color={errors.logo ? 'error' : 'text.secondary'}>
                                {errors.logo ?? translate('console.setup.logo_hint')}
                            </Typography>
                        </Stack>
                    </Stack>
                    <input
                        ref={fileInput}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/heic,image/*"
                        hidden
                        onChange={(event) => {
                            void pickLogo(event.target.files?.[0]);
                            event.target.value = '';
                        }}
                    />
                </Section>

                <Section title={translate('console.setup.security_title')}>
                    <FormControlLabel
                        control={<Switch checked={secondFactor} onChange={(event) => setSecondFactor(event.target.checked)} />}
                        label={translate('console.setup.second_factor')}
                    />
                    <Typography variant="body2" color="text.secondary">
                        {translate(secondFactor ? 'console.setup.second_factor_on' : 'console.setup.second_factor_off')}
                    </Typography>
                </Section>
            </Stack>
            {failure && (
                <Alert severity="error" sx={{ mt: 3 }}>
                    {failure}
                </Alert>
            )}
            <Button type="submit" variant="contained" size="large" fullWidth disabled={busy} sx={{ mt: 3 }}>
                {busy ? <CircularProgress size={24} color="inherit" /> : translate('console.setup.submit')}
            </Button>
        </form>
    );
};
