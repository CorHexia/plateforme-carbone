import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Autocomplete, Box, InputAdornment, TextField, Typography } from '@mui/material';
import {
    FieldTitle,
    InputHelperText,
    TextInput,
    maxLength,
    required,
    useInput,
    useLocaleState,
    useTranslate,
    type Validator,
} from 'react-admin';
import { useFormContext, useWatch } from 'react-hook-form';
import { PINNED_COUNTRIES, canShowFlags, countryCodes, countryName, filterCountries, flagEmoji } from './countries';
import { findPlace, searchPlaces, usePlaces, type Place } from './places';
import { filterRegions, findRegion, postalCodeMismatch, provinceOfPostalCode, regionName, regionsOf, tidyPostalCode, type Region } from './regions';

// The address of a producer, a partner or a farm. The country comes first
// because it shapes the rest: Canada (the default) suggests its provinces and
// municipalities and checks postal codes, the United States its states; any
// other country is typed freely. Picking or typing a known municipality, or a
// postal code, fills in the province.

const EMPTY_POPUP = { '&:empty': { display: 'none' } }; // free text with nothing to suggest
const WIDE_POPUP = { minWidth: 280 }; // the city and province fields can be narrow

/** The country, picked by name in either language or by code. */
const CountryInput = () => {
    const [locale] = useLocaleState();
    const { field, fieldState, id, isRequired } = useInput({ source: 'country_code', validate: required() });
    const code: string | null = field.value || null;
    const codes = useMemo(() => countryCodes(locale, code), [locale, code]);
    const flags = canShowFlags();

    return (
        <Autocomplete
            id={id}
            options={codes}
            value={code}
            onChange={(_event, next) => field.onChange(next)}
            disableClearable={Boolean(code)}
            autoHighlight
            getOptionLabel={(option) => countryName(option, locale)}
            filterOptions={(options, state) => filterCountries(options, state.inputValue)}
            renderOption={({ key, ...props }, option) => (
                <Box component="li" key={key} {...props} data-pinned={PINNED_COUNTRIES.includes(option) || undefined} sx={{ gap: 1.25 }}>
                    {flags && (
                        <Box component="span" aria-hidden sx={{ fontSize: 20, lineHeight: 1 }}>
                            {flagEmoji(option)}
                        </Box>
                    )}
                    {countryName(option, locale)}
                </Box>
            )}
            slotProps={{
                // A line under Canada, the United States and France, above the other countries.
                listbox: { sx: { '& li[data-pinned] + li:not([data-pinned])': { borderTop: 1, borderColor: 'divider' } } },
            }}
            renderInput={(params) => (
                <TextField
                    {...params}
                    className="ra-input ra-input-country_code"
                    label={<FieldTitle source="country_code" isRequired={isRequired} />}
                    inputRef={field.ref}
                    onBlur={field.onBlur}
                    error={fieldState.invalid}
                    helperText={<InputHelperText error={fieldState.error?.message} />}
                    slotProps={{
                        input: {
                            ...params.InputProps,
                            startAdornment:
                                flags && code ? (
                                    <InputAdornment position="start" sx={{ ml: 0.5, mr: 0, fontSize: 20 }}>
                                        {flagEmoji(code)}
                                    </InputAdornment>
                                ) : undefined,
                        },
                    }}
                />
            )}
        />
    );
};

type SuggestInputProps<T> = {
    source: string;
    /** i18n key; the resource's field label otherwise. */
    label?: string;
    options: T[];
    /** What the field holds once the option is picked. */
    optionText: (option: T) => string;
    optionKey: (option: T) => string;
    filter: (options: T[], query: string) => T[];
    renderOption: (option: T) => ReactNode;
    onPick?: (option: T) => void;
    /** On leaving the field, with what was typed. */
    onCommit?: (text: string) => void;
    validate?: Validator | Validator[];
    helperText?: ReactNode;
};

