import { useEffect, useRef, useState, type MouseEvent } from 'react';
import {
    Box,
    Button,
    ButtonBase,
    Checkbox,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    InputBase,
    ListItemIcon,
    Menu,
    MenuItem,
    Stack,
    Tooltip,
    Typography,
} from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import ArrowDownwardRoundedIcon from '@mui/icons-material/ArrowDownwardRounded';
import ArrowDropDownRoundedIcon from '@mui/icons-material/ArrowDropDownRounded';
import ArrowUpwardRoundedIcon from '@mui/icons-material/ArrowUpwardRounded';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import RadioButtonUncheckedRoundedIcon from '@mui/icons-material/RadioButtonUncheckedRounded';
import { useFormState } from 'react-hook-form';
import { DateInput, NumberInput, SelectInput, TextInput, maxLength, maxValue, minValue, required, useLocaleState, useTranslate } from 'react-admin';
import { useConfirm } from '../common/confirm';
import { Form, FormErrorSummary } from '../common/Form';
import { FormGrid } from '../common/SectionCard';
import { formatCalendarDate, formatNumber } from '../lib/format';
import { useCompact } from '../compact/useCompact';
import { tint, tokens } from '../theme';
import { useDeliverableActions } from './data';
import { useTeamMembers } from './DeliverableForm';
import {
    LATE_COLOR,
    STATUS_COLORS,
    STEP_STATUSES,
    WEIGHT_CHOICES,
    daysLate,
    isLate,
    isWeighted,
    personName,
    shareOf,
    stepDated,
    todayIso,
    type DeliverableStep,
    type StepStatus,
} from './model';
import { StateLabel } from './parts';

// A livrable's checklist. Each step: a box to tick (Fait, or back to À faire),
// its name (a click renames it), its status (À faire, En cours, Bloqué, Fait),
// its weight and its share of the progress, its due date and responsible
// person when it has them, and a menu (change, move up or down, delete). A
// line at the end adds the next step: Entrée, and it is ready for another.

/** The four statuses in a menu, saved as soon as one is picked. */
const StatusMenu = ({ step, status, editable, onPick }: { step: DeliverableStep; status: StepStatus; editable: boolean; onPick: (status: StepStatus) => void }) => {
    const translate = useTranslate();
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    if (!editable) return <StateLabel state={status} step />;
    return (
        <>
            <ButtonBase
                onClick={(event: MouseEvent<HTMLElement>) => setAnchor(event.currentTarget)}
                aria-haspopup="menu"
                aria-label={translate('app.deliverables.change_step_status', { name: step.name })}
                sx={{
                    pl: 1,
                    pr: 0.25,
                    py: 0.25,
                    borderRadius: 99,
                    font: 'inherit',
                    border: `1px solid ${tokens.divider}`,
                    bgcolor: status === 'todo' ? 'transparent' : tint(STATUS_COLORS[status], 10, tokens.paper),
                    '&:hover, &.Mui-focusVisible': { bgcolor: tint(tokens.primary, 8, tokens.paper) },
                }}
            >
                <StateLabel state={status} step />
                <ArrowDropDownRoundedIcon fontSize="small" sx={{ color: 'text.secondary' }} />
            </ButtonBase>
            <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)}>
                {STEP_STATUSES.map((item) => (
                    <MenuItem
                        key={item}
                        selected={item === status}
                        onClick={() => {
                            setAnchor(null);
                            if (item !== status) onPick(item);
                        }}
                    >
                        <StateLabel state={item} step />
                    </MenuItem>
                ))}
            </Menu>
        </>
    );
};

/** "×2 · 25 %": a step's weight, and its share of the progress once the steps weigh differently. */
const WeightMenu = ({
    step,
    share,
    weighted,
    editable,
    onPick,
}: {
    step: DeliverableStep;
    share: number;
    weighted: boolean;
    editable: boolean;
    onPick: (weight: number) => void;
}) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const label = weighted ? `×${step.weight} · ${formatNumber(Math.round(share), locale)} %` : `×${step.weight}`;
    const text = (
        <Typography component="span" sx={{ fontSize: 12.5, fontWeight: 600, color: weighted ? 'text.primary' : 'text.disabled', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
            {label}
        </Typography>
    );
    if (!editable) return <Tooltip title={translate('app.deliverables.weight_hint')}>{text}</Tooltip>;
    return (
        <>
            <Tooltip title={translate('app.deliverables.weight_hint')}>
                <ButtonBase
                    onClick={(event: MouseEvent<HTMLElement>) => setAnchor(event.currentTarget)}
                    aria-haspopup="menu"
                    aria-label={translate('app.deliverables.change_weight', { name: step.name })}
                    sx={{ px: 0.75, py: 0.5, borderRadius: 1.5, '&:hover, &.Mui-focusVisible': { bgcolor: tint(tokens.primary, 8, tokens.paper) } }}
                >
                    {text}
                </ButtonBase>
            </Tooltip>
            <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)}>
                <Typography variant="caption" color="text.secondary" component="div" sx={{ px: 2, pt: 0.5, pb: 1, maxWidth: 240 }}>
                    {translate('app.deliverables.weight_hint')}
                </Typography>
                {WEIGHT_CHOICES.map((weight) => (
                    <MenuItem
                        key={weight}
                        selected={weight === step.weight}
                        onClick={() => {
                            setAnchor(null);
                            if (weight !== step.weight) onPick(weight);
                        }}
                    >
                        {translate('app.deliverables.weight_value', { weight })}
                    </MenuItem>
                ))}
            </Menu>
        </>
    );
};

