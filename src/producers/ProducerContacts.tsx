import { useState, type ReactNode } from 'react';
import { Avatar, Box, Button, Chip, Link, Stack, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import MailOutlineIcon from '@mui/icons-material/MailOutline';
import PhoneOutlinedIcon from '@mui/icons-material/PhoneOutlined';
import StarRoundedIcon from '@mui/icons-material/StarRounded';
import { useCanAccess, useGetList, useLocaleState, useRecordContext, useTranslate } from 'react-admin';
import { EditPencil } from '../common/InlineEditSection';
import { SectionCard } from '../common/SectionCard';
import { CONTACT_ROLES } from '../domain';
import { TeamIcon } from '../icons';
import { formatPercent } from '../lib/format';
import { colorFor, initials } from '../lib/people';
import { tint, tokens } from '../theme';
import { ContactDialog, type ContactRow } from './ContactDialog';

const roleRank = (row: ContactRow) => (row.role ? CONTACT_ROLES.indexOf(row.role) : CONTACT_ROLES.length);

/** The primary contact first, then owners (largest share first), then by role and name. */
const byImportance = (a: ContactRow, b: ContactRow) =>
    Number(b.is_primary) - Number(a.is_primary) ||
    roleRank(a) - roleRank(b) ||
    Number(b.ownership_share ?? 0) - Number(a.ownership_share ?? 0) ||
    a.full_name.localeCompare(b.full_name);

const ContactLine = ({ href, icon, text }: { href: string; icon: ReactNode; text: string }) => (
    <Link href={href} underline="hover" sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0, typography: 'body2' }}>
        {icon}
        <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {text}
        </Box>
    </Link>
);

const ContactCard = ({ contact, locale, onEdit }: { contact: ContactRow; locale: string; onEdit?: () => void }) => {
    const translate = useTranslate();
    const role = contact.role ? translate(`app.contact_role.${contact.role}`) : null;
    const share = contact.ownership_share != null ? formatPercent(Number(contact.ownership_share) / 100, locale, 2) : null;
    return (
        <Box
            sx={{
                p: 1.75,
                borderRadius: 3,
                border: `1px solid ${contact.is_primary ? tint(tokens.primary, 45, tokens.divider) : tokens.divider}`,
                bgcolor: contact.is_primary ? tint(tokens.primary, 5, tokens.paper) : 'background.paper',
                minWidth: 0,
            }}
        >
            <Stack direction="row" gap={1.5} alignItems="flex-start">
                <Avatar sx={{ width: 42, height: 42, fontSize: 15, fontWeight: 700, bgcolor: colorFor(contact.id), color: '#fff' }}>
                    {initials(contact.full_name)}
                </Avatar>
                <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography sx={{ fontWeight: 700, lineHeight: 1.3, wordBreak: 'break-word' }}>{contact.full_name}</Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.35 }}>
                        {[role, share].filter(Boolean).join(' · ') || translate('app.contacts.no_role')}
                    </Typography>
                    {contact.is_primary && (
                        <Chip
                            size="small"
                            color="primary"
                            variant="outlined"
                            icon={<StarRoundedIcon />}
                            label={translate('app.contacts.primary')}
                            sx={{ mt: 0.75, height: 22, fontSize: 11.5, fontWeight: 700 }}
                        />
                    )}
                </Box>
                {onEdit && <EditPencil onClick={onEdit} label={translate('app.contacts.edit')} />}
            </Stack>
            {(contact.email || contact.phone) && (
                <Stack gap={0.5} sx={{ mt: 1.25, pl: { sm: 6.75 } }}>
                    {contact.email && <ContactLine href={`mailto:${contact.email}`} icon={<MailOutlineIcon sx={{ fontSize: 17 }} />} text={contact.email} />}
                    {contact.phone && <ContactLine href={`tel:${contact.phone}`} icon={<PhoneOutlinedIcon sx={{ fontSize: 17 }} />} text={contact.phone} />}
                </Stack>
            )}
            {contact.notes && (
                <Typography
                    variant="caption"
                    color="text.secondary"
                    component="p"
                    title={contact.notes}
                    sx={{ mt: 1, pl: { sm: 6.75 }, whiteSpace: 'pre-wrap', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
                >
                    {contact.notes}
                </Typography>
            )}
        </Box>
    );
};

/** The people to deal with at a producer: owners and their shares, successor, manager, accountant… */
export const ProducerContacts = () => {
    const producer = useRecordContext();
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const [editing, setEditing] = useState<ContactRow | null | undefined>(undefined);
    const { canAccess } = useCanAccess({ resource: 'producer_contacts', action: 'create' });
    const { data: rows = [] } = useGetList<ContactRow>(
        'producer_contacts',
        { filter: { producer_id: producer?.id }, pagination: { page: 1, perPage: 100 }, sort: { field: 'full_name', order: 'ASC' } },
        { enabled: Boolean(producer) },
    );
    if (!producer) return null;

    const contacts = [...rows].sort(byImportance);
    const owned = contacts.reduce((sum, contact) => sum + Number(contact.ownership_share ?? 0), 0);

    return (
        <SectionCard
            title="app.sections.contacts"
            icon={<TeamIcon tone="producers" />}
            subtitle={
                owned > 0
                    ? translate('app.contacts.shares_total', { share: formatPercent(owned / 100, locale, 2) })
                    : contacts.length === 0
                      ? translate('app.contacts.none')
                      : undefined
            }
            // No one yet: one line under the title rather than an empty block.
            contentSx={contacts.length === 0 ? { p: 0, pb: 0.75 } : undefined}
            action={
                canAccess && (
                    <Button variant="contained" startIcon={<AddIcon />} onClick={() => setEditing(null)} sx={{ flexShrink: 0 }}>
                        {/* On a phone the long label would squeeze the title. */}
                        <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>
                            {translate('app.contacts.add')}
                        </Box>
                        <Box component="span" sx={{ display: { xs: 'inline', sm: 'none' } }}>
                            {translate('ra.action.add')}
                        </Box>
                    </Button>
                )
            }
        >
            {contacts.length === 0 ? null : (
                <Box sx={{ display: 'grid', gap: 1.25, gridTemplateColumns: 'repeat(auto-fill, minmax(min(260px, 100%), 1fr))' }}>
                    {contacts.map((contact) => (
                        <ContactCard key={contact.id} contact={contact} locale={locale} onEdit={canAccess ? () => setEditing(contact) : undefined} />
                    ))}
                </Box>
            )}
            {editing !== undefined && (
                <ContactDialog
                    producerId={String(producer.id)}
                    row={editing}
                    others={contacts.filter((contact) => contact.id !== editing?.id)}
                    locale={locale}
                    onClose={() => setEditing(undefined)}
                />
            )}
        </SectionCard>
    );
};
