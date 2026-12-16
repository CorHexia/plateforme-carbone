// "Exports Excel": the templates a person can use (their own and the
// team's), and the screen that builds one. The builder opens over the same
// address (?edit=new, ?edit=<id>, &project=<id> from a project's page), so
// the browser's back button returns to the list.
import { useState, type MouseEvent } from 'react';
import {
    Box,
    Button,
    Card,
    CircularProgress,
    IconButton,
    LinearProgress,
    ListItemIcon,
    ListItemText,
    Menu,
    MenuItem,
    Stack,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    Tooltip,
    Typography,
} from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import EditRoundedIcon from '@mui/icons-material/EditRounded';
import FileDownloadRoundedIcon from '@mui/icons-material/FileDownloadRounded';
import MoreVertRoundedIcon from '@mui/icons-material/MoreVertRounded';
import { useSearchParams } from 'react-router-dom';
import { Title, useCreate, useDelete, useGetList, useLocaleState, useNotify, useTranslate } from 'react-admin';
import { useCompact } from '../compact/useCompact';
import { useConfirm } from '../common/confirm';
import { Col, Faint, PhoneList, PhoneRow, TableFrame } from '../common/DataTable';
import { timeAgo } from '../lib/format';
import { readDefinition, writeDefinition, type ExportTemplate } from './definition';
import { ExportBuilder } from './ExportBuilder';
import { ExportsIcon } from './ExportsIcon';
import { TEMPLATE_LIST, isNameTaken, useExportTemplate, useTemplateRights } from './hooks';
import { SharingChip } from './SharingChip';

const TemplateMenu = ({ template, onOpen }: { template: ExportTemplate; onOpen: () => void }) => {
    const translate = useTranslate();
    const notify = useNotify();
    const confirm = useConfirm();
    const rights = useTemplateRights();
    const [create] = useCreate();
    const [remove] = useDelete();
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const close = () => setAnchor(null);
    const canChange = rights.canChange(template);

    // A copy is personal; when its name is taken among the person's own, it gets a number.
    const copy = async () => {
        close();
        const base = translate('app.exports.copy_name', { name: template.name });
        for (let attempt = 1; attempt <= 5; attempt += 1) {
            try {
                await create(
                    'export_templates',
                    {
                        data: {
                            organization_id: template.organization_id,
                            name: attempt === 1 ? base : `${base} ${attempt}`,
                            description: template.description,
                            shared: false,
                            definition: writeDefinition(readDefinition(template.definition)),
                        },
                    },
                    { returnPromise: true },
                );
                notify('app.exports.copied', { type: 'success' });
                return;
            } catch (error) {
                if (!isNameTaken(error)) {
                    notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });
                    return;
                }
            }
        }
        notify('app.exports.name_taken', { type: 'error' });
    };

    const deleteTemplate = async () => {
        close();
        const ok = await confirm(translate(template.shared ? 'app.exports.delete_body_shared' : 'app.exports.delete_body', { name: template.name }), {
            title: translate('app.exports.delete_title'),
            confirm: 'app.exports.delete',
            danger: true,
        });
        if (!ok) return;
        remove(
            'export_templates',
            { id: template.id, previousData: template },
            {
                mutationMode: 'pessimistic',
                onSuccess: () => notify('app.exports.deleted', { type: 'success' }),
                onError: (error) => notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' }),
            },
        );
    };

    return (
        <>
            <Tooltip title={translate('app.exports.more')}>
                <IconButton
                    size="small"
                    aria-label={translate('app.exports.more')}
                    onClick={(event: MouseEvent<HTMLElement>) => {
                        event.stopPropagation();
                        setAnchor(event.currentTarget);
                    }}
                >
                    <MoreVertRoundedIcon fontSize="small" />
                </IconButton>
            </Tooltip>
            <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={close} onClick={(event) => event.stopPropagation()}>
                <MenuItem
                    onClick={() => {
                        close();
                        onOpen();
                    }}
                >
                    <ListItemIcon>
                        <EditRoundedIcon fontSize="small" />
                    </ListItemIcon>
                    <ListItemText>{translate(canChange ? 'app.exports.edit' : 'app.exports.open')}</ListItemText>
                </MenuItem>
                <MenuItem onClick={copy}>
                    <ListItemIcon>
                        <ContentCopyRoundedIcon fontSize="small" />
                    </ListItemIcon>
                    <ListItemText>{translate('app.exports.copy')}</ListItemText>
                </MenuItem>
                {canChange && (
                    <MenuItem onClick={deleteTemplate} sx={{ color: 'error.main' }}>
                        <ListItemIcon sx={{ color: 'inherit' }}>
                            <DeleteOutlineRoundedIcon fontSize="small" />
                        </ListItemIcon>
                        <ListItemText>{translate('app.exports.delete')}</ListItemText>
                    </MenuItem>
                )}
            </Menu>
        </>
    );
};

