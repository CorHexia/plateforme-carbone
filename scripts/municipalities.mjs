#!/usr/bin/env node
// Builds src/address/municipalities.json, the places the address fields
// suggest: every municipality of Canada with its province, the area people
// know it by and its population (bigger places come first among equal
// matches).
//
//   node scripts/municipalities.mjs
//
// Sources (open licences, attribution required):
// - Québec: Répertoire des municipalités du Québec, ministère des Affaires
//   municipales et de l'Habitation (Données Québec, CC BY 4.0). Current
//   names, area = région administrative.
// - Elsewhere: Statistics Canada, table 98-10-0002-01, census subdivisions
//   of the 2021 Census (Statistics Canada Open Licence). Area = census
//   division (county, regional district), left out when it is only numbered.
// Needs `unzip` (macOS and Linux have it).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const QUEBEC_URL = 'https://donneesouvertes.affmunqc.net/repertoire/MUN.csv';
const CANADA_URL = 'https://www150.statcan.gc.ca/n1/en/tbl/csv/98100002-eng.zip';
const OUTPUT = new URL('../src/address/municipalities.json', import.meta.url);

// Census province codes (first two digits of a census subdivision).
const PROVINCES = { 10: 'NL', 11: 'PE', 12: 'NS', 13: 'NB', 24: 'QC', 35: 'ON', 46: 'MB', 47: 'SK', 48: 'AB', 59: 'BC', 60: 'YT', 61: 'NT', 62: 'NU' };
// Not places people live in.
const QUEBEC_SKIPPED = new Set(['Territoire non organisé', 'Gouvernement régional']);
const CANADA_SKIPPED = /Unorganized|Subd\./;

/** RFC 4180 rows: quoted fields may hold commas, newlines and doubled quotes. */
const parseCsv = (text) => {
    const rows = [];
    let row = [];
    let field = '';
    let quoted = false;
    const endField = () => {
        row.push(field);
        field = '';
    };
    for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i += 1) {
        const char = text[i];
        if (quoted) {
            if (char !== '"') field += char;
            else if (text[i + 1] === '"') {
                field += '"';
                i += 1;
            } else quoted = false;
        } else if (char === '"') quoted = true;
        else if (char === ',') endField();
        else if (char === '\n' || char === '\r') {
            if (char === '\r' && text[i + 1] === '\n') i += 1;
            endField();
            rows.push(row);
            row = [];
        } else field += char;
    }
    if (field || row.length) {
        endField();
        rows.push(row);
    }
    return rows.filter((cells) => cells.length > 1); // blank lines, footnotes
};

const download = async (url) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
};

const records = (rows) => {
    const [header, ...body] = rows;
    return body.map((cells) => Object.fromEntries(header.map((name, index) => [name, cells[index] ?? ''])));
};

const quebec = async () => {
    const rows = records(parseCsv((await download(QUEBEC_URL)).toString('utf8')));
    return rows
        .filter((row) => row.munnom && !QUEBEC_SKIPPED.has(row.mdes))
        .map((row) => ({
            name: row.munnom.trim(),
            province: 'QC',
            // "Saguenay--Lac-Saint-Jean (02)" → "Saguenay–Lac-Saint-Jean"
            area: row.regadm.replace(/\s*\(\d+\)\s*$/, '').replaceAll('--', '–').trim(),
            population: Number.parseInt(row.mpopul, 10) || 0,
        }));
};

const restOfCanada = async () => {
    const folder = mkdtempSync(join(tmpdir(), 'municipalities-'));
    try {
        const zip = join(folder, 'table.zip');
        writeFileSync(zip, await download(CANADA_URL));
        const text = execFileSync('unzip', ['-p', zip, '98100002.csv'], { maxBuffer: 64 * 1024 * 1024 }).toString('utf8');
        const rows = parseCsv(text).slice(1);
        // DGUID: 2021A0003 + division code (PPDD), 2021A0005 + subdivision code (PPDDSSS).
        const divisions = new Map(rows.filter((cells) => cells[2]?.startsWith('2021A0003')).map((cells) => [cells[2].slice(9), cells[1]]));
        return rows
            .filter((cells) => cells[2]?.startsWith('2021A0005'))
            .map((cells) => {
                const code = cells[2].slice(9);
                const division = divisions.get(code.slice(0, 4)) ?? '';
                return {
                    name: cells[1].trim(),
                    province: PROVINCES[code.slice(0, 2)],
                    area: /^Division No\./.test(division) ? '' : division,
                    population: Number.parseInt(cells[4], 10) || 0,
                };
            })
            .filter((place) => place.province && place.province !== 'QC' && !CANADA_SKIPPED.test(place.name));
    } finally {
        rmSync(folder, { recursive: true, force: true });
    }
};

const places = new Map();
for (const place of [...(await quebec()), ...(await restOfCanada())]) {
    // A town and its surrounding parish can share a name: one suggestion.
    const key = `${place.province}|${place.area}|${place.name}`;
    const known = places.get(key);
    if (!known || known.population < place.population) places.set(key, place);
}

const collator = new Intl.Collator('fr-CA');
const sorted = [...places.values()].sort(
    (a, b) => collator.compare(a.province, b.province) || collator.compare(a.name, b.name) || collator.compare(a.area, b.area),
);
const areas = [...new Set(sorted.map((place) => place.area).filter(Boolean))].sort(collator.compare);
const areaIndex = new Map(areas.map((area, index) => [area, index]));

const json = {
    sources: [
        'Répertoire des municipalités du Québec, ministère des Affaires municipales et de l’Habitation (Données Québec, CC BY 4.0)',
        'Statistique Canada, tableau 98-10-0002-01, Recensement de 2021 (Licence du gouvernement ouvert – Statistique Canada)',
    ],
    built: new Date().toISOString().slice(0, 10),
    areas,
    // [name, province, index in areas or -1, population]
    places: sorted.map((place) => [place.name, place.province, place.area ? areaIndex.get(place.area) : -1, place.population]),
};
writeFileSync(OUTPUT, `${JSON.stringify(json)}\n`);

const counts = new Map();
for (const place of sorted) counts.set(place.province, (counts.get(place.province) ?? 0) + 1);
console.log(`${sorted.length} places (${[...counts].map(([province, count]) => `${province} ${count}`).join(', ')}) → src/address/municipalities.json`);
