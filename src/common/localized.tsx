import { DateField, NumberField, useLocaleState, type DateFieldProps, type NumberFieldProps } from 'react-admin';
import { intlLocale } from '../lib/format';

// react-admin formats numbers and dates in the browser's locale; these follow
// the language chosen in the app instead.

export const LocalNumberField = (props: NumberFieldProps) => {
    const [locale] = useLocaleState();
    return <NumberField locales={intlLocale(locale)} {...props} />;
};
LocalNumberField.textAlign = 'right'; // Datagrid aligns the column from this static

/** A timestamp, shown in the user's time zone. */
export const LocalDateField = ({ showTime, ...props }: DateFieldProps) => {
    const [locale] = useLocaleState();
    return (
        <DateField
            locales={intlLocale(locale)}
            showTime={showTime}
            options={showTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' }}
            {...props}
        />
    );
};

/**
 * A calendar date (SQL `date`), shown as stored. UTC keeps "2026-03-01" from
 * becoming 28 February in Canada, which is behind UTC.
 */
export const CalendarDateField = (props: DateFieldProps) => {
    const [locale] = useLocaleState();
    return <DateField locales={intlLocale(locale)} options={{ dateStyle: 'medium', timeZone: 'UTC' }} {...props} />;
};
