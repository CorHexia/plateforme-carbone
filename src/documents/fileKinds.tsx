import DescriptionIcon from '@mui/icons-material/Description';
import ImageIcon from '@mui/icons-material/Image';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import TableChartIcon from '@mui/icons-material/TableChart';
import type { FileKind } from '../domain';

const KIND_ICONS = {
    image: ImageIcon,
    pdf: PictureAsPdfIcon,
    spreadsheet: TableChartIcon,
    other: DescriptionIcon,
};

/** One colour per kind of file, the same everywhere. */
export const FILE_KIND_COLORS: Record<FileKind, string> = {
    image: '#c77a12',
    pdf: '#c2413b',
    spreadsheet: '#2f8f4e',
    other: '#6a55c8',
};

export const FileKindIcon = ({ kind, size = 24 }: { kind: FileKind; size?: number }) => {
    const Icon = KIND_ICONS[kind] ?? DescriptionIcon;
    return <Icon sx={{ color: FILE_KIND_COLORS[kind] ?? FILE_KIND_COLORS.other, fontSize: size }} />;
};
