import { useCallback, useState } from 'react';
import { Box, Link, Stack, Typography, type SxProps, type Theme } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import { useTranslate, type Identifier } from 'react-admin';
import { fold } from '../search/text';
import { tint, tokens } from '../theme';

// What a picker shows to create the record it lacks: a last line in its list
// ("Créer « Agro Estrie »" once a name is typed, "Nouveau partenaire" before),
// and a link under the field for those who have not opened the list.

/** The kinds of record a picker can create on the spot; `verifier` is an external party of that type. */
export type QuickKind = 'partner' | 'producer' | 'farm' | 'external_party' | 'verifier';

/** The id of the list's "create" line: never a record's. */
export const CREATE_ID = '@@create';

export const isCreateOption = (option: unknown): boolean =>
    typeof option === 'object' && option !== null && (option as { id?: unknown }).id === CREATE_ID;

/** What was typed when the "create" line was chosen: the new record's name to start from. */
export const typedOf = (option: unknown, field: string = 'name'): string => {
    const text = (option as Record<string, unknown> | null)?.[field];
    return typeof text === 'string' ? text.trim() : '';
};

const plain = (text: unknown) => fold(String(text ?? '')).replace(/\s+/g, ' ').trim();

/**
 * The list's options, then its "create" line. It carries what is typed, in
 * `field` (where the picker reads its labels), so the line reads "Créer
 * « Agro Estrie »" and the dialog starts from that name. When an option
 * already bears that very name, the line only offers a new record, without
 * the name: it never invites a double. `more` completes the line in the
 * shape of the picker's options.
 */
export const withCreateOption = <T,>(options: T[], typed: string, field: keyof T & string, more?: Partial<T>): T[] => {
    const name = typed.trim();
    const taken = name !== '' && options.some((option) => plain(option[field]) === plain(name));
    return [...options, { ...more, id: CREATE_ID, [field]: taken ? '' : name } as T];
};

/** The "create" line of a picker's list. */
export const CreateOptionLine = ({ kind, typed }: { kind: QuickKind; typed?: string }) => {
    const translate = useTranslate();
    const name = (typed ?? '').trim();
    const what = translate(`app.quick_create.new.${kind}`);
    return (
        <Stack direction="row" gap={1.25} alignItems="center" sx={{ minWidth: 0, color: 'primary.main' }}>
            <Box
                aria-hidden
                sx={{
                    width: 30,
                    height: 30,
                    flexShrink: 0,
                    display: 'grid',
                    placeItems: 'center',
                    borderRadius: '9px',
                    bgcolor: tint(tokens.primary, 10),
                    border: `1px dashed ${tint(tokens.primary, 55)}`,
                }}
            >
                <AddRoundedIcon sx={{ fontSize: 20 }} />
            </Box>
            <Box sx={{ minWidth: 0 }}>
                <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap>
                    {name ? translate('app.quick_create.create_named', { name }) : what}
                </Typography>
                <Typography variant="caption" color="text.secondary" component="p" noWrap>
                    {name ? what : translate('app.quick_create.here')}
                </Typography>
            </Box>
        </Stack>
    );
};

/** Under a picker: "Nouveau partenaire", which opens the dialog. A button, so it never submits the form around it. */
export const CreateLink = ({
    kind,
    label,
    onClick,
    sx,
}: {
    kind: QuickKind;
    /** Other words than "Nouveau …". */
    label?: string;
    onClick: () => void;
    sx?: SxProps<Theme>;
}) => {
    const translate = useTranslate();
    return (
        <Link
            component="button"
            type="button"
            underline="hover"
            onClick={onClick}
            sx={[
                { display: 'inline-flex', alignItems: 'center', gap: 0.25, fontSize: 'inherit', fontWeight: 700, whiteSpace: 'nowrap', verticalAlign: 'baseline' },
                ...(Array.isArray(sx) ? sx : [sx]),
            ]}
        >
            <AddRoundedIcon sx={{ fontSize: '1.15em' }} />
            {translate(label ?? `app.quick_create.new.${kind}`)}
        </Link>
    );
};

/**
 * The records created from a picker since it is on screen, offered and shown
 * at once: the list behind is read again, but a moment later, and a picked id
 * that is not among the options would show as an empty field.
 */
export const useCreated = <T extends { id: Identifier }>() => {
    const [created, setCreated] = useState<T[]>([]);
    const add = useCallback(
        (...records: T[]) => setCreated((list) => [...list.filter((item) => !records.some((record) => String(record.id) === String(item.id))), ...records]),
        [],
    );
    /** The list read from the database, then what it does not hold yet. */
    const merge = useCallback(
        (list: T[]): T[] => {
            if (created.length === 0) return list;
            const known = new Set(list.map((item) => String(item.id)));
            return [...list, ...created.filter((record) => !known.has(String(record.id)))];
        },
        [created],
    );
    return { created, add, merge };
};
