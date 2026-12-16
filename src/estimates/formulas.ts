import type { Gas } from '../domain';
import { formatNumber } from '../lib/format';

/** One line of the farm engine (private.compute_farm_emissions). */
export type EmissionLine = {
    source: string;
    gas: Gas;
    category?: string;
    kg: number;
    values: Record<string, number | string>;
};

export type EmissionResult = {
    lines: EmissionLine[];
    totals: Record<Gas, number>;
    co2e: Record<Gas | 'total', number>;
    gwp: { code: string; ch4: number; n2o: number };
    temperature_c?: number;
    temperature_given?: boolean;
    climate_band?: string;
    wet_climate?: boolean;
    warnings: string[];
};

type Formula = {
    /** The equation in symbols; the same in both languages. */
    equation: string;
    /** The same equation with this line's numbers. */
    numbers: (values: Record<string, number | string>, n: (value: number, digits?: number) => string) => string;
    /** IPCC 2006 Guidelines, volume 4 unless stated. */
    reference: string;
};

const num = (value: number | string | undefined) => Number(value ?? 0);

/** The equations the engine applies, keyed by line source. */
export const FORMULAS: Record<string, Formula> = {
    enteric: {
        equation: 'CH₄ = N × EF',
        numbers: (v, n) => `${n(num(v.heads), 2)} × ${n(num(v.ef), 3)}`,
        reference: 'GIEC 2006 / IPCC 2006, vol. 4, ch. 10, eq. 10.19–10.20, table 10.11',
    },
    manure_ch4: {
        equation: 'CH₄ = N × EF(T)',
        numbers: (v, n) => `${n(num(v.heads), 2)} × ${n(num(v.ef), 3)}  (T = ${v.temperature_c} °C)`,
        reference: 'eq. 10.22, tables 10.14–10.16',
    },
    pasture_n2o: {
        equation: 'N₂O = N × Nex × EF₃PRP × 44/28,  Nex = Nrate × TAM / 1000 × 365',
        numbers: (v, n) => `${n(num(v.heads), 2)} × ${n(num(v.nex), 3)} × ${n(num(v.ef3_prp), 4)} × 44/28`,
        reference: 'ch. 11, eq. 11.1, table 11.1; Nex: eq. 10.30, tables 10.19 and 10A',
    },
    manure_n2o: {
        equation: 'N₂O = N × Nex × EF₃(S) × 44/28',
        numbers: (v, n) => `${n(num(v.heads), 2)} × ${n(num(v.nex), 3)} × ${n(num(v.ef3), 4)} × 44/28`,
        reference: 'eq. 10.25, table 10.21',
    },
    manure_n2o_indirect: {
        equation: 'N₂O = N × Nex × FracGasMS × EF₄ × 44/28',
        numbers: (v, n) => `${n(num(v.heads), 2)} × ${n(num(v.nex), 3)} × ${n(num(v.frac_gas_ms), 3)} × ${n(num(v.ef4), 4)} × 44/28`,
        reference: 'eq. 10.26–10.27, table 10.22; EF₄: table 11.3',
    },
    pasture_volatilisation: {
        equation: 'N₂O = N_PRP × FracGASM × EF₄ × 44/28',
        numbers: (v, n) => `${n(num(v.n_kg), 1)} × ${n(num(v.frac_gasm), 3)} × ${n(num(v.ef4), 4)} × 44/28`,
        reference: 'ch. 11, eq. 11.9, table 11.3',
    },
    pasture_leaching: {
        equation: 'N₂O = N_PRP × FracLEACH × EF₅ × 44/28',
        numbers: (v, n) => `${n(num(v.n_kg), 1)} × ${n(num(v.frac_leach), 3)} × ${n(num(v.ef5), 4)} × 44/28`,
        reference: 'ch. 11, eq. 11.10, table 11.3',
    },
    fertilizer_direct: {
        equation: 'N₂O = F_SN × EF₁ × 44/28',
        numbers: (v, n) => `${n(num(v.n_kg), 1)} × ${n(num(v.ef1), 4)} × 44/28`,
        reference: 'ch. 11, eq. 11.1, table 11.1',
    },
    fertilizer_volatilisation: {
        equation: 'N₂O = F_SN × FracGASF × EF₄ × 44/28',
        numbers: (v, n) => `${n(num(v.n_kg), 1)} × ${n(num(v.frac_gas), 3)} × ${n(num(v.ef4), 4)} × 44/28`,
        reference: 'ch. 11, eq. 11.9, table 11.3',
    },
    fertilizer_leaching: {
        equation: 'N₂O = F_SN × FracLEACH × EF₅ × 44/28',
        numbers: (v, n) => `${n(num(v.n_kg), 1)} × ${n(num(v.frac_leach), 3)} × ${n(num(v.ef5), 4)} × 44/28`,
        reference: 'ch. 11, eq. 11.10, table 11.3',
    },
    organic_direct: {
        equation: 'N₂O = F_ON × EF₁ × 44/28',
        numbers: (v, n) => `${n(num(v.n_kg), 1)} × ${n(num(v.ef1), 4)} × 44/28`,
        reference: 'ch. 11, eq. 11.1, table 11.1',
    },
    organic_volatilisation: {
        equation: 'N₂O = F_ON × FracGASM × EF₄ × 44/28',
        numbers: (v, n) => `${n(num(v.n_kg), 1)} × ${n(num(v.frac_gas), 3)} × ${n(num(v.ef4), 4)} × 44/28`,
        reference: 'ch. 11, eq. 11.9, table 11.3',
    },
    organic_leaching: {
        equation: 'N₂O = F_ON × FracLEACH × EF₅ × 44/28',
        numbers: (v, n) => `${n(num(v.n_kg), 1)} × ${n(num(v.frac_leach), 3)} × ${n(num(v.ef5), 4)} × 44/28`,
        reference: 'ch. 11, eq. 11.10, table 11.3',
    },
    liming: {
        equation: 'CO₂ = (M_CaCO₃ × EF_CaCO₃ + M_CaMg(CO₃)₂ × EF_dol) × 44/12',
        numbers: (v, n) =>
            `(${n(num(v.limestone_t), 3)} t × ${n(num(v.ef_limestone), 2)} + ${n(num(v.dolomite_t), 3)} t × ${n(num(v.ef_dolomite), 2)}) × 44/12 × 1000`,
        reference: 'ch. 11, eq. 11.12',
    },
    urea: {
        equation: 'CO₂ = M_urea × EF × 44/12',
        numbers: (v, n) => `${n(num(v.urea_t), 3)} t × ${n(num(v.ef), 2)} × 44/12 × 1000`,
        reference: 'ch. 11, eq. 11.13',
    },
    fuel: {
        equation: 'CO₂ = L × EF',
        numbers: (v, n) => `${n(num(v.litres), 1)} L × ${n(num(v.ef), 3)} kg/L`,
        reference: 'vol. 2, ch. 3, Tier 1 (table 3.3.1)',
    },
    // Method 1 (enteric only) estimates
    enteric_v1: {
        equation: 'CH₄ = N × EF',
        numbers: (v, n) => `${n(num(v.heads), 2)} × ${n(num(v.ef), 3)}`,
        reference: 'eq. 10.19–10.20, table 10.11',
    },
};