/** A text field with suggestions: anything can be typed, a suggestion can be picked. */
const SuggestInput = <T,>({
    source,
    label,
    options,
    optionText,
    optionKey,
    filter,
    renderOption,
    onPick,
    onCommit,
    validate,
    helperText,
}: SuggestInputProps<T>) => {
    const { field, fieldState, id, isRequired } = useInput({ source, validate });
    const text = typeof field.value === 'string' ? field.value : '';
    const textOf = (option: T | string) => (typeof option === 'string' ? option : optionText(option));

    return (
        <Autocomplete<T, false, false, true>
            id={id}
            freeSolo
            options={options}
            // The field's text is the input's text, also when it is set from
            // elsewhere (a municipality fills in the province).
            value={text || null}
            inputValue={text}
            onInputChange={(_event, next) => {
                if (next !== text) field.onChange(next);
            }}
            onChange={(_event, next) => {
                if (next === null || typeof next === 'string') return;
                field.onChange(optionText(next));
                onPick?.(next);
            }}
            getOptionLabel={textOf}
            getOptionKey={(option) => (typeof option === 'string' ? option : optionKey(option))}
            isOptionEqualToValue={(option, value) => optionText(option) === textOf(value)}
            filterOptions={(list, state) => filter(list, state.inputValue)}
            renderOption={({ key, ...props }, option) => (
                <li key={key} {...props}>
                    {renderOption(option)}
                </li>
            )}
            slotProps={{ paper: { sx: EMPTY_POPUP }, popper: { placement: 'bottom-start', sx: WIDE_POPUP } }}
            renderInput={(params) => (
                <TextField
                    {...params}
                    className={`ra-input ra-input-${source}`}
                    label={<FieldTitle source={source} label={label} isRequired={isRequired} />}
                    inputRef={field.ref}
                    onBlur={() => {
                        onCommit?.(text);
                        field.onBlur();
                    }}
                    error={fieldState.invalid}
                    helperText={<InputHelperText error={fieldState.error?.message} helperText={helperText} />}
                />
            )}
        />
    );
};