/** The name, renamed in place: Entrée saves, Échap gives up. */
const StepName = ({ step, done, editable, onRename }: { step: DeliverableStep; done: boolean; editable: boolean; onRename: (name: string) => void }) => {
    const translate = useTranslate();
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState(step.name);
    const text = (
        <Typography
            component="span"
            sx={{
                fontSize: 14.5,
                fontWeight: 500,
                lineHeight: 1.4,
                wordBreak: 'break-word',
                ...(done ? { color: 'text.secondary', textDecoration: 'line-through', textDecorationColor: 'rgba(127,127,127,0.6)' } : {}),
            }}
        >
            {step.name}
        </Typography>
    );
    if (!editable) return text;
    if (!editing) {
        return (
            <ButtonBase
                onClick={() => {
                    setDraft(step.name);
                    setEditing(true);
                }}
                aria-label={translate('app.deliverables.rename_step', { name: step.name })}
                sx={{ textAlign: 'left', justifyContent: 'flex-start', borderRadius: 1, px: 0.5, mx: -0.5, '&:hover': { bgcolor: tint(tokens.primary, 6, tokens.paper) } }}
            >
                {text}
            </ButtonBase>
        );
    }
    const finish = (save: boolean) => {
        setEditing(false);
        const name = draft.trim();
        if (save && name && name !== step.name) onRename(name.slice(0, 200));
    };
    return (
        <InputBase
            autoFocus
            fullWidth
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => finish(true)}
            onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    finish(true);
                }
                if (event.key === 'Escape') {
                    event.stopPropagation();
                    finish(false);
                }
            }}
            inputProps={{ maxLength: 200, 'aria-label': translate('app.deliverables.step_name') }}
            sx={{ fontSize: 14.5, px: 0.5, mx: -0.5, borderRadius: 1, bgcolor: tint(tokens.primary, 6, tokens.paper) }}
        />
    );
};

const RowMenu = ({
    step,
    first,
    last,
    onEdit,
    onMove,
    onDelete,
}: {
    step: DeliverableStep;
    first: boolean;
    last: boolean;
    onEdit: () => void;
    onMove: (by: -1 | 1) => void;
    onDelete: () => void;
}) => {
    const translate = useTranslate();
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const pick = (action: () => void) => () => {
        setAnchor(null);
        action();
    };
    return (
        <>
            <IconButton size="small" onClick={(event) => setAnchor(event.currentTarget)} aria-label={translate('app.deliverables.step_actions', { name: step.name })}>
                <MoreVertIcon fontSize="small" />
            </IconButton>
            <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)}>
                <MenuItem onClick={pick(onEdit)}>
                    <ListItemIcon>
                        <EditOutlinedIcon fontSize="small" />
                    </ListItemIcon>
                    {translate('app.deliverables.edit_step')}
                </MenuItem>
                <MenuItem onClick={pick(() => onMove(-1))} disabled={first}>
                    <ListItemIcon>
                        <ArrowUpwardRoundedIcon fontSize="small" />
                    </ListItemIcon>
                    {translate('app.deliverables.move_up')}
                </MenuItem>
                <MenuItem onClick={pick(() => onMove(1))} disabled={last}>
                    <ListItemIcon>
                        <ArrowDownwardRoundedIcon fontSize="small" />
                    </ListItemIcon>
                    {translate('app.deliverables.move_down')}
                </MenuItem>
                <MenuItem onClick={pick(onDelete)} sx={{ color: 'error.main' }}>
                    <ListItemIcon sx={{ color: 'inherit' }}>
                        <DeleteOutlineIcon fontSize="small" />
                    </ListItemIcon>
                    {translate('app.deliverables.delete_step')}
                </MenuItem>
            </Menu>
        </>
    );
};

const SaveButton = () => {
    const translate = useTranslate();
    const { isSubmitting } = useFormState();
    return (
        <Button type="submit" variant="contained" disabled={isSubmitting}>
            {translate('ra.action.save')}
        </Button>
    );
};

