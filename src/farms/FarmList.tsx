import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { Box, Stack, Tooltip, Typography } from '@mui/material';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import { useNavigate } from 'react-router-dom';
import {
    CreateButton,
    DatagridConfigurable,
    FunctionField,
    Pagination,
    RecordContextProvider,
    ReferenceField,
    SelectColumnsButton,
    useGetList,
    useListContext,
    useLocaleState,
    useRecordContext,
    useTranslate,
    type RaRecord,
} from 'react-admin';
import { Faint, PhoneList, PhoneRow, TooltipLines } from '../common/DataTable';
import { FilterBar, IconTool, MultiPicker } from '../common/FilterBar';
import { ListPage } from '../common/ListPage';
import { useCompact } from '../compact/useCompact';
import { LocalDateField, LocalNumberField } from '../common/localized';
import { SectionCard } from '../common/SectionCard';
import { PRODUCTION_EMOJI, PRODUCTION_TYPES, type ProjectStatus } from '../domain';
import type { FarmPractice } from '../farmPractices/incentives';
import { FarmsIcon } from '../icons';
import { formatNumber } from '../lib/format';
import { ProducerAvatar } from '../producers/ProducerAvatar';
import { Emoji, ProjectBadge } from '../producers/ProducerFilters';
import { farmCarbon, tonnesDigits, type CarbonAssessment, type FarmCarbon } from '../program/farmCarbon';
import type { FarmEnrollment } from '../program/useFarmProjects';
import { EVERY_ROW } from '../providers/dataProvider';
import { areaTint, tokens } from '../theme';

type ProducerOption = RaRecord & { display_name: string; city: string | null };
type ProjectOption = RaRecord & { name: string; code: string | null; status: ProjectStatus };
type ProductionOption = { id: (typeof PRODUCTION_TYPES)[number]; name: string };

// The farms list's filters, each one line high: words, the producers the farms
// belong to, the projects they are enrolled in, what they raise. (The twelve
// productions used to be twelve chips, on three rows.)
const FarmFilterBar = () => {
    const translate = useTranslate();
    const phone = useCompact();
    const { total } = useListContext();
    const { data: producers = [] } = useGetList<ProducerOption>('producers', {
        pagination: { page: 1, perPage: 1000 },
        sort: { field: 'display_name', order: 'ASC' },
    });
    const { data: projects = [] } = useGetList<ProjectOption>('projects', {
        pagination: { page: 1, perPage: 500 },
        sort: { field: 'name', order: 'ASC' },
    });
    const productions: ProductionOption[] = PRODUCTION_TYPES.map((code) => ({ id: code, name: translate(`app.production_type.${code}`) }));

    return (
        <FilterBar
            placeholder={translate('app.farm.search')}
            count={translate('app.farm.count', { smart_count: total ?? 0 })}
            tools={
                !phone && (
                    <IconTool title={translate('ra.action.select_columns')}>
                        <SelectColumnsButton preferenceKey={COLUMNS_KEY} />
                    </IconTool>
                )
            }
            fields={
                <>
                    <MultiPicker<ProducerOption>
                        label={translate('app.menu.producers')}
                        options={producers}
                        column="producer_id"
                        name={(producer) => producer.display_name}
                        picture={(producer, size) => <ProducerAvatar producer={producer as never} size={size} />}
                        detail={(producer) => producer.city ?? undefined}
                        count={(count) => translate('app.producer.count', { smart_count: count })}
                        width={200}
                    />
                    <MultiPicker<ProjectOption>
                        label={translate('app.menu.projects')}
                        options={projects}
                        column="project_id"
                        name={(project) => project.name}
                        picture={(_project, size) => <ProjectBadge size={size} />}
                        detail={(project) => [project.code, translate(`app.project_status.${project.status}`)].filter(Boolean).join(' · ')}
                        count={(count) => translate('app.projects.count', { smart_count: count })}
                        width={180}
                    />
                    <MultiPicker<ProductionOption>
                        label={translate('app.filters.production')}
                        options={productions}
                        column="production_types@ov"
                        name={(production) => production.name}
                        picture={(production, size) => <Emoji emoji={PRODUCTION_EMOJI[production.id]} size={size} />}
                        count={(count) => translate('app.filters.production_count', { smart_count: count })}
                        width={170}
                    />
                </>
            }
            toggles={null}
        />
    );
};