const Suggestion = ({ title, detail }: { title: string; detail?: string }) => (
    <Box sx={{ minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
            {title}
        </Typography>
        {detail && (
            <Typography variant="caption" color="text.secondary" component="p" noWrap>
                {detail}
            </Typography>
        )}
    </Box>
);

// The format of the country's postal codes (Canada, United States, France).
const validatePostalCode: Validator = (value, values) => {
    const example = typeof value === 'string' && value.trim() ? postalCodeMismatch(values?.country_code, value) : undefined;
    return example ? { message: 'app.address.postal_code_format', args: { example } } : undefined;
};

/** Upper case as it is typed; a full Canadian code gets its space ("J2R1B5" → "J2R 1B5"). */
const PostalCodeInput = ({ country, province, onCommit }: { country?: string; province?: Region; onCommit: (code: string) => void }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const { field, fieldState, id, isRequired } = useInput({
        source: 'postal_code',
        validate: [maxLength(20), validatePostalCode],
        parse: (value: string) => {
            const upper = value.toUpperCase();
            return /^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(upper) && country === 'CA' ? tidyPostalCode('CA', upper) : upper || null;
        },
    });
    const text = typeof field.value === 'string' ? field.value : '';
    const coded = country === 'CA' ? provinceOfPostalCode(text) : undefined;
    // Not an error: a few places near a border get their mail from the next province.
    const elsewhere = coded && province && coded.code !== province.code ? coded : undefined;

    return (
        <TextField
            id={id}
            name={field.name}
            inputRef={field.ref}
            value={text}
            onChange={field.onChange}
            onBlur={() => {
                const tidy = tidyPostalCode(country, text);
                if (tidy !== text) field.onChange(tidy);
                onCommit(tidy);
                field.onBlur();
            }}
            className="ra-input ra-input-postal_code"
            label={<FieldTitle source="postal_code" label={country === 'US' ? 'app.address.zip_code' : undefined} isRequired={isRequired} />}
            error={fieldState.invalid}
            helperText={
                <InputHelperText
                    error={fieldState.error?.message}
                    helperText={
                        elsewhere ? (
                            <Box component="span" sx={{ color: 'warning.main' }}>
                                {translate('app.address.postal_code_province', { province: regionName(elsewhere, locale) })}
                            </Box>
                        ) : undefined
                    }
                />
            }
            slotProps={{ htmlInput: { maxLength: 20 } }}
        />
    );
};

/**
 * Country, street (one or two lines), city, province and postal code. The
 * fields are the records' own columns: country_code, address_line1,
 * address_line2, city, region, postal_code.
 */
export const AddressFields = ({ line2 = true }: { line2?: boolean }) => {
    const [locale] = useLocaleState();
    const { getFieldState, getValues, setValue, trigger } = useFormContext();
    const [country, region] = useWatch({ name: ['country_code', 'region'] }) as [string | undefined, string | null | undefined];
    const canadian = country === 'CA';
    const places = usePlaces(canadian);
    const regions = useMemo(() => regionsOf(country, locale), [country, locale]);
    const province = canadian ? findRegion('CA', region) : undefined;

    const set = (source: string, value: string | null) => setValue(source, value, { shouldDirty: true });
    /** A municipality's or a postal code's province, when none is chosen yet. */
    const fillProvince = (code: string) => {
        const found = findRegion('CA', code);
        if (found && !findRegion('CA', getValues('region'))) set('region', regionName(found, locale));
    };

    // Changing country: a province or state of the previous one can't be
    // right, and the postal code is checked against the new format.
    const previousCountry = useRef(country);
    useEffect(() => {
        if (previousCountry.current === country) return;
        if (findRegion(previousCountry.current, getValues('region'))) set('region', null);
        if (getFieldState('postal_code').error) trigger('postal_code');
        previousCountry.current = country;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [country]);

    return (
        <>
            <CountryInput />
            <TextInput source="address_line1" validate={maxLength(200)} />
            {line2 && <TextInput source="address_line2" validate={maxLength(200)} />}
            <Box
                sx={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 160px), 1fr))',
                    columnGap: 2,
                    '& .ra-input': { m: 0, mb: 1 },
                }}
            >
                <SuggestInput<Place>
                    source="city"
                    options={places ?? []}
                    optionText={(place) => place.name}
                    optionKey={(place) => `${place.province}|${place.area}|${place.name}`}
                    filter={(list, query) => searchPlaces(list, query, province?.code)}
                    renderOption={(place) => (
                        <Suggestion title={place.name} detail={[place.area, province ? null : place.province].filter(Boolean).join(' · ')} />
                    )}
                    onPick={(place) => fillProvince(place.province)}
                    onCommit={(text) => {
                        // "st-hyacinthe" → "Saint-Hyacinthe", in Québec.
                        const place = places && findPlace(places, text, province?.code);
                        if (!place) return;
                        if (place.name !== text) set('city', place.name);
                        fillProvince(place.province);
                    }}
                    validate={maxLength(100)}
                />
                <SuggestInput<Region>
                    source="region"
                    label={canadian ? 'app.address.province' : country === 'US' ? 'app.address.state' : undefined}
                    options={regions}
                    optionText={(item) => regionName(item, locale)}
                    optionKey={(item) => item.code}
                    filter={filterRegions}
                    renderOption={(item) => (
                        <Box sx={{ display: 'flex', width: '100%', gap: 2, alignItems: 'baseline' }}>
                            <Typography variant="body2" sx={{ flex: 1, fontWeight: 600 }} noWrap>
                                {regionName(item, locale)}
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                                {item.code}
                            </Typography>
                        </Box>
                    )}
                    onCommit={(text) => {
                        // "qc", "quebec" → "Québec"
                        const found = findRegion(country, text);
                        if (found && regionName(found, locale) !== text) set('region', regionName(found, locale));
                    }}
                    validate={maxLength(100)}
                />
                <PostalCodeInput
                    country={country}
                    province={province}
                    onCommit={(code) => {
                        const coded = canadian ? provinceOfPostalCode(code) : undefined;
                        if (coded) fillProvince(coded.code);
                    }}
                />
            </Box>
        </>
    );
};
