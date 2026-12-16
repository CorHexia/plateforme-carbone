import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Box, Button, IconButton, Stack, Tab, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material';
import ComputerRoundedIcon from '@mui/icons-material/ComputerRounded';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import PaletteOutlinedIcon from '@mui/icons-material/PaletteOutlined';
import SmartphoneRoundedIcon from '@mui/icons-material/SmartphoneRounded';
import TranslateIcon from '@mui/icons-material/Translate';
import FormatListBulletedRoundedIcon from '@mui/icons-material/FormatListBulletedRounded';
import { Title, useGetIdentity, useLocaleState, useLocales, usePermissions, useTranslate } from 'react-admin';
import { ChangeNameDialog } from '../account/ChangeName';
import { ChangePasswordDialog } from '../account/ChangePassword';
import { SecurityCard } from '../account/SecurityCard';
import { Info, InfoGrid, SectionCard } from '../common/SectionCard';
import type { LayoutMode } from '../compact/layoutMode';
import { ResponsiveTabs } from '../compact/SectionTiles';
import { useLayoutMode, useNarrowViewport } from '../compact/useCompact';
import { DocumentsIcon, IdentityIcon, PracticesIcon, SettingsIcon } from '../icons';
import { ORG_LIST_KEYS, type OrgListKey } from '../orgLists/orgLists';
import { OutlookCard } from '../outlook/OutlookCard';
import { OrgListsTab } from '../orgLists/OrgListsTab';
import { PracticesCatalogue } from '../practices/PracticesCatalogue';
import { ProjectFieldsEditor } from '../projectFields/ProjectFieldsEditor';
import { ProjectFieldsIcon } from '../projectFields/ProjectFieldsIcon';
import { isPartnerUser } from '../providers/access';
import { SharingDefaultCard } from '../sharing/SharingDefault';
import { tokens } from '../theme';
import { ThemeChoice } from '../themes/ThemePicker';

type TabKey = 'preferences' | 'account' | 'sharing' | 'practices' | 'lists' | 'project_fields';

const ListsIcon = () => <FormatListBulletedRoundedIcon sx={{ fontSize: 20, color: 'text.secondary' }} />;

const muted = (node: ReactNode) => <Box sx={{ display: 'flex', color: 'text.secondary' }}>{node}</Box>;

/** French or English, for the whole app. */
const LanguageChoice = () => {
    const translate = useTranslate();
    const [locale, setLocale] = useLocaleState();
    const locales = useLocales();
    return (
        <ToggleButtonGroup
            exclusive
            value={locale}
            onChange={(_event, next: string | null) => next && setLocale(next)}
            aria-label={translate('app.language')}
            size="small"
        >
            {locales.map((item) => (
                <ToggleButton key={item.locale} value={item.locale} sx={{ px: 2.5, textTransform: 'none', fontWeight: 600 }}>
                    {item.name}
                </ToggleButton>
            ))}
        </ToggleButtonGroup>
    );
};

/** The phone layout, or the computer's, on this device (a phone or a tablet: a computer always has its own). */
const LayoutChoice = () => {
    const translate = useTranslate();
    const { mode, setMode } = useLayoutMode();
    return (
        <ToggleButtonGroup exclusive value={mode} onChange={(_event, next: LayoutMode | null) => next && setMode(next)} aria-label={translate('app.compact.layout')} size="small">
            <ToggleButton value="auto" sx={{ px: 2.5, textTransform: 'none', fontWeight: 600, gap: 0.75 }}>
                <SmartphoneRoundedIcon fontSize="small" />
                {translate('app.compact.layout_mobile')}
            </ToggleButton>
            <ToggleButton value="desktop" sx={{ px: 2.5, textTransform: 'none', fontWeight: 600, gap: 0.75 }}>
                <ComputerRoundedIcon fontSize="small" />
                {translate('app.compact.layout_desktop')}
            </ToggleButton>
        </ToggleButtonGroup>
    );
};

/** How the app looks and speaks, on this device. */
const PreferencesTab = () => {
    const translate = useTranslate();
    const narrow = useNarrowViewport();
    return (
        <Stack gap={2.5}>
            <SectionCard title="app.language" icon={muted(<TranslateIcon />)} subtitle={translate('app.settings.language_hint')}>
                <LanguageChoice />
            </SectionCard>
            {narrow && (
                <SectionCard title="app.compact.layout" icon={muted(<SmartphoneRoundedIcon />)} subtitle={translate('app.compact.layout_hint')}>
                    <LayoutChoice />
                </SectionCard>
            )}
            <SectionCard title="app.theme.menu" icon={muted(<PaletteOutlinedIcon />)} subtitle={translate('app.theme.subtitle')}>
                <ThemeChoice />
            </SectionCard>
        </Stack>
    );
};

