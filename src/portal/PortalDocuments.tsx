import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Box, Chip, InputAdornment, MenuItem, Stack, TextField } from '@mui/material';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import { Title, useTranslate } from 'react-admin';
import { PhoneList, PhoneRow } from '../common/DataTable';
import { SectionCard } from '../common/SectionCard';
import { useCompact } from '../compact/useCompact';
import { DownloadIconButton } from '../documents/FileActions';
import { DocumentsIcon } from '../icons';
import { containsAll, searchWords } from '../search/text';
import { DocumentDialog, DocumentGrid, DocumentLine, DocumentTile, EmptyNote, PortalGate, useDocumentPlace } from './parts';
import type { PortalData } from './portalData';
import { projectDocuments } from './PortalProject';
import { useOrgList } from '../orgLists/orgLists';

const DocumentsPage = ({ data }: { data: PortalData }) => {
    const translate = useTranslate();
    const phone = useCompact();
    const [params, setParams] = useSearchParams();
    const [query, setQuery] = useState('');
    const [projectId, setProjectId] = useState('');
    const [category, setCategory] = useState('');
    const placeOf = useDocumentPlace(data);

    const inProject = useMemo(() => {
        const project = data.projects.find((item) => String(item.id) === projectId);
        return project ? new Set(projectDocuments(data, project).map((document) => document.id)) : null;
    }, [data, projectId]);
    const categoryList = useOrgList('document_categories');
    const categories = categoryList.order(data.documents.map((document) => document.category));
    const words = searchWords(query);
    const documents = data.documents.filter(
        (document) =>
            (!inProject || inProject.has(document.id)) &&
            (!category || document.category === category) &&
            containsAll([document.title, document.description, document.file_name, placeOf(document).label], words),
    );

    // A notification's link: /documents?document=<id>
    const openId = params.get('document');
    const opened = openId ? data.documents.find((document) => String(document.id) === openId) : undefined;
    const setOpened = (id: string | null) =>
        setParams((current) => {
            const next = new URLSearchParams(current);
            if (id) next.set('document', id);
            else next.delete('document');
            return next;
        });

    return (
        <Box>
            <Title title="app.portal.documents_title" />
            <SectionCard
                title="app.portal.documents_title"
                icon={<DocumentsIcon />}
                subtitle={translate('app.portal.documents_hint', { organization: data.organization.name })}
            >
                {data.documents.length === 0 ? (
                    <EmptyNote emoji="🗂️" text={translate('app.portal.no_documents', { organization: data.organization.name })} />
                ) : (
                    <Stack gap={2}>
                        <Stack direction={{ xs: 'column', sm: 'row' }} gap={1.5}>
                            <TextField
                                size="small"
                                value={query}
                                onChange={(event) => setQuery(event.target.value)}
                                placeholder={translate('app.portal.search_documents')}
                                sx={{ flex: 1, mt: 0, mb: 0 }}
                                slotProps={{
                                    input: {
                                        startAdornment: (
                                            <InputAdornment position="start">
                                                <SearchRoundedIcon fontSize="small" />
                                            </InputAdornment>
                                        ),
                                    },
                                }}
                            />
                            {data.projects.length > 1 && (
                                <TextField
                                    select
                                    size="small"
                                    value={projectId}
                                    onChange={(event) => setProjectId(event.target.value)}
                                    // Not the theme's full width, or it squeezes the search box beside it.
                                    sx={{ width: { xs: '100%', sm: 280 }, flexShrink: 0, mt: 0, mb: 0 }}
                                    slotProps={{ select: { displayEmpty: true } }}
                                >
                                    <MenuItem value="">{translate('app.portal.all_projects')}</MenuItem>
                                    {data.projects.map((project) => (
                                        <MenuItem key={project.id} value={String(project.id)}>
                                            {project.code ? `${project.code} · ${project.name}` : project.name}
                                        </MenuItem>
                                    ))}
                                </TextField>
                            )}
                        </Stack>
                        {categories.length > 1 && (
                            <Stack direction="row" gap={0.75} flexWrap="wrap">
                                <Chip label={translate('app.common.all')} color={category ? 'default' : 'primary'} variant={category ? 'outlined' : 'filled'} onClick={() => setCategory('')} />
                                {categories.map((code) => (
                                    <Chip
                                        key={code}
                                        label={`${categoryList.view(code).emoji} ${categoryList.label(code)} (${data.documents.filter((document) => document.category === code).length})`}
                                        color={category === code ? 'primary' : 'default'}
                                        variant={category === code ? 'filled' : 'outlined'}
                                        onClick={() => setCategory(category === code ? '' : code)}
                                    />
                                ))}
                            </Stack>
                        )}
                        {documents.length === 0 ? (
                            <EmptyNote emoji="🔎" text={translate('app.portal.no_match')} />
                        ) : phone ? (
                            // A phone: one line each, the download one tap away; a tap on the line shows the document.
                            <PhoneList>
                                {documents.map((document) => (
                                    <PhoneRow
                                        key={document.id}
                                        onClick={() => setOpened(String(document.id))}
                                        main={<DocumentLine document={document} place={placeOf(document)} />}
                                        end={<DownloadIconButton document={document} />}
                                    />
                                ))}
                            </PhoneList>
                        ) : (
                            <DocumentGrid>
                                {documents.map((document) => (
                                    <DocumentTile key={document.id} document={document} place={placeOf(document)} onOpen={() => setOpened(String(document.id))} />
                                ))}
                            </DocumentGrid>
                        )}
                    </Stack>
                )}
            </SectionCard>
            {opened && <DocumentDialog document={opened} data={data} onClose={() => setOpened(null)} />}
        </Box>
    );
};

/** Every document shared with the partner, to search, filter and open. */
export const PortalDocumentsPage = () => <PortalGate>{(data) => <DocumentsPage data={data} />}</PortalGate>;
