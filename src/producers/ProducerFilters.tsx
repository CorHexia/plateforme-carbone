import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { useGetList, useListContext, useTranslate, type RaRecord } from 'react-admin';
import { BucketSelect, ChipDivider, FilterBar, MultiPicker, ToggleChips } from '../common/FilterBar';
import { recentBuckets, yearBuckets } from '../common/filters';
import { PRODUCER_KINDS, PRODUCER_STATUSES, PRODUCTION_EMOJI, PRODUCTION_TYPES, STATUS_COLORS, type ProjectStatus } from '../domain';
import { ProjectsIcon } from '../icons';
import { areaTint } from '../theme';

// The producers list's filters, all in sight: words (name, reference, city,
// region…), the projects they are enrolled in, what their farms produce, when
// they were added or joined, their status and kind. Projects and productions
// are matched through the enrollments and the farms (LINKED_FILTERS in the
// data provider).

type ProjectOption = RaRecord & { name: string; code: string | null; status: ProjectStatus };
type ProductionOption = { id: (typeof PRODUCTION_TYPES)[number]; name: string };

export const ProjectBadge = ({ size }: { size: number }) => (
    <Box sx={{ width: size, height: size, borderRadius: `${Math.round(size * 0.28)}px`, display: 'grid', placeItems: 'center', bgcolor: areaTint('projects'), flexShrink: 0 }}>
        <ProjectsIcon size={Math.round(size * 0.68)} />
    </Box>
);

export const Emoji = ({ emoji, size }: { emoji: string; size: number }) => (
    <Box aria-hidden sx={{ width: size, height: size, display: 'grid', placeItems: 'center', fontSize: size * 0.72, lineHeight: 1, flexShrink: 0 }}>
        {emoji}
    </Box>
);

export const ProducerFilterBar = ({ action, tools }: { action?: ReactNode; tools?: ReactNode }) => {
    const translate = useTranslate();
    const { total } = useListContext();
    const { data: projects = [] } = useGetList<ProjectOption>('projects', {
        pagination: { page: 1, perPage: 500 },
        sort: { field: 'name', order: 'ASC' },
    });
    const productions: ProductionOption[] = PRODUCTION_TYPES.map((code) => ({ id: code, name: translate(`app.production_type.${code}`) }));

    return (
        <FilterBar
            placeholder={translate('app.producer.search')}
            count={translate('app.producer.count', { smart_count: total ?? 0 })}
            action={action}
            tools={tools}
            fields={
                <>
                    <MultiPicker<ProjectOption>
                        label={translate('app.menu.projects')}
                        options={projects}
                        column="project_id"
                        name={(project) => project.name}
                        picture={(_project, size) => <ProjectBadge size={size} />}
                        detail={(project) => [project.code, translate(`app.project_status.${project.status}`)].filter(Boolean).join(' · ')}
                        count={(count) => translate('app.projects.count', { smart_count: count })}
                        width={190}
                    />
                    <MultiPicker<ProductionOption>
                        label={translate('app.filters.production')}
                        options={productions}
                        column="production_types"
                        name={(production) => production.name}
                        picture={(production, size) => <Emoji emoji={PRODUCTION_EMOJI[production.id]} size={size} />}
                        count={(count) => translate('app.filters.production_count', { smart_count: count })}
                        width={180}
                    />
                    <BucketSelect label={translate('app.filters.added')} buckets={recentBuckets('created_at')} custom="created_at" width={160} />
                    <BucketSelect label={translate('resources.producers.fields.joined_on')} buckets={yearBuckets('joined_on')} width={170} />
                </>
            }
            toggles={
                <>
                    <ToggleChips
                        column="status"
                        values={PRODUCER_STATUSES}
                        label={(status) => translate(`app.status.${status}`)}
                        color={(status) => STATUS_COLORS[status]}
                    />
                    <ChipDivider />
                    <ToggleChips column="kind" values={PRODUCER_KINDS} label={(kind) => translate(`app.kind.${kind}`)} dot={false} />
                </>
            }
        />
    );
};
