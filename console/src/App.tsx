import { useMemo } from 'react';
import { Admin, CustomRoutes, type DataProvider } from 'react-admin';
import { Route } from 'react-router-dom';
import { useMailLinkLanding } from '@app/auth/mailLink';
import { ResetPasswordPage } from '@app/auth/ResetPasswordPage';
import { buildTheme } from '@app/theme';
import { AccountsPage } from './accounts/AccountsPage';
import { authProvider } from './authProvider';
import { i18nProvider } from './i18n/i18nProvider';
import { JournalPage } from './journal/JournalPage';
import { ConsoleLayout } from './layout/ConsoleLayout';
import { LoginPage } from './LoginPage';
import { OrganizationPage } from './organization/OrganizationPage';
import { OutlookPage } from './outlook/OutlookPage';
import { ReleasePage } from './release/ReleasePage';
import { SecurityPage } from './security/SecurityPage';

// The console reads the database through its functions only (src/rpc.ts), never react-admin's resources.
const unused = () => Promise.reject(new Error('The console calls the operator_* functions (console/src/rpc.ts).'));
const dataProvider: DataProvider = {
    getList: unused,
    getOne: unused,
    getMany: unused,
    getManyReference: unused,
    create: unused,
    update: unused,
    updateMany: unused,
    delete: unused,
    deleteMany: unused,
};

// The slate theme (Ardoise), so the console never passes for the platform itself.
export const App = () => {
    useMailLinkLanding();
    const theme = useMemo(() => buildTheme('ardoise'), []);
    return (
        <Admin
            title="Console · Plateforme Carbone"
            dataProvider={dataProvider}
            authProvider={authProvider}
            i18nProvider={i18nProvider}
            theme={theme}
            darkTheme={null}
            layout={ConsoleLayout}
            loginPage={LoginPage}
            dashboard={AccountsPage}
            requireAuth
            disableTelemetry
        >
            <CustomRoutes noLayout>
                <Route path="/reset-password" element={<ResetPasswordPage />} />
            </CustomRoutes>
            <CustomRoutes>
                <Route path="/organization" element={<OrganizationPage />} />
                <Route path="/security" element={<SecurityPage />} />
                <Route path="/journal" element={<JournalPage />} />
                <Route path="/release" element={<ReleasePage />} />
                <Route path="/outlook" element={<OutlookPage />} />
            </CustomRoutes>
        </Admin>
    );
};
