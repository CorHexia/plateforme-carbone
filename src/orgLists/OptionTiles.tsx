import { Box, ButtonBase, Link, Stack, Typography } from '@mui/material';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import TuneRoundedIcon from '@mui/icons-material/TuneRounded';
import { InputHelperText, useCanAccess, useInput, useTranslate, type Validator } from 'react-admin';
import { useCompact } from '../compact/useCompact';
import { textOn } from '../lib/color';
import { tint, tokens } from '../theme';
import { OptionBadge, useOrgList, type OrgListKey, type OrgOptionView } from './orgLists';

// Picking values of one of the organization's lists: each value as a tile
// (emoji, name, what it means) that lights up in its colour when picked. One
// or several at once. Archived values are not offered, unless already picked.
// On a phone the tiles are smaller, two per row, without the text.

export const OptionTile = ({
    type,
    on,
    compact,
    onToggle,
    single = false,
}: {
    type: OrgOptionView;
    on: boolean;
    compact: boolean;
    onToggle: () => void;
    /** One value only: a radio, not a checkbox. */
    single?: boolean;
}) => {
    const translate = useTranslate();
    return (
        <ButtonBase
            role={single ? 'radio' : 'checkbox'}
            aria-checked={on}
            aria-label={type.name}
            onClick={onToggle}
            focusRipple
            sx={{
                position: 'relative',
                display: 'flex',
                flexDirection: compact ? 'column' : 'row',
                alignItems: compact ? 'flex-start' : 'center',
                justifyContent: 'flex-start',
                gap: compact ? 0.75 : 1.25,
                p: 1.25,
                pr: compact ? 1.25 : 1.5,
                minHeight: compact ? 84 : 64,
                textAlign: 'left',
                borderRadius: '14px',
                border: `1.5px solid ${on ? type.color : tokens.border}`,
                bgcolor: on ? tint(type.color, 9, tokens.paper) : tokens.paper,
                transition: 'border-color 140ms ease, background-color 140ms ease, box-shadow 140ms ease, transform 140ms ease',
                '&:hover': {
                    borderColor: on ? type.color : tint(type.color, 55, tokens.paper),
                    bgcolor: tint(type.color, on ? 12 : 4, tokens.paper),
                },
                '&.Mui-focusVisible': { boxShadow: `0 0 0 3px ${tint(type.color, 35, 'transparent')}` },
                '&:active': { transform: 'scale(0.985)' },
                '@media (prefers-reduced-motion: reduce)': { transition: 'none', '&:active': { transform: 'none' } },
            }}
        >
            <OptionBadge type={type} size={compact ? 32 : 40} />
            <Box sx={{ flex: 1, minWidth: 0, pr: compact ? 2.5 : 0, alignSelf: compact ? 'stretch' : 'center' }}>
                <Typography
                    variant="body2"
                    sx={{
                        fontWeight: 700,
                        lineHeight: 1.3,
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                        fontSize: compact ? 13 : undefined,
                    }}
                >
                    {type.name}
                </Typography>
                {!type.active && (
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                        {translate('app.org_lists.archived')}
                    </Typography>
                )}
                {!compact && type.description && (
                    <Typography
                        variant="caption"
                        color="text.secondary"
                        sx={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', lineHeight: 1.35, mt: 0.25 }}
                    >
                        {type.description}
                    </Typography>
                )}
            </Box>
            <Box
                aria-hidden
                sx={{
                    flexShrink: 0,
                    width: 22,
                    height: 22,
                    borderRadius: '50%',
                    display: 'grid',
                    placeItems: 'center',
                    bgcolor: on ? type.color : 'transparent',
                    border: on ? 'none' : `2px solid ${tokens.borderStrong}`,
                    color: textOn(type.color),
                    transition: 'background-color 140ms ease',
                    ...(compact ? { position: 'absolute', top: 8, right: 8 } : {}),
                }}
            >
                {on && <CheckRoundedIcon sx={{ fontSize: 16 }} />}
            </Box>
        </ButtonBase>
    );
};

type TilesProps = {
    list: OrgListKey;
    value: readonly string[];
    onChange: (codes: string[]) => void;
    label: string;
    /** One value at most (clicking the picked one again clears it). */
    single?: boolean;
    helper?: string;
    /** What is wrong with the pick (a refused save): shown in red in place of the helper. */
    error?: string;
};

/** The tiles, controlled. */
export const OptionTiles = ({ list, value, onChange, label, single = false, helper, error }: TilesProps) => {
    const translate = useTranslate();
    const compact = useCompact();
    const { isPending, order, view, pickable } = useOrgList(list);
    const { canAccess: canManage } = useCanAccess({ resource: list, action: 'edit' });
    const picked = new Set(value);
    const shown = pickable(value);
    const toggle = (code: string) => {
        if (single) onChange(picked.has(code) ? [] : [code]);
        else onChange(order(picked.has(code) ? value.filter((item) => item !== code) : [...value, code]));
    };

    return (
        <Box role={single ? 'radiogroup' : 'group'} aria-label={label} sx={{ mb: 2 }}>
            <Stack direction="row" alignItems="baseline" gap={1} sx={{ mb: 1 }}>
                <Typography variant="body2" sx={{ fontWeight: 600, color: error ? 'error.main' : 'text.secondary' }}>
                    {label}
                </Typography>
                {!single && value.length > 0 && (
                    <Typography variant="caption" sx={{ fontWeight: 700, color: 'primary.main' }} aria-live="polite">
                        {translate('app.org_lists.picked', { smart_count: value.length })}
                    </Typography>
                )}
                <Box sx={{ flex: 1 }} />
                {canManage && (
                    <Link
                        href={`#/settings?tab=lists&list=${list}`}
                        target="_blank"
                        rel="noopener"
                        variant="caption"
                        underline="hover"
                        sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, fontWeight: 600 }}
                    >
                        <TuneRoundedIcon sx={{ fontSize: 15 }} />
                        {translate('app.org_lists.manage')}
                    </Link>
                )}
            </Stack>
            {!isPending && shown.length === 0 ? (
                <Typography variant="body2" color="text.secondary" sx={{ py: 1.5 }}>
                    {translate('app.org_lists.none_offered')}
                </Typography>
            ) : (
                <Box
                    sx={{
                        display: 'grid',
                        gap: 1,
                        gridTemplateColumns: compact ? 'repeat(2, minmax(0, 1fr))' : 'repeat(auto-fill, minmax(min(240px, 100%), 1fr))',
                    }}
                >
                    {shown.map((code) => (
                        <OptionTile key={code} type={view(code)} on={picked.has(code)} compact={compact} single={single} onToggle={() => toggle(code)} />
                    ))}
                </Box>
            )}
            {(error || helper) && (
                <Typography variant="caption" color={error ? 'error' : 'text.secondary'} role={error ? 'alert' : undefined} sx={{ display: 'block', mt: 0.75 }}>
                    {error ? <InputHelperText error={error} /> : helper}
                </Typography>
            )}
        </Box>
    );
};

/**
 * A list column in a react-admin form: a list of codes, or one code (single)
 * that may be empty. With `validate`, a refused save points at the tiles: the
 * root carries `ra-input-<source>` and its label (see common/Form).
 */
export const OptionTilesInput = ({
    list,
    source,
    label,
    single = false,
    helper,
    validate,
}: {
    list: OrgListKey;
    source: string;
    label: string;
    single?: boolean;
    helper?: string;
    validate?: Validator | Validator[];
}) => {
    const { field, fieldState } = useInput({ source, defaultValue: single ? null : [], validate });
    const value: string[] = single ? (field.value ? [String(field.value)] : []) : Array.isArray(field.value) ? field.value : [];
    return (
        <Box className={`ra-input-${source}`} data-label={label}>
            <OptionTiles
                list={list}
                value={value}
                single={single}
                onChange={(codes) => {
                    field.onChange(single ? (codes[0] ?? null) : codes);
                    field.onBlur();
                }}
                label={label}
                helper={helper}
                error={fieldState.invalid ? (fieldState.error?.message ?? 'ra.validation.required') : undefined}
            />
        </Box>
    );
};
