// A small writer for Excel files (.xlsx), without a library: the parts a
// styled workbook needs (shared strings, fonts, alignments, number formats,
// Excel tables, merged titles, frozen panes, drop-down lists), zipped in the
// browser. A table only names its style: Excel draws its colours from that
// style and the theme passed in, exactly as in a workbook made by hand.
import { zip } from './zip';

export type XlValue = string | number | null | undefined;

export type XlFont = {
    name: string;
    size: number;
    bold?: boolean;
    italic?: boolean;
    /** A theme colour: 0 background 1, 1 text 1, 2 background 2, 3 text 2, 4 to 9 the accents. */
    theme?: number;
    /** An explicit colour (RRGGBB), instead of a theme one. */
    rgb?: string;
    /** Follows the theme's heading font (major) or body font (minor). */
    scheme?: 'major' | 'minor';
};

export type XlStyle = {
    font?: XlFont;
    horizontal?: 'left' | 'center' | 'right';
    vertical?: 'top' | 'center' | 'bottom';
    wrap?: boolean;
    /** A number format code, e.g. `#,##0" $"`. */
    format?: string;
};

export type XlCell = { value?: XlValue; style?: number };
export type XlRow = { cells: (XlCell | undefined)[]; height?: number };

/** A drop-down list: fixed choices, or a range that holds them (possibly on another sheet). */
export type XlList = { ref: string; choices?: string[]; source?: string };

export type XlSheet = {
    name: string;
    /** Column widths in Excel's unit (characters), from column A. */
    widths: (number | undefined)[];
    /** From row 1; a hole is an empty row. */
    rows: (XlRow | undefined)[];
    merges?: string[];
    /** How many columns and rows stay in view while scrolling. */
    freeze?: { columns: number; rows: number };
    /** An Excel table: the first row of `ref` holds the headers, which name its columns. */
    table?: { name: string; ref: string; style: string };
    lists?: XlList[];
};

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const RELATIONSHIPS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE_RELATIONSHIPS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const BUILT_IN_FORMATS: Record<string, number> = { General: 0, '0': 1, '0.00': 2, '#,##0': 3, '#,##0.00': 4, '0%': 9, '0.00%': 10, '@': 49 };

