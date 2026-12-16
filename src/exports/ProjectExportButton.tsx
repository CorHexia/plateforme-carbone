// "Exporter" on a project's page: any template the person may use, for this
// project only, or a new export that starts filtered on it. The code that
// reads the data and writes the file is fetched on the first export.
import { useState } from 'react';
import { Button, CircularProgress, Divider, ListItemIcon, ListItemText, ListSubheader, Menu, MenuItem } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import FileDownloadRoundedIcon from '@mui/icons-material/FileDownloadRounded';
import { useGetList, useTranslate } from 'react-admin';
import { useNavigate } from 'react-router-dom';
import type { ExportTemplate } from './definition';
import { ExportsIcon } from './ExportsIcon';
import { TEMPLATE_LIST, useExportTemplate } from './hooks';

export const ProjectExportButton = ({ projectId }: { projectId: string }) => {
    const translate = useTranslate();
    const navigate = useNavigate();
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const { data, isPending } = useGetList<ExportTemplate>('export_templates', TEMPLATE_LIST, { enabled: Boolean(anchor) });
    const { run, busy } = useExportTemplate();
    const close = () => setAnchor(null);
    return (
        <>
            <Button
                variant="outlined"
                startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <FileDownloadRoundedIcon />}
                disabled={Boolean(busy)}
                onClick={(event) => setAnchor(event.currentTarget)}
                aria-haspopup="menu"
                sx={{ alignSelf: 'flex-start' }}
            >
                {translate('app.exports.project_button')}
            </Button>
            <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={close} slotProps={{ paper: { sx: { maxWidth: 360 } } }}>
                <ListSubheader sx={{ lineHeight: '36px' }}>{translate('app.exports.project_menu')}</ListSubheader>
                {isPending && (
                    <MenuItem disabled>
                        <CircularProgress size={16} />
                    </MenuItem>
                )}
                {!isPending && (data ?? []).length === 0 && <MenuItem disabled>{translate('app.exports.project_no_template')}</MenuItem>}
                {(data ?? []).map((template) => (
                    <MenuItem
                        key={template.id}
                        onClick={() => {
                            close();
                            void run(template, projectId);
                        }}
                    >
                        <ListItemIcon>
                            <ExportsIcon size={20} />
                        </ListItemIcon>
                        <ListItemText primary={template.name} primaryTypographyProps={{ noWrap: true }} />
                    </MenuItem>
                ))}
                <Divider />
                <MenuItem
                    onClick={() => {
                        close();
                        navigate(`/exports?edit=new&project=${encodeURIComponent(projectId)}`);
                    }}
                >
                    <ListItemIcon>
                        <AddRoundedIcon fontSize="small" />
                    </ListItemIcon>
                    <ListItemText>{translate('app.exports.project_new')}</ListItemText>
                </MenuItem>
            </Menu>
        </>
    );
};
