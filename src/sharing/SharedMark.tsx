import { Box, Tooltip } from '@mui/material';
import HandshakeOutlinedIcon from '@mui/icons-material/HandshakeOutlined';
import { useRecordContext, useTranslate } from 'react-admin';
import { tint, tokens } from '../theme';

/** "Partagé · 2" next to a document partners see; nothing when it is the team's alone. */
export const SharedMark = ({ count, compact = false }: { count: number; compact?: boolean }) => {
    const translate = useTranslate();
    if (!count) return null;
    return (
        <Tooltip title={translate('app.sharing.shared_with', { smart_count: count })} disableInteractive>
            <Box
                component="span"
                sx={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 0.5,
                    px: 0.75,
                    py: '1px',
                    borderRadius: 999,
                    fontSize: 12,
                    fontWeight: 700,
                    lineHeight: 1.5,
                    whiteSpace: 'nowrap',
                    color: 'primary.main',
                    bgcolor: tint(tokens.primary, 12, tokens.paper),
                }}
            >
                <HandshakeOutlinedIcon sx={{ fontSize: 14 }} />
                {compact ? count : translate('app.sharing.mark', { smart_count: count })}
            </Box>
        </Tooltip>
    );
};

/** The mark, as a list column (documents embed their shares: see the data provider). */
export const SharedField = (_props: { label?: string }) => {
    const record = useRecordContext<{ shares?: unknown[] }>();
    return <SharedMark count={record?.shares?.length ?? 0} />;
};
