import { Autocomplete, Box, Chip, TextField } from '@mui/material';
import { InputHelperText, useInput, useTranslate } from 'react-admin';
import { MAX_TAGS, MAX_TAG_LENGTH, cleanTags, useLibraryTags } from './library';

/** The tags of an entry: at most 20, each at most 40 characters (the database keeps the same limits). */
const withinLimits = (value: unknown) => {
    const tags = Array.isArray(value) ? (value as string[]) : [];
    if (tags.length > MAX_TAGS) return { message: 'app.library.error_tags_count', args: { max: MAX_TAGS } };
    if (tags.some((tag) => tag.length > MAX_TAG_LENGTH)) return { message: 'app.library.error_tag_length', args: { max: MAX_TAG_LENGTH } };
    return undefined;
};

/**
 * Free tags, typed and confirmed with Enter or a comma, with the ones already in use offered as suggestions
 * (read from the library itself: nothing else is loaded). Cleaned as the database does: lower case, no duplicate.
 */
export const TagsInput = ({ source = 'tags', label = 'app.library.tags' }: { source?: string; label?: string }) => {
    const translate = useTranslate();
    const known = useLibraryTags();
    const { field, fieldState } = useInput({ source, defaultValue: [], validate: withinLimits });
    const value: string[] = Array.isArray(field.value) ? field.value : [];
    const invalid = fieldState.invalid && Boolean(fieldState.error);
    const name = translate(label);

    return (
        <Box className={`ra-input ra-input-${source}`} data-label={name} sx={{ mb: 2 }}>
            <Autocomplete
                multiple
                freeSolo
                autoSelect
                size="small"
                options={known.map((tag) => tag.name).filter((tag) => !value.includes(tag))}
                value={value}
                onChange={(_event, next) => {
                    // What was typed may hold several tags ("eau, sol"); what was there before stays as it was.
                    const before = new Set(value);
                    field.onChange(cleanTags((next as string[]).flatMap((tag) => (before.has(tag) ? [tag] : tag.split(/[,;]/)))));
                }}
                onBlur={field.onBlur}
                renderTags={(tags, getTagProps) =>
                    tags.map((tag, index) => {
                        const { key, ...props } = getTagProps({ index });
                        return <Chip key={key} size="small" label={tag} {...props} />;
                    })
                }
                renderInput={(params) => (
                    <TextField
                        {...params}
                        inputRef={field.ref}
                        label={name}
                        placeholder={translate('app.library.tags_placeholder')}
                        error={invalid}
                        helperText={<InputHelperText error={invalid ? fieldState.error?.message : undefined} helperText="app.library.tags_hint" />}
                    />
                )}
                noOptionsText={translate('app.library.tags_none')}
            />
        </Box>
    );
};
