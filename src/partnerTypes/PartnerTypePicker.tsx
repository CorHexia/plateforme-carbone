import { useTranslate } from 'react-admin';
import { OptionTilesInput } from '../orgLists/OptionTiles';

/** partners.partner_types in a react-admin form: the organization's types as tiles, several at once. */
export const PartnerTypesInput = ({ source = 'partner_types' }: { source?: string }) => {
    const translate = useTranslate();
    return <OptionTilesInput list="partner_types" source={source} label={translate('resources.partners.fields.partner_types')} />;
};
