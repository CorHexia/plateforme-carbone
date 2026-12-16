import type { ReactNode } from 'react';
import { Box, ButtonBase, Typography } from '@mui/material';
import { useTranslate } from 'react-admin';
import { CalendarIcon, DocumentsIcon, ExternalPartiesIcon, FarmsIcon, PartnersIcon } from '../icons';
import { tint, tokens } from '../theme';
import { OrgListEditor } from './OrgListEditor';
import { ORG_LIST_KEYS, ORG_LISTS, useOrgList, type OrgListKey } from './orgLists';

// Paramètres → Listes: the organization's own lists, one at a time. The lists
// are cards above the editor (two per row on a phone); the one shown is in
// the address (?list=), so each can be linked to.

export const ORG_LIST_ICONS: Record<OrgListKey, ReactNode> = {
    partner_types: <PartnersIcon />,
    external_party_types: <ExternalPartiesIcon />,
    client_types: <FarmsIcon />,
    event_types: <CalendarIcon />,
    document_categories: <DocumentsIcon />,
};

const ListCard = ({ list, on, onPick }: { list: OrgListKey; on: boolean; onPick: () => void }) => {
    const translate = useTranslate();
    const { types } = useOrgList(list);
    const offered = types.filter((type) => type.active).length;
    return (
        <ButtonBase
            onClick={onPick}
            aria-pressed={on}
            focusRipple
            sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'flex-start',
                gap: 1.25,
                p: 1.25,
                textAlign: 'left',
                borderRadius: '14px',
                border: `1.5px solid ${on ? tokens.primary : tokens.border}`,
                bgcolor: on ? tint(tokens.primary, 8, tokens.paper) : tokens.paper,
                '&:hover': { borderColor: on ? tokens.primary : tokens.borderStrong },
            }}
        >
            <Box sx={{ display: 'grid', placeItems: 'center', width: 36, height: 36, borderRadius: '10px', bgcolor: tokens.surface, flexShrink: 0 }}>
                {ORG_LIST_ICONS[list]}
            </Box>
            <Box sx={{ minWidth: 0 }}>
                <Typography variant="body2" sx={{ fontWeight: 700, lineHeight: 1.25 }}>
                    {translate(`${ORG_LISTS[list].texts}.title`)}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                    {translate('app.org_lists.count', { smart_count: offered })}
                </Typography>
            </Box>
        </ButtonBase>
    );
};

export const OrgListsTab = ({ list, onPick }: { list: OrgListKey; onPick: (list: OrgListKey) => void }) => {
    const translate = useTranslate();
    return (
        <Box>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5, maxWidth: 820 }}>
                {translate('app.org_lists.intro')}
            </Typography>
            <Box
                role="group"
                aria-label={translate('app.settings.tab_lists')}
                sx={{ display: 'grid', gap: 1, mb: 2.5, gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: `repeat(${ORG_LIST_KEYS.length}, minmax(0, 1fr))` } }}
            >
                {ORG_LIST_KEYS.map((key) => (
                    <ListCard key={key} list={key} on={key === list} onPick={() => onPick(key)} />
                ))}
            </Box>
            <OrgListEditor key={list} list={list} icon={ORG_LIST_ICONS[list]} />
        </Box>
    );
};
