// Making the file: read what the template needs (or reuse what the preview
// read), build the table, write the workbook, hand it to the browser.
import { formatDate } from '../lib/format';
import type { ExportDefinition } from './definition';
import { loadWorld } from './load';
import type { ExportContext, Translate, World } from './registry';
import { buildTable, tablesFor } from './table';

/** What the page knows that the file needs: the words, and the organization's own names for its codes. */
export type ExportSetup = {
    translate: Translate;
    locale: string;
    partnerType: (code: string) => string;
    clientType: (code: string) => string;
    /** Who exports, for the "À propos" sheet. */
    userName: string;
};

const localDay = (moment: Date) =>
    `${moment.getFullYear()}-${String(moment.getMonth() + 1).padStart(2, '0')}-${String(moment.getDate()).padStart(2, '0')}`;

export const contextFor = (setup: ExportSetup, world: World): ExportContext => ({
    translate: setup.translate,
    locale: setup.locale,
    partnerType: setup.partnerType,
    clientType: setup.clientType,
    world,
    today: localDay(new Date()),
});

/** The filters in words, one line each, for the "À propos" sheet. */
const filterLines = (definition: ExportDefinition, ctx: ExportContext) => {
    const { translate, world } = ctx;
    const { filters } = definition;
    const words = (codes: string[] | undefined, group: string) => (codes ?? []).map((code) => translate(`${group}.${code}`, { _: code })).join(', ');
    const projectNames = (filters.projects ?? []).map((id) => {
        const project = world.project.get(id);
        return project ? [project.code, project.name].filter(Boolean).join(' · ') : id;
    });
    const partnerNames = new Map<string, string>();
    for (const links of world.partners.values()) for (const link of links) partnerNames.set(link.partner_id, link.name);
    const practiceNames = new Map<string, string>();
    for (const row of world.practices) if (row.practice) practiceNames.set(row.practice_id, `${row.practice.code} ${row.practice.name}`);
    const lines = [
        { label: 'app.exports.filters.projects', value: projectNames.join(', ') },
        { label: 'app.exports.filters.project_statuses', value: words(filters.projectStatuses, 'app.project_status') },
        { label: 'app.exports.filters.partners', value: (filters.partners ?? []).map((id) => partnerNames.get(id) ?? id).join(', ') },
        { label: 'app.exports.filters.withdrawn', value: filters.withdrawn === false ? translate('app.exports.no') : '' },
        { label: 'app.exports.filters.practices', value: (filters.practices ?? []).map((id) => practiceNames.get(id) ?? id).join(', ') },
        { label: 'app.exports.filters.practice_statuses', value: words(filters.practiceStatuses, 'app.practice_status') },
        { label: 'app.exports.filters.deliverable_statuses', value: words(filters.deliverableStatuses, 'app.exports.deliverable_status') },
        { label: 'app.exports.filters.years', value: filters.years ? `${filters.years.from} – ${filters.years.to}` : '' },
    ];
    return lines.filter((line) => line.value).map((line) => ({ label: translate(line.label), value: line.value }));
};

/** A file name from the template's name: letters, digits and dashes. */
const stem = (name: string) =>
    name
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^\p{L}\p{N}]+/gu, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60)
        .toLowerCase();

const download = (blob: Blob, fileName: string) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
};

/**
 * Makes the file and downloads it; returns how many rows it holds. `world`
 * is what the preview already read for the same definition: reused when
 * given, read afresh otherwise.
 */
export const exportToFile = async ({
    definition,
    name,
    setup,
    world,
}: {
    definition: ExportDefinition;
    /** The template's name; none for an export not saved. */
    name: string | null;
    setup: ExportSetup;
    world?: World;
}): Promise<number> => {
    const ctx = contextFor(setup, world ?? (await loadWorld(tablesFor(definition))));
    const table = buildTable(definition, ctx);
    if (table.columns.length === 0) throw new Error('An export needs at least one column');
    const { translate, locale } = setup;
    const now = new Date();
    const levelName = translate(`app.exports.level.${definition.level}`, { _: definition.level });
    const about = [
        { label: translate('app.exports.about.template'), value: name ?? translate('app.exports.about.unsaved') },
        { label: translate('app.exports.about.date'), value: formatDate(now, locale, { dateStyle: 'long', timeStyle: 'short' }) },
        { label: translate('app.exports.about.by'), value: setup.userName },
        { label: translate('app.exports.about.level'), value: levelName },
        { label: translate('app.exports.about.rows'), value: String(table.total) },
        ...filterLines(definition, ctx),
        { label: '', value: translate('app.exports.about.rights') },
    ];
    const { buildExportWorkbook } = await import('./workbook');
    const title = name ?? translate('app.exports.title');
    // The data sheet takes the template's name, unless Excel would refuse it (nothing left of it, or the other sheet's name).
    const aboutName = translate('app.exports.about.sheet');
    const cleaned = (name ?? '')
        .replace(/[:\\/?*[\]]/g, ' ')
        .replace(/^'+|'+$/g, '')
        .trim()
        .slice(0, 31)
        .trim();
    const blob = await buildExportWorkbook({
        table,
        sheetName: cleaned && cleaned.toLowerCase() !== aboutName.toLowerCase() ? cleaned : translate('app.exports.about.data_sheet'),
        aboutName,
        about,
        title,
        locale,
    });
    download(blob, `${stem(name ?? '') || translate('app.exports.file')}-${localDay(now)}.xlsx`);
    return table.total;
};
