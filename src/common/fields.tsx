import { Box, Chip, Stack } from '@mui/material';
import BusinessIcon from '@mui/icons-material/Business';
import PersonIcon from '@mui/icons-material/Person';
import { useLocaleState, useRecordContext, useTranslate } from 'react-admin';
import { STATUS_COLORS, TRI_STATE_COLORS, type EligibilityState, type ProducerKind, type ProducerStatus } from '../domain';
import { formatTonnes } from '../lib/format';

// Field components take `source` and `label` so Datagrid headers and Labeled
// wrappers find their translated label (resources.<resource>.fields.<source>).
type FieldProps = { source: string; label?: string };

/** A coloured dot with the status name: the colour never carries the meaning alone. */
export const StatusDot = ({ status }: { status: ProducerStatus }) => {
    const translate = useTranslate();
    return (
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
            <Box
                component="span"
                aria-hidden
                sx={{ width: 10, height: 10, borderRadius: '50%', flexShrink: 0, bgcolor: STATUS_COLORS[status] }}
            />
            <span>{translate(`app.status.${status}`)}</span>
        </Box>
    );
};

export const StatusField = ({ source }: FieldProps) => {
    const record = useRecordContext();
    const status = record?.[source] as ProducerStatus | undefined;
    return status ? <StatusDot status={status} /> : null;
};

export const KindField = ({ source }: FieldProps) => {
    const record = useRecordContext();
    const translate = useTranslate();
    const kind = record?.[source] as ProducerKind | undefined;
    if (!kind) return null;
    const Icon = kind === 'company' ? BusinessIcon : PersonIcon;
    return (
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, color: 'text.secondary' }}>
            <Icon fontSize="small" aria-hidden />
            <span>{translate(`app.kind.${kind}`)}</span>
        </Box>
    );
};

/** A code stored in the database, shown through its i18n label (app.<group>.<code>). */
export const CodeField = ({ source, group }: FieldProps & { group: string }) => {
    const record = useRecordContext();
    const translate = useTranslate();
    const code = record?.[source] as string | undefined;
    return code ? <span>{translate(`app.${group}.${code}`)}</span> : null;
};

export const CodeListField = ({ source, group }: FieldProps & { group: string }) => {
    const record = useRecordContext();
    const translate = useTranslate();
    const codes = (record?.[source] as string[] | undefined) ?? [];
    if (codes.length === 0) return null;
    return (
        <Stack direction="row" gap={0.5} flexWrap="wrap">
            {codes.map((code) => (
                <Chip key={code} size="small" variant="outlined" label={translate(`app.${group}.${code}`)} />
            ))}
        </Stack>
    );
};

/** Kilograms in the database, tonnes on screen. */
export const TonnesField = ({ source }: FieldProps) => {
    const record = useRecordContext();
    const [locale] = useLocaleState();
    const kilograms = record?.[source];
    if (typeof kilograms !== 'number' && typeof kilograms !== 'string') return null;
    return <span>{formatTonnes(Number(kilograms), locale)}</span>;
};

/** Oui / non / en attente (/ NA): a coloured dot and the word, as in the program's sheets. */
export const TriStateDot = ({ value, emptyText = '—' }: { value: string | null | undefined; emptyText?: string }) => {
    const translate = useTranslate();
    if (!value) {
        return (
            <Box component="span" sx={{ color: 'text.disabled' }}>
                {emptyText}
            </Box>
        );
    }
    const color = TRI_STATE_COLORS[value as EligibilityState] ?? '#868d96';
    return (
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.6, whiteSpace: 'nowrap' }}>
            <Box component="span" aria-hidden sx={{ width: 9, height: 9, borderRadius: '50%', flexShrink: 0, bgcolor: color }} />
            <span>{translate(`app.tri_state.${value}`, { _: value })}</span>
        </Box>
    );
};

/** A status as a tinted chip: the colour and the word together. */
export const ToneChip = ({ color, label, size = 'small' }: { color: string; label: string; size?: 'small' | 'medium' }) => (
    <Chip
        size={size}
        label={
            <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
                <Box component="span" aria-hidden sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: color }} />
                {label}
            </Box>
        }
        sx={{ bgcolor: `${color}1a`, border: `1px solid ${color}55`, color: 'text.primary' }}
    />
);