/** Everything about one step: name, status, weight, due date, responsible person. */
const StepDialog = ({ step, onClose }: { step: DeliverableStep; onClose: () => void }) => {
    const translate = useTranslate();
    const { updateStep } = useDeliverableActions();
    const { members } = useTeamMembers();
    return (
        <Dialog
            open
            onClose={onClose}
            fullWidth
            maxWidth="sm"
            scroll="paper"
            aria-labelledby="step-form-title"
            slotProps={{ paper: { sx: { '& > form': { display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0 } } } }}
        >
            <Form
                record={step}
                resource="deliverable_steps"
                onSubmit={async (values: Record<string, unknown>) => {
                    await updateStep(step, {
                        name: String(values.name ?? '').trim(),
                        status: values.status as StepStatus,
                        weight: Number(values.weight ?? 1),
                        due_date: (values.due_date as string | null) || null,
                        responsible_id: (values.responsible_id as string | null) || null,
                    });
                    onClose();
                }}
            >
                <DialogTitle id="step-form-title">{translate('app.deliverables.edit_step')}</DialogTitle>
                <DialogContent>
                    <TextInput source="name" validate={[required(), maxLength(200)]} autoFocus />
                    <FormGrid>
                        <SelectInput
                            source="status"
                            choices={STEP_STATUSES.map((status) => ({ id: status, name: translate(`app.deliverables.step_status.${status}`) }))}
                            translateChoice={false}
                            validate={required()}
                        />
                        <NumberInput source="weight" min={1} max={100} step={1} validate={[required(), minValue(1), maxValue(100)]} helperText="app.deliverables.weight_hint" />
                    </FormGrid>
                    <FormGrid>
                        <DateInput source="due_date" />
                        <SelectInput source="responsible_id" choices={members} optionText="name" translateChoice={false} emptyText="app.deliverables.no_responsible" />
                    </FormGrid>
                </DialogContent>
                <DialogActions sx={{ px: 3, pb: 2 }}>
                    <FormErrorSummary />
                    <Button onClick={onClose} color="inherit">
                        {translate('ra.action.cancel')}
                    </Button>
                    <SaveButton />
                </DialogActions>
            </Form>
        </Dialog>
    );
};

/** The line that adds the next step. */
const AddStepLine = ({ deliverableId, autoFocus }: { deliverableId: string; autoFocus?: boolean }) => {
    const translate = useTranslate();
    const phone = useCompact();
    const { addStep } = useDeliverableActions();
    const [name, setName] = useState('');
    const [saving, setSaving] = useState(false);
    const input = useRef<HTMLInputElement>(null);
    const add = async () => {
        const typed = name.trim();
        if (!typed || saving) return;
        setSaving(true);
        const created = await addStep(deliverableId, { name: typed.slice(0, 200) });
        setSaving(false);
        if (created) setName('');
        input.current?.focus();
    };
    return (
        <Stack
            direction="row"
            alignItems="center"
            gap={1.25}
            sx={{
                px: 1.25,
                minHeight: 46,
                borderRadius: 2,
                border: `1px dashed ${tokens.divider}`,
                '&:focus-within': { borderStyle: 'solid', borderColor: tokens.primary },
            }}
        >
            <Box sx={{ width: 24, display: 'grid', placeItems: 'center', color: 'text.secondary' }}>{saving ? <CircularProgress size={16} /> : <AddRoundedIcon fontSize="small" />}</Box>
            <InputBase
                inputRef={input}
                autoFocus={autoFocus}
                value={name}
                onChange={(event) => setName(event.target.value)}
                onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                        event.preventDefault();
                        void add();
                    }
                }}
                placeholder={translate(phone ? 'app.deliverables.add_step_short' : 'app.deliverables.add_step')}
                inputProps={{ maxLength: 200, 'aria-label': translate('app.deliverables.add_step') }}
                sx={{ flex: 1, fontSize: 14.5 }}
            />
            {name.trim() && (
                <Button size="small" onClick={() => void add()} disabled={saving}>
                    {translate('app.deliverables.quick_add_button')}
                </Button>
            )}
        </Stack>
    );
};