// Characters XML 1.0 cannot carry, even escaped.
const INVALID = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;
export const escapeXml = (text: string) =>
    text.replace(INVALID, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** 0 → A, 25 → Z, 26 → AA. */
export const columnName = (index: number) => {
    let name = '';
    for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
    return name;
};
/** A cell's address from its column and row indexes, both from 0: (0, 0) → A1. */
export const cellRef = (column: number, row: number) => `${columnName(column)}${row + 1}`;
export const rangeRef = (fromColumn: number, fromRow: number, toColumn: number, toRow: number) =>
    `${cellRef(fromColumn, fromRow)}:${cellRef(toColumn, toRow)}`;

const parseRange = (ref: string) => {
    const match = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(ref);
    if (!match) throw new Error(`Bad range ${ref}`);
    const column = (letters: string) => [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;
    return { fromColumn: column(match[1]), fromRow: Number(match[2]) - 1, toColumn: column(match[3]), toRow: Number(match[4]) - 1 };
};

/** Excel refuses : \ / ? * [ ] in sheet names, and more than 31 characters. */
const sheetName = (name: string) => name.replace(/[:\\/?*[\]]/g, ' ').slice(0, 31);
/** A sheet name as formulas write it: 'Guide et légende'!$A$4:$A$11. */
export const sheetPrefix = (name: string) => `'${sheetName(name).replace(/'/g, "''")}'!`;

const fontXml = (font: XlFont) =>
    `<font>${font.bold ? '<b/>' : ''}${font.italic ? '<i/>' : ''}<sz val="${font.size}"/>` +
    (font.rgb ? `<color rgb="FF${font.rgb}"/>` : font.theme !== undefined ? `<color theme="${font.theme}"/>` : '') +
    `<name val="${escapeXml(font.name)}"/><family val="2"/>${font.scheme ? `<scheme val="${font.scheme}"/>` : ''}</font>`;

const paneXml = ({ columns, rows }: { columns: number; rows: number }) => {
    const topLeft = cellRef(columns, rows);
    const active = columns && rows ? 'bottomRight' : columns ? 'topRight' : 'bottomLeft';
    const split = `${columns ? ` xSplit="${columns}"` : ''}${rows ? ` ySplit="${rows}"` : ''}`;
    const sides =
        columns && rows
            ? `<selection pane="topRight" activeCell="${cellRef(columns, 0)}" sqref="${cellRef(columns, 0)}"/>` +
              `<selection pane="bottomLeft" activeCell="${cellRef(0, rows)}" sqref="${cellRef(0, rows)}"/>`
            : '';
    return `<pane${split} topLeftCell="${topLeft}" activePane="${active}" state="frozen"/>${sides}<selection pane="${active}" activeCell="${topLeft}" sqref="${topLeft}"/>`;
};

export class XlsxWriter {
    private readonly fonts: string[];
    private readonly xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
    private readonly formats = new Map<string, number>();
    private readonly strings = new Map<string, number>();
    private stringUses = 0;
    private readonly sheets: XlSheet[] = [];

    /** `theme` is a theme part (xl/theme/theme1.xml); `font` the workbook's default font. */
    constructor(
        private readonly theme: string,
        font: XlFont,
    ) {
        this.fonts = [fontXml(font)];
    }

    /** Registers a cell style; the number goes in XlCell.style. */
    style(style: XlStyle): number {
        const fontId = style.font ? this.intern(this.fonts, fontXml(style.font)) : 0;
        const formatId = style.format === undefined ? 0 : this.formatId(style.format);
        const alignment =
            style.horizontal || style.vertical || style.wrap
                ? `<alignment${style.horizontal ? ` horizontal="${style.horizontal}"` : ''}${style.vertical ? ` vertical="${style.vertical}"` : ''}${style.wrap ? ' wrapText="1"' : ''}/>`
                : '';
        const applied = `${formatId ? ' applyNumberFormat="1"' : ''}${fontId ? ' applyFont="1"' : ''}${alignment ? ' applyAlignment="1"' : ''}`;
        const xf = `<xf numFmtId="${formatId}" fontId="${fontId}" fillId="0" borderId="0" xfId="0"${applied}${alignment ? `>${alignment}</xf>` : '/>'}`;
        return this.intern(this.xfs, xf);
    }

    addSheet(sheet: XlSheet) {
        this.sheets.push(sheet);
    }

    /** The workbook as a file, opening on sheet `active`. */
    async toBlob({ active = 0, title, creator }: { active?: number; title?: string; creator?: string } = {}): Promise<Blob> {
        const encoder = new TextEncoder();
        const files: { name: string; text: string }[] = [];
        let tables = 0;
        const sheetFiles = this.sheets.map((sheet, index) => {
            const table = sheet.table ? { id: (tables += 1), ...sheet.table, columns: this.tableColumns(sheet) } : null;
            files.push({ name: `xl/worksheets/sheet${index + 1}.xml`, text: this.sheetXml(sheet, index === active, Boolean(table)) });
            if (table) {
                files.push({
                    name: `xl/worksheets/_rels/sheet${index + 1}.xml.rels`,
                    text: `${XML}<Relationships xmlns="${PACKAGE_RELATIONSHIPS}"><Relationship Id="rId1" Type="${RELATIONSHIPS}/table" Target="../tables/table${table.id}.xml"/></Relationships>`,
                });
                files.push({
                    name: `xl/tables/table${table.id}.xml`,
                    text:
                        `${XML}<table xmlns="${MAIN}" id="${table.id}" name="${table.name}" displayName="${table.name}" ref="${table.ref}" totalsRowShown="0">` +
                        `<autoFilter ref="${table.ref}"/><tableColumns count="${table.columns.length}">` +
                        table.columns.map((name, column) => `<tableColumn id="${column + 1}" name="${escapeXml(name)}"/>`).join('') +
                        `</tableColumns><tableStyleInfo name="${table.style}" showFirstColumn="0" showLastColumn="0" showRowStripes="1" showColumnStripes="0"/></table>`,
                });
            }
            return { table };
        });

        const count = this.sheets.length;
        const now = new Date();
        const stamp = now.toISOString().replace(/\.\d{3}Z$/, 'Z');
        files.unshift(
            {
                name: '[Content_Types].xml',
                text:
                    `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
                    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
                    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
                    this.sheets.map((_sheet, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
                    '<Override PartName="/xl/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>' +
                    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
                    '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>' +
                    sheetFiles.map(({ table }) => (table ? `<Override PartName="/xl/tables/table${table.id}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/>` : '')).join('') +
                    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>',
            },
            {
                name: '_rels/.rels',
                text:
                    `${XML}<Relationships xmlns="${PACKAGE_RELATIONSHIPS}">` +
                    `<Relationship Id="rId1" Type="${RELATIONSHIPS}/officeDocument" Target="xl/workbook.xml"/>` +
                    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>',
            },
            {
                name: 'docProps/core.xml',
                text:
                    `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
                    `${title ? `<dc:title>${escapeXml(title)}</dc:title>` : ''}${creator ? `<dc:creator>${escapeXml(creator)}</dc:creator>` : ''}` +
                    `<dcterms:created xsi:type="dcterms:W3CDTF">${stamp}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${stamp}</dcterms:modified></cp:coreProperties>`,
            },
            {
                name: 'xl/workbook.xml',
                text:
                    `${XML}<workbook xmlns="${MAIN}" xmlns:r="${RELATIONSHIPS}"><workbookPr defaultThemeVersion="202300"/>` +
                    `<bookViews><workbookView xWindow="0" yWindow="0" windowWidth="28800" windowHeight="17000" activeTab="${active}"/></bookViews><sheets>` +
                    this.sheets.map((sheet, index) => `<sheet name="${escapeXml(sheetName(sheet.name))}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('') +
                    '</sheets></workbook>',
            },
            {
                name: 'xl/_rels/workbook.xml.rels',
                text:
                    `${XML}<Relationships xmlns="${PACKAGE_RELATIONSHIPS}">` +
                    this.sheets.map((_sheet, index) => `<Relationship Id="rId${index + 1}" Type="${RELATIONSHIPS}/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join('') +
                    `<Relationship Id="rId${count + 1}" Type="${RELATIONSHIPS}/styles" Target="styles.xml"/>` +
                    `<Relationship Id="rId${count + 2}" Type="${RELATIONSHIPS}/theme" Target="theme/theme1.xml"/>` +
                    `<Relationship Id="rId${count + 3}" Type="${RELATIONSHIPS}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
            },
            { name: 'xl/theme/theme1.xml', text: this.theme },
        );
        // Written last: the sheets above fill the shared strings and the styles.
        files.push({ name: 'xl/styles.xml', text: this.stylesXml() }, { name: 'xl/sharedStrings.xml', text: this.stringsXml() });
        return zip(
            files.map((file) => ({ name: file.name, data: encoder.encode(file.text) })),
            XLSX_TYPE,
            now,
        );
    }

    private intern(list: string[], xml: string) {
        const index = list.indexOf(xml);
        if (index >= 0) return index;
        list.push(xml);
        return list.length - 1;
    }

    private formatId(code: string) {
        if (code in BUILT_IN_FORMATS) return BUILT_IN_FORMATS[code];
        const known = this.formats.get(code);
        if (known !== undefined) return known;
        const id = 164 + this.formats.size;
        this.formats.set(code, id);
        return id;
    }

    private stringIndex(text: string) {
        this.stringUses += 1;
        let index = this.strings.get(text);
        if (index === undefined) {
            index = this.strings.size;
            this.strings.set(text, index);
        }
        return index;
    }

    /** A table's column names are its header cells: unique, never empty (else Excel repairs the file). */
    private tableColumns(sheet: XlSheet) {
        const range = parseRange(sheet.table!.ref);
        const row = (sheet.rows[range.fromRow] ??= { cells: [] });
        const seen = new Set<string>();
        const names: string[] = [];
        for (let column = range.fromColumn; column <= range.toColumn; column += 1) {
            const cell = row.cells[column];
            const base = String(cell?.value ?? '').trim() || `Colonne ${column - range.fromColumn + 1}`;
            let name = base;
            for (let copy = 2; seen.has(name.toLowerCase()); copy += 1) name = `${base} ${copy}`;
            seen.add(name.toLowerCase());
            names.push(name);
            row.cells[column] = { ...cell, value: name };
        }
        return names;
    }

    private cellXml(ref: string, cell: XlCell) {
        const style = cell.style ? ` s="${cell.style}"` : '';
        const { value } = cell;
        if (typeof value === 'number' && Number.isFinite(value)) return `<c r="${ref}"${style}><v>${value}</v></c>`;
        if (typeof value === 'string' && value !== '') return `<c r="${ref}"${style} t="s"><v>${this.stringIndex(value)}</v></c>`;
        return style ? `<c r="${ref}"${style}/>` : '';
    }

    private sheetXml(sheet: XlSheet, selected: boolean, hasTable: boolean) {
        let lastColumn = 0;
        let lastRow = 0;
        const rows: string[] = [];
        sheet.rows.forEach((row, rowIndex) => {
            if (!row) return;
            const cells: string[] = [];
            row.cells.forEach((cell, column) => {
                const xml = cell ? this.cellXml(cellRef(column, rowIndex), cell) : '';
                if (!xml) return;
                cells.push(xml);
                lastColumn = Math.max(lastColumn, column);
                lastRow = Math.max(lastRow, rowIndex);
            });
            if (cells.length === 0 && row.height === undefined) return;
            rows.push(`<row r="${rowIndex + 1}"${row.height !== undefined ? ` ht="${row.height}" customHeight="1"` : ''}>${cells.join('')}</row>`);
        });
        const freeze = sheet.freeze && (sheet.freeze.columns || sheet.freeze.rows) ? paneXml(sheet.freeze) : '';
        const widths = sheet.widths
            .map((width, column) => (width === undefined ? '' : `<col min="${column + 1}" max="${column + 1}" width="${width}" customWidth="1"/>`))
            .join('');
        const merges = sheet.merges ?? [];
        const choices = (sheet.lists ?? []).filter((list) => list.choices && list.choices.length > 0);
        const sources = (sheet.lists ?? []).filter((list) => list.source);
        const validation = 'type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1"';
        return (
            `${XML}<worksheet xmlns="${MAIN}" xmlns:r="${RELATIONSHIPS}">` +
            `<dimension ref="A1:${cellRef(lastColumn, lastRow)}"/>` +
            `<sheetViews><sheetView${selected ? ' tabSelected="1"' : ''} workbookViewId="0">${freeze}</sheetView></sheetViews>` +
            '<sheetFormatPr baseColWidth="10" defaultRowHeight="14.5"/>' +
            (widths ? `<cols>${widths}</cols>` : '') +
            `<sheetData>${rows.join('')}</sheetData>` +
            (merges.length ? `<mergeCells count="${merges.length}">${merges.map((ref) => `<mergeCell ref="${ref}"/>`).join('')}</mergeCells>` : '') +
            (choices.length
                ? `<dataValidations count="${choices.length}">` +
                  choices.map((list) => `<dataValidation ${validation} sqref="${list.ref}"><formula1>${escapeXml(`"${list.choices!.join(',')}"`)}</formula1></dataValidation>`).join('') +
                  '</dataValidations>'
                : '') +
            '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>' +
            (hasTable ? '<tableParts count="1"><tablePart r:id="rId1"/></tableParts>' : '') +
            // Lists read from another sheet, written the way Excel writes them.
            (sources.length
                ? '<extLst><ext uri="{CCE6A557-97BC-4b89-ADB6-D9C93CAAB3DF}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main">' +
                  `<x14:dataValidations count="${sources.length}" xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main">` +
                  sources
                      .map((list) => `<x14:dataValidation ${validation}><x14:formula1><xm:f>${escapeXml(list.source!)}</xm:f></x14:formula1><xm:sqref>${list.ref}</xm:sqref></x14:dataValidation>`)
                      .join('') +
                  '</x14:dataValidations></ext></extLst>'
                : '') +
            '</worksheet>'
        );
    }

    private stylesXml() {
        const formats = [...this.formats];
        return (
            `${XML}<styleSheet xmlns="${MAIN}">` +
            (formats.length
                ? `<numFmts count="${formats.length}">${formats.map(([code, id]) => `<numFmt numFmtId="${id}" formatCode="${escapeXml(code)}"/>`).join('')}</numFmts>`
                : '') +
            `<fonts count="${this.fonts.length}">${this.fonts.join('')}</fonts>` +
            '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
            '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
            '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
            `<cellXfs count="${this.xfs.length}">${this.xfs.join('')}</cellXfs>` +
            '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
            '<dxfs count="0"/><tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/></styleSheet>'
        );
    }

    private stringsXml() {
        const items = [...this.strings.keys()].map((text) => {
            const spaced = /^\s|\s$|\n/.test(text) ? ' xml:space="preserve"' : '';
            return `<si><t${spaced}>${escapeXml(text)}</t></si>`;
        });
        return `${XML}<sst xmlns="${MAIN}" count="${this.stringUses}" uniqueCount="${items.length}">${items.join('')}</sst>`;
    }
}
