import { Alert } from '@mui/material';
import { useGetList, useTranslate, type RaRecord } from 'react-admin';
import { fold } from '../search/text';

// Creating from a picker makes doubles easy: the picker hides what is
// inactive or already taken, so a name that "is not there" may well exist.
// The dialog says so under the name; nothing forbids two records of one name.

const tidy = (text: unknown) => fold(String(text ?? '')).replace(/\s+/g, ' ').trim();

/** The record that already bears that name (accents, capitals and spaces aside), if any. */
export const useSameName = <T extends RaRecord>(resource: string, field: string, name: unknown, filter?: Record<string, unknown>, perPage = 1000): T | null => {
    const { data = [] } = useGetList<T>(resource, { pagination: { page: 1, perPage }, sort: { field, order: 'ASC' }, filter });
    const wanted = tidy(name);
    if (wanted.length < 2) return null;
    return data.find((record) => tidy(record[field]) === wanted) ?? null;
};

/** "Un partenaire porte déjà ce nom : Laiterie Boréale (inactif)…", under the name being typed. */
export const SameNameNotice = ({
    kind,
    name,
    detail,
}: {
    kind: 'partner' | 'producer' | 'farm' | 'external_party';
    name: string;
    /** What explains it was not offered ("inactif"). */
    detail?: string;
}) => {
    const translate = useTranslate();
    return (
        <Alert severity="warning" sx={{ mb: 2, py: 0.25 }}>
            {translate(`app.quick_create.same_name.${kind}`, { name: detail ? `${name} (${detail})` : name })}
        </Alert>
    );
};