export const StepList = ({ deliverableId, steps, editable, focusAdd }: { deliverableId: string; steps: DeliverableStep[]; editable: boolean; focusAdd?: boolean }) => {
    const translate = useTranslate();
    const phone = useCompact();
    const [locale] = useLocaleState();
    const confirm = useConfirm();
    const { setStepStatus, updateStep, removeStep, moveStep } = useDeliverableActions();
    const [editing, setEditing] = useState<DeliverableStep | null>(null);
    // A status picked shows at once; the saved one replaces it when the list is read again.
    const [pending, setPending] = useState<Record<string, StepStatus>>({});
    useEffect(() => {
        setPending((current) => {
            const left = Object.fromEntries(Object.entries(current).filter(([id, status]) => steps.find((step) => step.id === id)?.status !== status));
            return Object.keys(left).length === Object.keys(current).length ? current : left;
        });
    }, [steps]);
    const today = todayIso();
    const weighted = isWeighted(steps);
    const statusOf = (step: DeliverableStep) => pending[step.id] ?? step.status;
    const pick = (step: DeliverableStep, status: StepStatus) => {
        setPending((current) => ({ ...current, [step.id]: status }));
        void setStepStatus(step, status);
    };

    return (
        <Box>
            <Stack component="ol" gap={0.75} sx={{ listStyle: 'none', p: 0, m: 0 }}>
                {steps.map((step, index) => {
                    const status = statusOf(step);
                    const done = status === 'done';
                    const late = isLate(stepDated({ ...step, status }), today);
                    const meta = [
                        step.due_date
                            ? late
                                ? translate('app.deliverables.step_late', { date: formatCalendarDate(step.due_date, locale), smart_count: daysLate(stepDated(step), today) })
                                : translate('app.deliverables.step_due', { date: formatCalendarDate(step.due_date, locale) })
                            : null,
                        personName(step.responsible),
                        done && step.done_at ? translate('app.deliverables.done_on', { date: formatCalendarDate(step.done_at.slice(0, 10), locale) }) : null,
                    ].filter(Boolean);
                    const statusAndWeight = (
                        <>
                            <StatusMenu step={step} status={status} editable={editable} onPick={(next) => pick(step, next)} />
                            <WeightMenu
                                step={step}
                                share={shareOf(step, steps)}
                                weighted={weighted}
                                editable={editable}
                                onPick={(weight) => void updateStep(step, { weight })}
                            />
                        </>
                    );
                    return (
                        <Box
                            component="li"
                            key={step.id}
                            sx={{
                                display: 'flex',
                                alignItems: 'flex-start',
                                gap: 1,
                                pl: 0.5,
                                pr: 0.5,
                                py: 0.75,
                                borderRadius: 2,
                                border: `1px solid ${late ? tint(LATE_COLOR, 40, tokens.paper) : tokens.divider}`,
                                bgcolor: late ? tint(LATE_COLOR, 5, tokens.paper) : done ? tokens.surface : tokens.paper,
                                transition: 'background-color 0.2s',
                            }}
                        >
                            <Checkbox
                                checked={done}
                                disabled={!editable}
                                onChange={(event) => pick(step, event.target.checked ? 'done' : 'todo')}
                                icon={<RadioButtonUncheckedRoundedIcon />}
                                checkedIcon={<CheckCircleRoundedIcon sx={{ color: STATUS_COLORS.done }} />}
                                inputProps={{ 'aria-label': translate(done ? 'app.deliverables.untick' : 'app.deliverables.tick', { name: step.name }) }}
                                sx={{ p: 0.75, mt: -0.25 }}
                            />
                            <Box sx={{ flex: 1, minWidth: 0, pt: 0.5 }}>
                                <StepName step={step} done={done} editable={editable} onRename={(name) => void updateStep(step, { name })} />
                                {/* On a phone the name keeps the whole line: the status and the weight go under it. */}
                                {phone && (
                                    <Stack direction="row" alignItems="center" gap={0.75} sx={{ mt: 0.5, ml: -0.25 }}>
                                        {statusAndWeight}
                                    </Stack>
                                )}
                                {meta.length > 0 && (
                                    <Typography component="div" sx={{ fontSize: 12.5, mt: 0.25, color: late ? LATE_COLOR : 'text.secondary', fontWeight: late ? 700 : 400 }}>
                                        {meta.join(' · ')}
                                    </Typography>
                                )}
                            </Box>
                            <Stack direction="row" alignItems="center" gap={0.5} sx={{ flexShrink: 0, pt: 0.25, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                                {!phone && statusAndWeight}
                                {editable && (
                                    <RowMenu
                                        step={step}
                                        first={index === 0}
                                        last={index === steps.length - 1}
                                        onEdit={() => setEditing(step)}
                                        onMove={(by) => void moveStep(steps, step, by)}
                                        onDelete={async () => {
                                            if (await confirm(translate('app.deliverables.delete_step_confirm', { name: step.name }), { confirm: 'ra.action.delete', danger: true })) {
                                                void removeStep(step);
                                            }
                                        }}
                                    />
                                )}
                            </Stack>
                        </Box>
                    );
                })}
            </Stack>
            {editable && (
                <Box sx={{ mt: steps.length > 0 ? 1 : 0 }}>
                    <AddStepLine deliverableId={deliverableId} autoFocus={focusAdd} />
                </Box>
            )}
            {editing && <StepDialog step={editing} onClose={() => setEditing(null)} />}
        </Box>
    );
};
