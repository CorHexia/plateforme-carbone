import { Chip, Stack } from '@mui/material';
import { DateInput, SelectInput, TextInput, maxLength, useLocaleState, useRecordContext, useTranslate } from 'react-admin';
import { DecimalInput } from '../common/DecimalInput';
import { InlineEditSection } from '../common/InlineEditSection';
import { FormGrid, Info, InfoGrid, SectionCard } from '../common/SectionCard';
import { ProjectFieldsIcon } from './ProjectFieldsIcon';
import { LIMITS, formatFieldValue, hasValue, useProjectFields, valuesOf, type ProjectField } from './projectFields';

// A project's custom fields: a card on its page (read, then edited in place
// by those who manage projects) and one on the new project form. Only the
// fields still offered are on the form; an archived field that holds a value
// is still shown, marked. The database checks each value (20261214130100).

const sourceOf = (field: ProjectField) => `custom_values.${field.id}`;

const numberRange = (value: unknown) => (typeof value === 'number' && Math.abs(value) >= LIMITS.number ? 'app.project_fields.number_range' : undefined);

const dateRange = (value: unknown) => {
    if (!value) return undefined;
    const year = Number(String(value).slice(0, 4));
    return year >= 1900 && year <= 2199 ? undefined : 'app.project_fields.date_range';
};

const FieldInput = ({ field }: { field: ProjectField }) => {
    const translate = useTranslate();
    const record = useRecordContext();
    // Without a hint, the line under the input stays (for an error), as on the app's other forms: the rows line up.
    const props = { source: sourceOf(field), label: field.name, helperText: field.description || undefined };
    switch (field.field_type) {
        case 'number':
            // The app's own number input: "12 500,5" in French, "12500.5" in English.
            return <DecimalInput {...props} allowNegative validate={numberRange} />;
        case 'date':
            return <DateInput {...props} validate={dateRange} size="medium" />;
        case 'list': {
            // A choice taken out of the list since it was given: still the project's value, shown as such.
            const current = valuesOf(record)[field.id];
            const kept =
                typeof current === 'string' && current !== '' && !field.choices.includes(current)
                    ? [{ id: current, name: translate('app.project_fields.removed_choice', { value: current }) }]
                    : [];
            return (
                <SelectInput {...props} choices={[...field.choices.map((choice) => ({ id: choice, name: choice })), ...kept]} translateChoice={false} emptyText="—" />
            );
        }
        default:
            return <TextInput {...props} validate={maxLength(LIMITS.text)} />;
    }
};

/** The inputs of the fields offered on projects, two per row on wide screens. */
export const CustomFieldInputs = ({ fields }: { fields: ProjectField[] }) => (
    <FormGrid>
        {fields.map((field) => (
            <FieldInput key={field.id} field={field} />
        ))}
    </FormGrid>
);

const CustomFieldsView = ({ fields, values }: { fields: ProjectField[]; values: Record<string, unknown> }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    return (
        <InfoGrid>
            {fields.map((field) => (
                <Info key={field.id} label={field.name}>
                    {hasValue(values[field.id]) ? (
                        <Stack direction="row" gap={0.75} alignItems="center" flexWrap="wrap" component="span">
                            <span>{formatFieldValue(field, values[field.id], locale)}</span>
                            {!field.active && <Chip size="small" variant="outlined" label={translate('app.project_fields.archived')} sx={{ height: 20, fontSize: 11.5 }} />}
                        </Stack>
                    ) : null}
                </Info>
            ))}
        </InfoGrid>
    );
};

/** The card on a project's page; nothing when the organization has no field. */
export const ProjectCustomFieldsSection = () => {
    const record = useRecordContext();
    const { fields, active } = useProjectFields();
    const values = valuesOf(record);
    const shown = fields.filter((field) => field.active || hasValue(values[field.id]));
    if (!record || shown.length === 0) return null;
    const filled = shown.some((field) => hasValue(values[field.id]));
    return (
        <InlineEditSection
            title="app.project_fields.section"
            icon={<ProjectFieldsIcon />}
            view={<CustomFieldsView fields={shown} values={values} />}
            form={<CustomFieldInputs fields={active} />}
            // Nothing filled in yet: the card folds to one line ("Non renseigné", and "Ajouter" for those who may).
            fields={filled ? undefined : []}
            disabled={active.length === 0}
        />
    );
};

/** The card on the new project form; nothing when no field is offered. */
export const ProjectCustomFieldsCard = () => {
    const translate = useTranslate();
    const { active } = useProjectFields();
    if (active.length === 0) return null;
    return (
        <SectionCard title="app.project_fields.section" subtitle={translate('app.project_empty.optional')} icon={<ProjectFieldsIcon />} sx={{ gridColumn: '1 / -1' }}>
            <CustomFieldInputs fields={active} />
        </SectionCard>
    );
};
