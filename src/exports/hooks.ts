// What the export screens share: the words and names the file needs, who may
// share and change templates, the data read for a preview, and saving.
import { useMemo, useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { useGetIdentity, useLocaleState, useNotify, usePermissions, useTranslate } from 'react-admin';
import { useOrgList } from '../orgLists/orgLists';
import { readDefinition, type ExportTemplate } from './definition';
import { assembleWorld, readTable } from './load';
import type { TableKey, World } from './registry';
import type { ExportSetup } from './run';

export const useExportSetup = (): ExportSetup => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const partnerTypes = useOrgList('partner_types');
    const clientTypes = useOrgList('client_types');
    const { identity } = useGetIdentity();
    return useMemo(
        () => ({
            translate,
            locale,
            partnerType: partnerTypes.label,
            clientType: clientTypes.label,
            userName: String(identity?.fullName ?? ''),
        }),
        [translate, locale, partnerTypes.label, clientTypes.label, identity?.fullName],
    );
};

/**
 * Who may do what with a template (the database holds the same rules,
 * 20261214130000): a personal one is its author's; a shared one is changed
 * and deleted by those who may share (admins, managers).
 */
export const useTemplateRights = () => {
    const { permissions } = usePermissions<string[]>();
    const { identity } = useGetIdentity();
    const canShare = Array.isArray(permissions) && permissions.includes('exports.share');
    const userId = identity?.id ? String(identity.id) : null;
    return useMemo(
        () => ({
            canShare,
            userId,
            organizationId: identity?.organizationId ? String(identity.organizationId) : null,
            canChange: (template: Pick<ExportTemplate, 'shared' | 'created_by'>) => (template.shared ? canShare : template.created_by === userId),
        }),
        [canShare, userId, identity?.organizationId],
    );
};

/**
 * The tables a preview needs, each read once and kept a minute: adding a
 * column of another table reads that table only.
 */
export const useExportWorld = (tables: Set<TableKey>): { world: World | null; isPending: boolean; error: unknown; retry: () => void } => {
    const list = [...tables].sort();
    const results = useQueries({
        queries: list.map((table) => ({ queryKey: ['exports', 'table', table], queryFn: () => readTable(table), staleTime: 60_000, retry: false })),
    });
    const isPending = results.some((result) => result.isPending);
    const error = results.find((result) => result.error)?.error ?? null;
    const stamp = results.map((result) => result.dataUpdatedAt).join(',');
    const world = useMemo(
        () => (isPending || error ? null : assembleWorld(new Map(list.map((table, index) => [table, results[index].data!])))),
        // The rows change only when a table is read again: its time stamp says so.
        [list.join(','), stamp, isPending, error],
    );
    return {
        world,
        isPending,
        error,
        retry: () => results.forEach((result) => result.error && result.refetch()),
    };
};

/** Every template the person may use: their own and the team's, by name. */
export const TEMPLATE_LIST = { pagination: { page: 1, perPage: 1000 }, sort: { field: 'name', order: 'ASC' as const } };

/**
 * Exporting a saved template: the file is made from today's data, read with
 * the person's own rights. From a project's page, for that project only.
 * The code that reads and writes is fetched on the first export.
 */
export const useExportTemplate = () => {
    const setup = useExportSetup();
    const notify = useNotify();
    const [busy, setBusy] = useState<string | null>(null);
    const run = async (template: Pick<ExportTemplate, 'id' | 'name' | 'definition'>, projectId?: string) => {
        setBusy(template.id);
        try {
            const definition = readDefinition(template.definition);
            if (projectId) definition.filters = { ...definition.filters, projects: [projectId] };
            const { exportToFile } = await import('./run');
            await exportToFile({ definition, name: template.name, setup });
        } catch (error) {
            console.error(error);
            notify('app.exports.export_failed', { type: 'error' });
        } finally {
            setBusy(null);
        }
    };
    return { run, busy };
};

/** A save refused because the name is taken (the two unique indexes of export_templates). */
export const isNameTaken = (error: unknown) => /export_templates_(shared|own)_name_key/.test(String((error as { body?: { message?: string } })?.body?.message ?? ''));
