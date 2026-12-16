import polyglotI18nProvider from 'ra-i18n-polyglot';
import type { TranslationMessages } from 'react-admin';
import { en } from '@app/i18n/en';
import { fr } from '@app/i18n/fr';
import { consoleEn } from './en';
import { consoleFr } from './fr';

// The platform's messages (sign-in steps, authenticator setup, roles) plus the console's own.
const messages: Record<'fr' | 'en', TranslationMessages> = {
    fr: { ...fr, console: consoleFr },
    en: { ...en, console: consoleEn },
};

export const i18nProvider = polyglotI18nProvider(
    (locale) => (locale === 'en' ? messages.en : messages.fr),
    'fr',
    [
        { locale: 'fr', name: 'Français' },
        { locale: 'en', name: 'English' },
    ],
);
