// The export as an Excel file, written with the app's own writer (no
// library) on the program workbook's theme and green table style, so it
// looks like the files people know (src/tracking/workbook.ts): one sheet of
// data as an Excel table (filters on every heading, banded rows, frozen
// headings and first column), real numbers and dates, and a sheet that says
// what the file holds. Loaded only when someone exports.
import { XlsxWriter, rangeRef, type XlRow } from '../lib/xlsx';
import { WORKBOOK_THEME } from '../tracking/workbookTheme';
import type { ExportTable } from './table';
import type { CellValue, ValueType } from './registry';

const TABLE_STYLE = 'TableStyleMedium21';
const BODY = { name: 'Aptos Narrow', size: 11, theme: 1, scheme: 'minor' } as const;
const DATA = { ...BODY, size: 10 };
const HEADING = { name: 'Aptos Display', bold: true, theme: 3, scheme: 'major' } as const;

const WIDTHS: Record<ValueType, number> = { text: 18, integer: 12, decimal: 14, money: 15, percent: 12, date: 13, year: 10 };

/** Days since 30 December 1899, as Excel counts them; a timestamp counts on the day it shows here. */
const excelDate = (value: string): number | null => {
    const plain = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    let year: number;
    let month: number;
    let day: number;
    if (plain) {
        [year, month, day] = [Number(plain[1]), Number(plain[2]), Number(plain[3])];
    } else {
        const moment = new Date(value);
        if (Number.isNaN(moment.getTime())) return null;
        [year, month, day] = [moment.getFullYear(), moment.getMonth() + 1, moment.getDate()];
    }
    return Math.round((Date.UTC(year, month - 1, day) - Date.UTC(1899, 11, 30)) / 86_400_000);
};

export type AboutLine = { label: string; value: string };

export const buildExportWorkbook = async ({
    table,
    sheetName,
    aboutName,
    about,
    title,
    locale,
}: {
    table: ExportTable;
    sheetName: string;
    aboutName: string;
    about: AboutLine[];
    title: string;
    locale: string;
}): Promise<Blob> => {
    const book = new XlsxWriter(WORKBOOK_THEME, BODY);
    const money = locale === 'en' ? '"$"#,##0.00' : '#,##0.00" $"';
    const style = {
        header: book.style({ vertical: 'center', wrap: true }),
        text: book.style({ font: DATA, vertical: 'center' }),
        integer: book.style({ font: DATA, vertical: 'center', format: '#,##0' }),
        decimal: book.style({ font: DATA, vertical: 'center', format: 'General' }),
        money: book.style({ font: DATA, vertical: 'center', format: money }),
        percent: [book.style({ font: DATA, vertical: 'center', format: '0%' }), book.style({ font: DATA, vertical: 'center', format: '0.0%' })],
        date: book.style({ font: DATA, horizontal: 'left', vertical: 'center', format: 'yyyy-mm-dd' }),
        year: book.style({ font: DATA, horizontal: 'left', vertical: 'center', format: '0' }),
        aboutTitle: book.style({ font: { ...HEADING, size: 18 }, vertical: 'center' }),
        aboutLabel: book.style({ font: { ...BODY, bold: true }, vertical: 'top' }),
        aboutValue: book.style({ vertical: 'top', wrap: true }),
    };

    const cell = (value: CellValue, type: ValueType, digits = 0) => {
        if (value === null || value === undefined || value === '') return { style: style[type === 'percent' ? 'text' : type] as number };
        switch (type) {
            case 'text':
                return { value: String(value), style: style.text };
            case 'percent':
                return typeof value === 'number' ? { value: value / 100, style: style.percent[digits > 0 ? 1 : 0] } : { value: String(value), style: style.text };
            case 'date': {
                const serial = typeof value === 'string' ? excelDate(value) : null;
                return serial === null ? { value: String(value), style: style.text } : { value: serial, style: style.date };
            }
            default:
                return typeof value === 'number' ? { value, style: style[type] } : { value: String(value), style: style.text };
        }
    };

    const columns = table.columns;
    const rows: XlRow[] = [
        { height: 45, cells: columns.map((column) => ({ value: column.header, style: style.header })) },
        ...table.rows.map((row) => ({ cells: row.map((value, index) => cell(value, columns[index].type, columns[index].digits)) })),
    ];
    // An Excel table needs a row under its headings, even an empty one.
    if (table.rows.length === 0) rows.push({ cells: columns.map((column) => cell(null, column.type)) });
    book.addSheet({
        name: sheetName,
        widths: columns.map((column) => Math.max(column.width ?? WIDTHS[column.type], Math.min(column.header.length * 0.55 + 4, 24))),
        rows,
        freeze: { columns: 1, rows: 1 },
        table: { name: 'Export', ref: rangeRef(0, 0, Math.max(columns.length - 1, 0), rows.length - 1), style: TABLE_STYLE },
    });

    book.addSheet({
        name: aboutName,
        widths: [26, 90],
        rows: [
            { height: 30, cells: [{ value: title, style: style.aboutTitle }] },
            undefined,
            ...about.map((line) => ({ cells: [{ value: line.label, style: style.aboutLabel }, { value: line.value, style: style.aboutValue }] })),
        ],
    });

    return book.toBlob({ active: 0, title, creator: 'Plateforme Carbone' });
};
