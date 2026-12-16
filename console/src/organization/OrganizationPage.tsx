import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Alert, Box, Button, Card, CardContent, CircularProgress, MenuItem, Stack, TextField, Typography } from '@mui/material';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import { useQueryClient } from '@tanstack/react-query';
import { Title, useNotify, useTranslate } from 'react-admin';
import { countryCodes, countryName } from '@app/address/countries';
import { ImageNormalizeError, normalizeImageFile } from '@app/lib/images';
import { tokens } from '@app/theme';
import { ConfirmDialog, Loading, PageHeader, useConsoleQuery, useFormat } from '../common';
import { callRpc, errorKey } from '../rpc';
import type { Organization } from '../types';

export const useOrganization = () => useConsoleQuery<Organization>(['organization'], 'operator_organization');

/** The logo as the platform shows it: whole, on white (logos are not photos), or a placeholder. */
export const LogoTile = ({ src, size = 112, label }: { src: string | null; size?: number; label: string }) => (
    <Box
        sx={{
            width: size,
            height: size,
            flexShrink: 0,
            borderRadius: `${Math.round(size * 0.18)}px`,
            display: 'grid',
            placeItems: 'center',
            bgcolor: src ? '#fff' : tokens.surfaceSunken,
            border: `1px solid ${tokens.border}`,
            color: 'text.secondary',
            overflow: 'hidden',
        }}
    >
        {src ? (
            <Box component="img" src={src} alt={label} sx={{ width: '100%', height: '100%', objectFit: 'contain', p: `${Math.round(size * 0.08)}px` }} />
        ) : (
            <ImageOutlinedIcon aria-label={label} sx={{ fontSize: size * 0.4, opacity: 0.6 }} />
        )}
    </Box>
);

/** A picked image, shrunk the way the platform shrinks partner logos (512 px, 200 KB), as a data: URL. */
export const logoDataUrl = async (file: File): Promise<string> => {
    const { file: image } = await normalizeImageFile(file, { maxEdge: 512, maxBytes: 200 * 1024 });
    return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error ?? new Error('read failed'));
        reader.readAsDataURL(image);
    });
};

/** Why a picked file was not taken, in words. */
export const logoErrorText = (error: unknown, translate: ReturnType<typeof useTranslate>) =>
    error instanceof ImageNormalizeError ? translate('console.organization.logo_unreadable') : translate(errorKey(error), { _: (error as Error)?.message });

export const CountryField = ({ value, onChange }: { value: string; onChange: (code: string) => void }) => {
    const translate = useTranslate();
    const { locale } = useFormat();
    const codes = useMemo(() => countryCodes(locale, value), [locale, value]);
    // The theme makes every field full width: beside the name, the country keeps a set width (all of it on a phone).
    return (
        <TextField
            select
            label={translate('console.organization.country')}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            sx={{ width: { xs: '100%', sm: 220 }, flexShrink: 0 }}
        >
            {codes.map((code) => (
                <MenuItem key={code} value={code}>
                    {countryName(code, locale)}
                </MenuItem>
            ))}
        </TextField>
    );
};

const NameCard = ({ organization }: { organization: Organization }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const queryClient = useQueryClient();
    const [name, setName] = useState(organization.name);
    const [country, setCountry] = useState(organization.country_code);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const nameRef = useRef<HTMLInputElement>(null);
    const changed = name.trim() !== organization.name || country !== organization.country_code;
    const empty = name.trim() === '';

    useEffect(() => {
        setName(organization.name);
        setCountry(organization.country_code);
    }, [organization.name, organization.country_code]);

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (busy || !changed) return;
        if (empty) {
            nameRef.current?.focus();
            return;
        }
        setBusy(true);
        setError(null);
        try {
            await callRpc('operator_update_organization', { p_name: name, p_country_code: country });
            await queryClient.invalidateQueries({ queryKey: ['console'] });
            notify('console.organization.saved', { type: 'success' });
        } catch (caught) {
            setError(translate(errorKey(caught), { _: (caught as Error)?.message }));
        } finally {
            setBusy(false);
        }
    };

    return (
        <Card component="form" onSubmit={submit} noValidate>
            <CardContent>
                <Typography variant="subtitle1">{translate('console.organization.identity')}</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                    {translate('console.organization.identity_hint')}
                </Typography>
                <Stack direction={{ xs: 'column', sm: 'row' }} gap={1.5}>
                    <TextField
                        label={translate('console.organization.name')}
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        inputRef={nameRef}
                        required
                        error={empty}
                        helperText={empty ? translate('console.errors.name_required') : ' '}
                        inputProps={{ maxLength: 200 }}
                        sx={{ flex: 1, minWidth: 0 }}
                    />
                    <CountryField value={country} onChange={setCountry} />
                </Stack>
                {error && (
                    <Alert severity="error" sx={{ mt: 1 }}>
                        {error}
                    </Alert>
                )}
                <Stack direction="row" justifyContent="flex-end" sx={{ mt: 1 }}>
                    <Button type="submit" variant="contained" disabled={busy || !changed || empty}>
                        {busy ? <CircularProgress size={22} color="inherit" /> : translate('console.organization.save')}
                    </Button>
                </Stack>
            </CardContent>
        </Card>
    );
};