// The program, farm by farm ------------------------------------------------------------------------

/** What the program knows of a farm: the projects it is enrolled in, and its carbon numbers (src/program/farmCarbon.ts). */
type FarmProgram = { enrollments: FarmEnrollment[]; carbon: FarmCarbon };

/** By farm, for the farms on the page; null until it is loaded (a cell then stays empty instead of saying "none"). */
const ProgramContext = createContext<Map<string, FarmProgram> | null>(null);

/** Current enrollments before the farms that left, then by project code. */
const byStanding = (a: FarmEnrollment, b: FarmEnrollment) =>
    Number(a.status === 'withdrawn') - Number(b.status === 'withdrawn') ||
    (a.project?.code ?? a.project?.name ?? '').localeCompare(b.project?.code ?? b.project?.name ?? '', 'fr', { numeric: true });

/**
 * Loads what the program knows of the farms shown, for those farms only (a
 * page of the list, not the whole program): their enrollments, their
 * reference bilans and their practices.
 */
const FarmProgramProvider = ({ children }: { children: ReactNode }) => {
    const { data } = useListContext<RaRecord & { production_types: string[] | null }>();
    const farms = data ?? NONE;
    const ids = useMemo(() => farms.map((farm) => String(farm.id)), [farms]);
    const enabled = ids.length > 0;
    const enrollments = useGetList<FarmEnrollment>('project_farms', { ...EVERY_ROW, filter: { farm_id: ids }, sort: { field: 'created_at', order: 'ASC' } }, { enabled });
    const assessments = useGetList<CarbonAssessment & RaRecord>(
        'farm_carbon_assessments',
        { ...EVERY_ROW, filter: { farm_id: ids, kind: 'reference' }, sort: { field: 'year', order: 'ASC' } },
        { enabled },
    );
    const practices = useGetList<FarmPractice>('farm_practices', { ...EVERY_ROW, filter: { farm_id: ids }, sort: { field: 'created_at', order: 'ASC' } }, { enabled });

    const program = useMemo(() => {
        if (!enrollments.data || !assessments.data || !practices.data) return null;
        const group = <Row extends { farm_id: string }>(rows: Row[]) => {
            const groups = new Map<string, Row[]>();
            for (const row of rows) groups.set(row.farm_id, [...(groups.get(row.farm_id) ?? []), row]);
            return groups;
        };
        const enrolled = group(enrollments.data.filter((row) => row.project));
        const assessed = group(assessments.data);
        const practised = group(practices.data);
        return new Map(
            farms.map((farm) => {
                const id = String(farm.id);
                return [
                    id,
                    {
                        enrollments: [...(enrolled.get(id) ?? [])].sort(byStanding),
                        carbon: farmCarbon(farm.production_types, assessed.get(id) ?? [], practised.get(id) ?? []),
                    },
                ] as const;
            }),
        );
    }, [farms, enrollments.data, assessments.data, practices.data]);

    return <ProgramContext.Provider value={program}>{children}</ProgramContext.Provider>;
};

const NONE: never[] = [];

/** The farm's program data: undefined while it loads. */
const useFarmProgram = () => {
    const farm = useRecordContext();
    const program = useContext(ProgramContext);
    return program && farm ? program.get(String(farm.id)) : undefined;
};

/** A project's code as a small tag; dashed and greyed for a farm that has left it. */
const ProjectTag = ({ enrollment }: { enrollment: FarmEnrollment }) => {
    const withdrawn = enrollment.status === 'withdrawn';
    return (
        <Box
            component="span"
            sx={{
                px: 0.75,
                borderRadius: '6px',
                border: `1px ${withdrawn ? 'dashed' : 'solid'} ${tokens.borderStrong}`,
                bgcolor: withdrawn ? 'transparent' : tokens.surface,
                color: withdrawn ? 'text.disabled' : 'text.primary',
                fontSize: 12.5,
                fontWeight: 600,
                lineHeight: '20px',
                whiteSpace: 'nowrap',
            }}
        >
            {enrollment.project?.code || enrollment.project?.name}
        </Box>
    );
};

