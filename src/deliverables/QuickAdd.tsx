import { useRef, useState } from 'react';
import { Box, Button, CircularProgress, InputBase, Stack } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import { useTranslate } from 'react-admin';
import { useCompact } from '../compact/useCompact';
import { tint, tokens } from '../theme';
import { useDeliverableActions } from './data';
import type { LinkValue } from './model';

/**
 * The line at the top of a list: type a livrable's name, press Entrée, it is
 * added (linked to the page's record, if any) and the line is ready for the
 * next. "Plus de détails" opens the whole form with what was typed.
 */
export const QuickAdd = ({
    links = [],
    placeholder = 'app.deliverables.quick_add',
    onAdded,
    onMore,
}: {
    links?: LinkValue[];
    placeholder?: string;
    onAdded?: (id: string) => void;
    onMore: (name: string) => void;
}) => {
    const translate = useTranslate();
    const phone = useCompact();
    const { create } = useDeliverableActions();
    const [name, setName] = useState('');
    const [saving, setSaving] = useState(false);
    const input = useRef<HTMLInputElement>(null);

    const add = async () => {
        const typed = name.trim();
        if (!typed || saving) return;
        setSaving(true);
        const id = await create({ name: typed.slice(0, 200) }, links);
        setSaving(false);
        if (id) {
            setName('');
            onAdded?.(id);
        }
        input.current?.focus();
    };

    return (
        <Stack
            direction="row"
            alignItems="center"
            gap={1}
            sx={{
                mb: 1.5,
                pl: 1.5,
                pr: 0.75,
                minHeight: 48,
                borderRadius: 2.5,
                bgcolor: tokens.paper,
                border: `1px dashed ${tokens.divider}`,
                transition: 'border-color 0.15s, box-shadow 0.15s',
                '&:focus-within': { borderStyle: 'solid', borderColor: tokens.primary, boxShadow: `0 0 0 3px ${tint(tokens.primary, 14, tokens.paper)}` },
            }}
        >
            <Box sx={{ display: 'grid', placeItems: 'center', width: 26, color: 'text.secondary' }}>
                {saving ? <CircularProgress size={18} /> : <AddRoundedIcon />}
            </Box>
            <InputBase
                inputRef={input}
                value={name}
                onChange={(event) => setName(event.target.value)}
                onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                        event.preventDefault();
                        void add();
                    }
                    if (event.key === 'Escape') setName('');
                }}
                placeholder={translate(phone && placeholder === 'app.deliverables.quick_add' ? 'app.deliverables.quick_add_short' : placeholder)}
                inputProps={{ 'aria-label': translate(placeholder), maxLength: 200 }}
                sx={{ flex: 1, fontSize: 15, py: 0.75 }}
            />
            {name.trim() && (
                <Button size="small" variant="contained" onClick={() => void add()} disabled={saving} sx={{ boxShadow: 'none', flexShrink: 0 }}>
                    {translate('app.deliverables.quick_add_button')}
                </Button>
            )}
            <Button size="small" onClick={() => onMore(name.trim())} sx={{ flexShrink: 0, display: { xs: name.trim() ? 'none' : 'inline-flex', sm: 'inline-flex' } }}>
                {translate('app.deliverables.more_details')}
            </Button>
        </Stack>
    );
};