const ExportButton = ({ busy, onClick, iconOnly }: { busy: boolean; onClick: () => void; iconOnly?: boolean }) => {
    const translate = useTranslate();
    const icon = busy ? <CircularProgress size={16} color="inherit" /> : <FileDownloadRoundedIcon fontSize="small" />;
    const click = (event: MouseEvent) => {
        event.stopPropagation();
        onClick();
    };
    return iconOnly ? (
        <Tooltip title={translate('app.exports.export')}>
            <span>
                <IconButton size="small" color="primary" disabled={busy} aria-label={translate('app.exports.export')} onClick={click}>
                    {icon}
                </IconButton>
            </span>
        </Tooltip>
    ) : (
        <Button size="small" variant="outlined" startIcon={icon} disabled={busy} onClick={click} sx={{ whiteSpace: 'nowrap' }}>
            {translate('app.exports.export')}
        </Button>
    );
};

const TemplateList = ({ onOpen, onNew }: { onOpen: (id: string) => void; onNew: () => void }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const compact = useCompact();
    const { data, isPending } = useGetList<ExportTemplate>('export_templates', TEMPLATE_LIST);
    const { data: people } = useGetList<{ id: string; full_name: string | null; email: string | null }>(
        'profiles',
        { pagination: { page: 1, perPage: 1000 }, sort: { field: 'full_name', order: 'ASC' } },
        { staleTime: 60_000 },
    );
    const { run, busy } = useExportTemplate();
    const author = (id: string | null) => {
        const person = people?.find((entry) => entry.id === id);
        return person ? person.full_name || person.email : null;
    };
    const templates = data ?? [];
    const levelOf = (template: ExportTemplate) => translate(`app.exports.level.${readDefinition(template.definition).level}`, { _: '—' });
    const columnCount = (template: ExportTemplate) => translate('app.exports.columns_count', { smart_count: readDefinition(template.definition).columns.length });

    if (isPending) return <LinearProgress />;
    if (templates.length === 0) {
        return (
            <Card sx={{ p: { xs: 3, md: 5 }, textAlign: 'center' }}>
                <Box sx={{ display: 'inline-flex', mb: 1.5 }}>
                    <ExportsIcon size={44} />
                </Box>
                <Typography variant="h6" component="h2" sx={{ fontWeight: 700 }}>
                    {translate('app.exports.empty_title')}
                </Typography>
                <Typography color="text.secondary" sx={{ maxWidth: 520, mx: 'auto', mt: 0.75, mb: 2.5 }}>
                    {translate('app.exports.empty_body')}
                </Typography>
                <Button variant="contained" startIcon={<AddRoundedIcon />} onClick={onNew}>
                    {translate('app.exports.new')}
                </Button>
            </Card>
        );
    }

    if (compact) {
        return (
            <PhoneList>
                {templates.map((template) => (
                    <PhoneRow
                        key={template.id}
                        onClick={() => onOpen(template.id)}
                        main={
                            <Typography sx={{ fontWeight: 600, fontSize: 15, lineHeight: 1.35, overflowWrap: 'anywhere' }}>{template.name}</Typography>
                        }
                        details={
                            <>
                                <span>{levelOf(template)}</span>
                                <span>{columnCount(template)}</span>
                                <SharingChip shared={template.shared} />
                            </>
                        }
                        end={
                            <Stack direction="row" alignItems="center">
                                <ExportButton iconOnly busy={busy === template.id} onClick={() => run(template)} />
                                <TemplateMenu template={template} onOpen={() => onOpen(template.id)} />
                            </Stack>
                        }
                    />
                ))}
            </PhoneList>
        );
    }

    return (
        <TableFrame minWidth={860}>
            <colgroup>
                <Col />
                <Col width={130} />
                <Col width={120} />
                <Col width={130} />
                <Col width={170} />
                <Col width={130} />
                <Col width={150} />
            </colgroup>
            <TableHead>
                <TableRow>
                    <TableCell className="pinned">{translate('app.exports.list.name')}</TableCell>
                    <TableCell>{translate('app.exports.list.level')}</TableCell>
                    <TableCell>{translate('app.exports.list.columns')}</TableCell>
                    <TableCell>{translate('app.exports.list.sharing')}</TableCell>
                    <TableCell>{translate('app.exports.list.author')}</TableCell>
                    <TableCell>{translate('app.exports.list.updated')}</TableCell>
                    <TableCell>
                        <Box component="span" sx={visuallyHidden}>
                            {translate('app.exports.list.actions')}
                        </Box>
                    </TableCell>
                </TableRow>
            </TableHead>
            <TableBody>
                {templates.map((template) => (
                    <TableRow key={template.id} hover onClick={() => onOpen(template.id)} sx={{ cursor: 'pointer' }}>
                        <TableCell className="pinned">
                            <Typography sx={{ fontWeight: 600, fontSize: 14, overflowWrap: 'anywhere' }}>{template.name}</Typography>
                            {template.description && (
                                <Typography variant="body2" color="text.secondary" noWrap title={template.description}>
                                    {template.description}
                                </Typography>
                            )}
                        </TableCell>
                        <TableCell>{levelOf(template)}</TableCell>
                        <TableCell>{columnCount(template)}</TableCell>
                        <TableCell>
                            <SharingChip shared={template.shared} />
                        </TableCell>
                        <TableCell sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{author(template.created_by) ?? <Faint />}</TableCell>
                        <TableCell>{timeAgo(template.updated_at, locale)}</TableCell>
                        <TableCell>
                            <Stack direction="row" alignItems="center" justifyContent="flex-end" gap={0.5}>
                                <ExportButton busy={busy === template.id} onClick={() => run(template)} />
                                <TemplateMenu template={template} onOpen={() => onOpen(template.id)} />
                            </Stack>
                        </TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </TableFrame>
    );
};

const visuallyHidden = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' } as const;

export const ExportsPage = () => {
    const translate = useTranslate();
    const [params, setParams] = useSearchParams();
    const edit = params.get('edit');
    const open = (id: string) => setParams({ edit: id });
    const backToList = () => setParams({});

    if (edit) {
        // Keyed by what is open, so going from one template to another starts afresh.
        return <ExportBuilder key={`${edit}:${params.get('project') ?? ''}`} templateId={edit === 'new' ? null : edit} projectId={params.get('project')} onBack={backToList} onSaved={open} />;
    }
    return (
        <Box sx={{ pt: 1 }}>
            <Title title="app.exports.title" />
            <Stack direction={{ xs: 'column', sm: 'row' }} gap={2} alignItems={{ sm: 'flex-end' }} sx={{ mb: 2 }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="h5" component="h1">
                        {translate('app.exports.title')}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                        {translate('app.exports.intro')}
                    </Typography>
                </Box>
                <Button variant="contained" startIcon={<AddRoundedIcon />} onClick={() => setParams({ edit: 'new' })} sx={{ alignSelf: { xs: 'flex-start', sm: 'auto' } }}>
                    {translate('app.exports.new')}
                </Button>
            </Stack>
            <TemplateList onOpen={open} onNew={() => setParams({ edit: 'new' })} />
            <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1.5 }}>
                {translate('app.exports.rights')}
            </Typography>
        </Box>
    );
};