const LogoCard = ({ organization }: { organization: Organization }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const format = useFormat();
    const queryClient = useQueryClient();
    const input = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [removing, setRemoving] = useState(false);

    const save = async (logo: string | null) => {
        setBusy(true);
        setError(null);
        try {
            await callRpc('operator_set_logo', { p_logo: logo });
            await queryClient.invalidateQueries({ queryKey: ['console'] });
            notify(logo ? 'console.organization.logo_saved' : 'console.organization.logo_removed', { type: 'success' });
            setRemoving(false);
        } catch (caught) {
            setError(translate(errorKey(caught), { _: (caught as Error)?.message }));
        } finally {
            setBusy(false);
        }
    };

    const pick = async (file: File | undefined) => {
        if (!file) return;
        setBusy(true);
        setError(null);
        let logo: string;
        try {
            logo = await logoDataUrl(file);
        } catch (caught) {
            setError(logoErrorText(caught, translate));
            setBusy(false);
            return;
        }
        await save(logo);
    };

    return (
        <Card>
            <CardContent>
                <Typography variant="subtitle1">{translate('console.organization.logo')}</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                    {translate('console.organization.logo_hint')}
                </Typography>
                <Stack direction={{ xs: 'column', sm: 'row' }} gap={2.5} alignItems={{ xs: 'flex-start', sm: 'center' }}>
                    <LogoTile src={organization.logo} label={translate('console.organization.logo_of', { name: organization.name })} />
                    <Stack gap={1} sx={{ minWidth: 0 }}>
                        <Stack direction="row" gap={1} flexWrap="wrap">
                            <Button
                                variant="outlined"
                                startIcon={busy ? <CircularProgress size={18} /> : <ImageOutlinedIcon />}
                                disabled={busy}
                                onClick={() => input.current?.click()}
                            >
                                {translate(organization.logo ? 'console.organization.logo_replace' : 'console.organization.logo_choose')}
                            </Button>
                            {organization.logo && (
                                <Button color="warning" startIcon={<DeleteOutlineIcon />} disabled={busy} onClick={() => setRemoving(true)}>
                                    {translate('console.organization.logo_remove')}
                                </Button>
                            )}
                        </Stack>
                        <Typography variant="caption" color="text.secondary">
                            {organization.logo_updated_at
                                ? translate('console.organization.logo_since', { date: format.dateTime(organization.logo_updated_at) })
                                : translate('console.organization.logo_none')}
                        </Typography>
                    </Stack>
                </Stack>
                <input
                    ref={input}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/heic,image/*"
                    hidden
                    onChange={(event) => {
                        void pick(event.target.files?.[0]);
                        event.target.value = '';
                    }}
                />
                {error && (
                    <Alert severity="error" sx={{ mt: 2 }}>
                        {error}
                    </Alert>
                )}
            </CardContent>
            <ConfirmDialog
                open={removing}
                title={translate('console.organization.logo_remove_title')}
                confirmLabel={translate('console.organization.logo_remove')}
                color="warning"
                busy={busy}
                onClose={() => setRemoving(false)}
                onConfirm={() => void save(null)}
            >
                <Typography variant="body2">{translate('console.organization.logo_remove_body')}</Typography>
            </ConfirmDialog>
        </Card>
    );
};

/** The installation's one organization: its name, country and logo, shown on the platform's sign-in page. */
export const OrganizationPage = () => {
    const translate = useTranslate();
    const format = useFormat();
    const { data, error, isPending } = useOrganization();

    return (
        <>
            <Title title={translate('console.organization.title')} />
            <PageHeader
                title={translate('console.organization.title')}
                subtitle={
                    data
                        ? translate('console.organization.subtitle', {
                              members: data.members,
                              admins: data.admins,
                              date: format.date(data.created_at),
                          })
                        : undefined
                }
            />
            {error ? (
                <Alert severity="error">{translate(errorKey(error), { _: (error as Error).message })}</Alert>
            ) : isPending ? (
                <Loading />
            ) : (
                <Stack gap={2} sx={{ maxWidth: 760 }}>
                    <NameCard organization={data} />
                    <LogoCard organization={data} />
                </Stack>
            )}
        </>
    );
};