/** Who is signed in, and a new password. */
const AccountTab = ({ partner, admin }: { partner: boolean; admin: boolean }) => {
    const translate = useTranslate();
    const { identity } = useGetIdentity();
    const [changing, setChanging] = useState(false);
    const [renaming, setRenaming] = useState(false);
    return (
        <Stack gap={2.5} sx={{ maxWidth: 760 }}>
            <SectionCard
                title="app.settings.account_title"
                icon={<IdentityIcon />}
                subtitle={translate(admin ? 'app.settings.account_hint_admin' : 'app.settings.account_hint')}
                action={
                    <Tooltip title={translate('app.account.name_title')}>
                        <IconButton onClick={() => setRenaming(true)} aria-label={translate('app.account.name_title')}>
                            <EditOutlinedIcon fontSize="small" />
                        </IconButton>
                    </Tooltip>
                }
            >
                <InfoGrid>
                    <Info label="app.settings.name">{identity?.fullName}</Info>
                    <Info label="app.settings.email">{identity?.email}</Info>
                    <Info label="app.settings.role">{identity?.role ? translate(`app.role.${identity.role}`) : null}</Info>
                    {!partner && <Info label="app.settings.organization">{identity?.organizationName}</Info>}
                </InfoGrid>
            </SectionCard>
            <SectionCard title="app.settings.password_title" icon={muted(<LockOutlinedIcon />)} subtitle={translate('app.settings.password_hint')}>
                <Button variant="outlined" startIcon={<LockOutlinedIcon />} onClick={() => setChanging(true)}>
                    {translate('app.account.menu')}
                </Button>
            </SectionCard>
            <SecurityCard />
            {!partner && <OutlookCard />}
            {changing && <ChangePasswordDialog onClose={() => setChanging(false)} />}
            {renaming && <ChangeNameDialog onClose={() => setRenaming(false)} />}
        </Stack>
    );
};

/**
 * Paramètres, in tabs: everyone's own preferences (language, theme) and
 * account (password); for admins (settings.manage) also the organization's
 * settings: what partners get of new documents, the practice catalogue and
 * the organization's own lists (partner types, client types, meeting types,
 * document categories).
 * The tab is in the address (?tab=), so each one can be linked to.
 */
export const SettingsPage = () => {
    const translate = useTranslate();
    const { permissions } = usePermissions<string[]>();
    const list = Array.isArray(permissions) ? permissions : [];
    const admin = list.includes('settings.manage');
    const partner = isPartnerUser(list);
    const [params, setParams] = useSearchParams();

    const tabs: { key: TabKey; label: string; icon: ReactNode }[] = [
        { key: 'preferences', label: 'app.settings.tab_preferences', icon: <SettingsIcon size={20} /> },
        { key: 'account', label: 'app.settings.tab_account', icon: <IdentityIcon size={20} /> },
        ...(admin
            ? [
                  { key: 'sharing' as const, label: 'app.settings.tab_sharing', icon: <DocumentsIcon size={20} /> },
                  { key: 'practices' as const, label: 'app.settings.tab_practices', icon: <PracticesIcon size={20} /> },
                  { key: 'lists' as const, label: 'app.settings.tab_lists', icon: <ListsIcon /> },
                  // The organization's own project fields (src/projectFields).
                  { key: 'project_fields' as const, label: 'app.project_fields.tab', icon: <ProjectFieldsIcon size={20} /> },
              ]
            : []),
    ];
    // ?tab=partner_types (the first list's own tab, before the lists were grouped) opens it under Listes.
    const askedTab = params.get('tab');
    const asked = askedTab === 'partner_types' ? 'lists' : askedTab;
    const tab: TabKey = tabs.find((item) => item.key === asked)?.key ?? 'preferences';
    const askedList = params.get('list') ?? (askedTab === 'partner_types' ? 'partner_types' : null);
    const orgList: OrgListKey = ORG_LIST_KEYS.find((key) => key === askedList) ?? 'partner_types';
    const setTab = (next: TabKey, nextList?: OrgListKey) =>
        setParams(
            (current) => {
                const updated = new URLSearchParams(current);
                if (next === 'preferences') updated.delete('tab');
                else updated.set('tab', next);
                if (next === 'lists') updated.set('list', nextList ?? orgList);
                else updated.delete('list');
                return updated;
            },
            { replace: true },
        );

    return (
        <Box sx={{ pt: 1 }}>
            <Title title="app.settings.title" />
            <Stack gap={0.5} sx={{ mb: 1.5 }}>
                <Typography variant="h5" component="h1">
                    {translate('app.settings.title')}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                    {translate(admin ? 'app.settings.subtitle' : 'app.settings.subtitle_personal')}
                </Typography>
            </Stack>
            <ResponsiveTabs
                value={tab}
                onChange={(value) => setTab(value as TabKey)}
                tiles={tabs.map((item) => ({ value: item.key, label: translate(item.label), icon: item.icon }))}
                variant="scrollable"
                scrollButtons="auto"
                allowScrollButtonsMobile
                sx={{ mb: 2.5, borderBottom: `1px solid ${tokens.divider}` }}
            >
                {tabs.map((item) => (
                    <Tab
                        key={item.key}
                        value={item.key}
                        iconPosition="start"
                        icon={<Box sx={{ display: 'flex', mr: 0.75 }}>{item.icon}</Box>}
                        label={translate(item.label)}
                    />
                ))}
            </ResponsiveTabs>
            {tab === 'preferences' && <PreferencesTab />}
            {tab === 'account' && <AccountTab partner={partner} admin={admin} />}
            {tab === 'sharing' && <SharingDefaultCard />}
            {tab === 'practices' && <PracticesCatalogue />}
            {tab === 'lists' && <OrgListsTab list={orgList} onPick={(next) => setTab('lists', next)} />}
            {tab === 'project_fields' && <ProjectFieldsEditor />}
        </Box>
    );
};