/** The projects the farm is enrolled in: their codes, the names and where the farm stands in each on hover. */
const ProjectsField = (_props: { source: string; label?: string; sortable?: boolean }) => {
    const translate = useTranslate();
    const program = useFarmProgram();
    if (!program) return null;
    if (program.enrollments.length === 0) return <Faint />;
    return (
        <Tooltip
            arrow
            placement="top"
            disableInteractive
            title={
                <TooltipLines
                    title={translate('app.farm.col_projects')}
                    lines={program.enrollments.map((row) => `${row.project?.name} : ${translate(`app.enrollment_status.${row.status}`).toLowerCase()}`)}
                />
            }
        >
            <Stack direction="row" gap={0.5} component="span" sx={{ display: 'inline-flex' }}>
                {program.enrollments.map((row) => (
                    <ProjectTag key={row.id} enrollment={row} />
                ))}
            </Stack>
        </Tooltip>
    );
};

/** A figure and, under it, what places it (its year, its target), like the farm's name over its producer. */
const Figure = ({ value, under }: { value: ReactNode; under?: ReactNode }) => (
    <Box sx={{ fontVariantNumeric: 'tabular-nums', lineHeight: 1.35 }}>
        <Box sx={{ fontSize: 14 }}>{value}</Box>
        {under && <Box sx={{ fontSize: 12.5, color: 'text.secondary' }}>{under}</Box>}
    </Box>
);

/** The farm's reference bilan: its emissions, and the year under them. */
const ReferenceBilanField = (_props: { source: string; label?: string; sortable?: boolean }) => {
    const [locale] = useLocaleState();
    const program = useFarmProgram();
    if (!program) return null;
    const { reference } = program.carbon;
    if (!reference) return <Faint />;
    return <Figure value={reference.total !== null ? formatNumber(reference.total, locale) : <Faint />} under={reference.year} />;
};
ReferenceBilanField.textAlign = 'right';

/** What the farm's practices have reduced so far, over what they aim at. */
const ReductionsField = (_props: { source: string; label?: string; sortable?: boolean }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const program = useFarmProgram();
    if (!program) return null;
    const { reductions } = program.carbon;
    if (!reductions) return <Faint />;
    return (
        <Figure
            value={formatNumber(reductions.observed, locale, tonnesDigits(reductions.observed))}
            under={reductions.estimated > 0 ? translate('app.farm.of_target', { target: formatNumber(reductions.estimated, locale) }) : undefined}
        />
    );
};
ReductionsField.textAlign = 'right';

// The table ----------------------------------------------------------------------------------------

/** The farm, and under it the producer it belongs to (a link to the producer) and its town. */
const FarmNameField = (_props: { source: string; label?: string }) => {
    const farm = useRecordContext();
    if (!farm) return null;
    const first = (farm.production_types as string[] | null)?.[0] as keyof typeof PRODUCTION_EMOJI | undefined;
    return (
        <Stack direction="row" alignItems="center" gap={1.25} sx={{ minWidth: 0 }}>
            <Box sx={{ width: 32, height: 32, borderRadius: '9px', display: 'grid', placeItems: 'center', bgcolor: areaTint('farms'), fontSize: 16, flexShrink: 0 }} aria-hidden>
                {first ? PRODUCTION_EMOJI[first] : '🏡'}
            </Box>
            <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontWeight: 600, fontSize: 14, whiteSpace: 'nowrap' }}>{farm.name}</Typography>
                <Box
                    sx={{
                        whiteSpace: 'nowrap',
                        fontSize: 12.5,
                        color: 'text.secondary',
                        '& a, & span': { fontSize: '12.5px !important', fontWeight: 400, color: `${tokens.textSecondary} !important`, textDecoration: 'none' },
                        '& a:hover': { textDecoration: 'underline' },
                    }}
                >
                    <ReferenceField source="producer_id" reference="producers" link="show" />
                    {farm.city ? ` · ${farm.city}` : ''}
                </Box>
            </Box>
        </Stack>
    );
};