/** The equation with this line's numbers, written the way the user reads numbers. */
export const formulaWithNumbers = (line: EmissionLine, locale: string) => {
    const formula = FORMULAS[line.source];
    if (!formula) return null;
    const n = (value: number, digits = 3) => formatNumber(value, locale, digits);
    return `${formula.numbers(line.values ?? {}, n)} = ${n(line.kg, 2)} kg ${gasLabel(line.gas)}`;
};

export const CO2E_EQUATION = (gwp: { ch4: number; n2o: number }, locale: string) =>
    `CO₂e = CH₄ × ${formatNumber(gwp.ch4, locale)} + N₂O × ${formatNumber(gwp.n2o, locale)} + CO₂`;

/** The estimate that counts for a farm: the latest year, then the latest calculation. */
export const latestPerFarm = <T extends { farm_id?: unknown; year?: unknown; created_at?: unknown }>(estimates: T[]): T[] => {
    const best = new Map<string, T>();
    for (const estimate of estimates) {
        const key = String(estimate.farm_id);
        const current = best.get(key);
        const newer =
            !current ||
            Number(estimate.year) > Number(current.year) ||
            (Number(estimate.year) === Number(current.year) && String(estimate.created_at) > String(current.created_at));
        if (newer) best.set(key, estimate);
    }
    return [...best.values()];
};

/** Subscripted for display: "CH4" → "CH₄". */
export const gasLabel = (gas: string) => gas.replace('CH4', 'CH₄').replace('N2O', 'N₂O').replace('CO2', 'CO₂');

/** A v1 estimate (enteric fermentation only) in the shape of the farm engine's result. */
export const resultFromV1 = (estimate: Record<string, unknown>): EmissionResult => {
    const results = (estimate.results ?? {}) as { breakdown?: { category: string; head_count: number; factor_kg_ch4_per_head: number; ch4_kg: number }[] };
    const gwp = Number(estimate.co2e_kg) && Number(estimate.ch4_kg) ? Number(estimate.co2e_kg) / Number(estimate.ch4_kg) : 27;
    const ch4 = Number(estimate.ch4_kg ?? 0);
    return {
        lines: (results.breakdown ?? []).map((row) => ({
            source: 'enteric_v1',
            gas: 'CH4',
            category: row.category,
            kg: row.ch4_kg,
            values: { heads: row.head_count, ef: row.factor_kg_ch4_per_head },
        })),
        totals: { CH4: ch4, N2O: 0, CO2: 0 },
        co2e: { CH4: Number(estimate.co2e_kg ?? 0), N2O: 0, CO2: 0, total: Number(estimate.co2e_kg ?? 0) },
        gwp: { code: String(estimate.gwp_set_code ?? ''), ch4: Math.round(gwp), n2o: 0 },
        warnings: ((estimate.warnings ?? []) as string[]).map((warning) =>
            warning.split(':').length === 2 ? warning.replace('no_factor:', 'no_factor:enteric:') : warning,
        ),
    };
};

/** "no_frac_gas:poultry:solid_storage" → a sentence. */
export const warningText = (warning: string, translate: (key: string, options?: Record<string, unknown>) => string) => {
    const [kind, first, second] = warning.split(':');
    const category = (code?: string) => translate(`app.category.${code}`, { _: code ?? '' });
    if (kind === 'no_factor') return translate(`app.emissions.warning.no_factor_${first}`, { category: category(second), _: warning });
    if (kind === 'no_frac_gas') {
        return translate('app.emissions.warning.no_frac_gas', {
            category: category(first),
            system: translate(`app.manure_system.${second}`, { _: second }),
        });
    }
    return warning;
};
