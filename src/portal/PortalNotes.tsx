import { Stack, Typography } from '@mui/material';
import { useGetList, useLocaleState, usePermissions, useTranslate } from 'react-admin';
import { SectionCard } from '../common/SectionCard';
import { NotesIcon } from '../icons';
import { formatDate } from '../lib/format';
import { isPartnerUser } from '../providers/access';
import { tokens } from '../theme';
import type { NoteRow } from '../notes/notes';

/**
 * The notes the team shared with this partner about a project, read only.
 * The database hands a partner's user exactly those (a note about the project,
 * shared with their partner) and nothing else of the team's notes. Nothing is
 * drawn when there are none, and in the team's preview of a portal (the
 * reader is not a partner's user: it would show their own notes, not the
 * partner's).
 */
export const PortalNotes = ({ projectId }: { projectId: string }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const { permissions } = usePermissions<string[]>();
    const partner = isPartnerUser(permissions);
    const { data = [] } = useGetList<NoteRow>(
        'notes',
        { filter: { project_id: projectId }, pagination: { page: 1, perPage: 100 }, sort: { field: 'updated_at', order: 'DESC' } },
        { enabled: partner },
    );
    if (!partner || data.length === 0) return null;
    return (
        <SectionCard title="app.notes.portal_title" icon={<NotesIcon />} subtitle={translate('app.notes.portal_hint')}>
            <Stack gap={1.75} divider={<hr style={{ width: '100%', border: 0, borderTop: `1px solid ${tokens.divider}`, margin: 0 }} />}>
                {data.map((note) => (
                    <Stack key={note.id} gap={0.5}>
                        {note.title && <Typography sx={{ fontWeight: 700 }}>{note.title}</Typography>}
                        <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                            {note.body}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                            {formatDate(new Date(note.updated_at), locale, { day: 'numeric', month: 'long', year: 'numeric' })}
                        </Typography>
                    </Stack>
                ))}
            </Stack>
        </SectionCard>
    );
};