/** What the farm raises, on one line; cut with "…" when the table is short of room (all of it on hover). */
const ProductionsField = (_props: { source: string; label?: string; sortable?: boolean }) => {
    const farm = useRecordContext();
    const translate = useTranslate();
    const codes = (farm?.production_types as (keyof typeof PRODUCTION_EMOJI)[] | null) ?? [];
    if (codes.length === 0) return <Faint />;
    const names = codes.map((code) => translate(`app.production_type.${code}`));
    return (
        <Box component="span" title={names.join(', ')} sx={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {codes.map((code, index) => `${PRODUCTION_EMOJI[code] ?? ''} ${names[index]}`.trim()).join(' · ')}
        </Box>
    );
};

const TemperatureField = (_props: { source: string; label?: string }) => {
    const farm = useRecordContext();
    const [locale] = useLocaleState();
    if (farm?.average_temperature_c == null) return <span>—</span>;
    return <span>{formatNumber(Number(farm.average_temperature_c), locale, 1)} °C</span>;
};
TemperatureField.textAlign = 'right';

/** The farms on a phone: one line each (its projects, what it raises, where), a tap opens it. */
const FarmPhoneList = () => {
    const { data = [], isPending } = useListContext();
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const navigate = useNavigate();
    const program = useContext(ProgramContext);
    if (!isPending && data.length === 0) {
        return (
            <Typography variant="body2" color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
                {translate('ra.navigation.no_results')}
            </Typography>
        );
    }
    return (
        <PhoneList>
            {data.map((farm) => {
                const codes = (farm.production_types as (keyof typeof PRODUCTION_EMOJI)[] | null) ?? [];
                const place = [farm.city, farm.region].filter(Boolean).join(', ');
                const enrollments = program?.get(String(farm.id))?.enrollments ?? [];
                return (
                    <RecordContextProvider key={farm.id} value={farm}>
                        <PhoneRow
                            onClick={() => navigate(`/farms/${farm.id}/show`)}
                            main={
                                <Stack direction="row" alignItems="center" gap={1.25} sx={{ minWidth: 0 }}>
                                    <Box
                                        aria-hidden
                                        sx={{ width: 38, height: 38, borderRadius: '11px', display: 'grid', placeItems: 'center', bgcolor: areaTint('farms'), fontSize: 19, flexShrink: 0 }}
                                    >
                                        {codes[0] ? PRODUCTION_EMOJI[codes[0]] : '🏡'}
                                    </Box>
                                    <Box sx={{ minWidth: 0 }}>
                                        <Typography sx={{ fontWeight: 650, fontSize: 15, lineHeight: 1.3 }} noWrap>
                                            {farm.name}
                                        </Typography>
                                        <Box
                                            sx={{
                                                fontSize: 13,
                                                color: 'text.secondary',
                                                whiteSpace: 'nowrap',
                                                overflow: 'hidden',
                                                textOverflow: 'ellipsis',
                                                '& span': { fontSize: '13px !important', color: `${tokens.textSecondary} !important` },
                                            }}
                                        >
                                            <ReferenceField source="producer_id" reference="producers" link={false} />
                                        </Box>
                                    </Box>
                                </Stack>
                            }
                            details={[
                                ...enrollments.map((row) => <ProjectTag key={row.id} enrollment={row} />),
                                ...[
                                    codes.map((code) => translate(`app.production_type.${code}`)).join(' · '),
                                    place,
                                    farm.total_area_ha != null ? `${formatNumber(Number(farm.total_area_ha), locale, 1)} ha` : null,
                                ]
                                    .filter(Boolean)
                                    .map((text) => <span key={String(text)}>{text}</span>),
                            ]}
                            end={<ChevronRightRoundedIcon sx={{ color: 'text.disabled', mt: 1 }} />}
                        />
                    </RecordContextProvider>
                );
            })}
        </PhoneList>
    );
};

/** Where the choice of columns is kept. "v2": the columns changed (the program's were added), so an older choice no longer fits. */
const COLUMNS_KEY = 'farms.datagrid.v2';

const tableSx = {
    // With every column added on a small screen, the table scrolls inside its card: never the page.
    overflowX: 'auto',
    // A little tighter under 1200 px, where every pixel of the four columns left counts.
    '& .RaDatagrid-headerCell, & .RaDatagrid-rowCell': { whiteSpace: 'nowrap', px: { xs: 1.25, lg: 2 } },
    // The productions take the room the other columns leave and are cut with "…" when it is short (all of them on
    // hover): the table fits its card on a 1280 px screen with the menu open, and still does on a wider one with a
    // column added from "Colonnes". Under 1200 px (a tablet on its side) they step aside for the program's columns:
    // the farm's first production stays, as its picture.
    '& .column-production_types': { display: { xs: 'none', lg: 'table-cell' }, width: '100%', maxWidth: 0, minWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis' },
    // "Référence (t CO₂e)": the unit goes under the word, so the column is as wide as its numbers.
    '& th.column-reference, & th.column-reductions': { whiteSpace: 'normal', lineHeight: 1.25, minWidth: 104 },
} as const;

/**
 * Every farm, with the producer it belongs to: one line each, what tells
 * farms apart (what it raises, its town under its name), then where it stands
 * in the program: its projects, the emissions it starts from and what it has
 * reduced. Its region, its area, the temperature and the date it was added
 * are a click away in "Colonnes".
 */
export const FarmList = () => {
    const translate = useTranslate();
    const phone = useCompact();
    if (phone) {
        return (
            <ListPage sort={{ field: 'name', order: 'ASC' }} perPage={25} actions={false} component="div" pagination={false} title="app.menu.farms">
                <FarmProgramProvider>
                    <FarmFilterBar />
                    <FarmPhoneList />
                    <Pagination rowsPerPageOptions={[25, 50, 100]} />
                    <CreateButton label="app.farm.add" />
                </FarmProgramProvider>
            </ListPage>
        );
    }
    return (
        <ListPage
            sort={{ field: 'name', order: 'ASC' }}
            perPage={25}
            actions={false}
            component="div"
            pagination={false}
            title="app.menu.farms"
            // The list is as wide as its place, not as its table: a table too wide for it scrolls inside its card (tableSx).
            sx={{ '& .RaList-main': { minWidth: 0 } }}
        >
            <SectionCard title="app.farm.list_title" icon={<FarmsIcon />} subtitle={translate('app.farm.list_hint')} action={<CreateButton label="app.farm.add" variant="contained" />}>
                <FarmFilterBar />
                <FarmProgramProvider>
                    <DatagridConfigurable
                        rowClick="show"
                        bulkActionButtons={false}
                        preferenceKey={COLUMNS_KEY}
                        omit={['city', 'total_area_ha', 'average_temperature_c', 'created_at']}
                        sx={tableSx}
                    >
                        <FarmNameField source="name" label="resources.farms.fields.name" />
                        <ProductionsField source="production_types" label="resources.farms.fields.production_types" sortable={false} />
                        <ProjectsField source="projects" label="app.farm.col_projects" sortable={false} />
                        <ReferenceBilanField source="reference" label="app.farm.col_reference" sortable={false} />
                        <ReductionsField source="reductions" label="app.farm.col_reductions" sortable={false} />
                        <FunctionField
                            source="city"
                            label="app.farm.col_place"
                            render={(farm: RaRecord) => [farm.city, farm.region].filter(Boolean).join(', ') || '—'}
                        />
                        <LocalNumberField source="total_area_ha" options={{ maximumFractionDigits: 1 }} />
                        <TemperatureField source="average_temperature_c" />
                        <LocalDateField source="created_at" />
                    </DatagridConfigurable>
                </FarmProgramProvider>
                <Pagination rowsPerPageOptions={[25, 50, 100]} />
            </SectionCard>
        </ListPage>
    );
};
