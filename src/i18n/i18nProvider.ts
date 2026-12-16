import polyglotI18nProvider from 'ra-i18n-polyglot';
import { fr } from './fr';

// French by default; react-admin remembers the language a user picks. English
// is fetched when it is chosen (and at start for someone who chose it): most
// people never load it.
export const i18nProvider = polyglotI18nProvider(
    (locale) => (locale === 'en' ? import('./en').then((module) => module.en) : fr),
    'fr',
    [
        { locale: 'fr', name: 'Français' },
        { locale: 'en', name: 'English' },
    ],
);
