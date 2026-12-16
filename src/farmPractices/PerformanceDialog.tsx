import { Fragment, useState, type ReactNode } from 'react';
import { Alert, Box, Button, ButtonBase, Dialog, DialogActions, DialogContent, IconButton, Stack, Tooltip, Typography, type SxProps, type Theme } from '@mui/material';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import CloseIcon from '@mui/icons-material/Close';
import HourglassEmptyRoundedIcon from '@mui/icons-material/HourglassEmptyRounded';
import { useQueryClient } from '@tanstack/react-query';
import { useFormContext, useFormState, useWatch } from 'react-hook-form';
import { TextInput, maxLength, required, useCanAccess, useGetOne, useLocaleState, useNotify, useTranslate, useUpdate, type RaRecord } from 'react-admin';
import { useConfirm } from '../common/confirm';
import { CodeBadge, TooltipLines } from '../common/DataTable';
import { DecimalInput } from '../common/DecimalInput';
import { Form, FormErrorSummary } from '../common/Form';
import { useCompact } from '../compact/useCompact';
import { TRI_STATE_COLORS } from '../domain';
import { formatCalendarDate, formatDate, formatMoney, formatNumber, formatPercent } from '../lib/format';
import { countedYears } from '../projects/period';
import { tint, tokens } from '../theme';
import { estimatedTotal, farmIncentives, observedTotal, type FarmIncentives, type FarmPractice, type ProjectIncentives } from './incentives';

// A farm's performance incentive in a project. Its amount is calculated from
// the follow-up (the project's incentive × observed ÷ estimated reduction of
// the farm's practices, at most the whole incentive) and counts only once a
// person confirmed it, at the end of the project: this dialog shows the
// calculation, and lets those who manage projects confirm the amount as it
// is or changed, change it later, or withdraw the confirmation. The
// confirmation is kept on the farm's enrollment (public.project_farms,
// 20261130120000), where the database records who, when and the calculation
// of that moment.

type Props = {
    /** One farm's practices in one project, each with its project, its farm and the farm's enrollment. */
    practices: FarmPractice[];
    project: ProjectIncentives | null;
};

/** Amounts in whole dollars, as the workbook shows them; the cents only when someone typed some. */
const useMoney = () => {
    const [locale] = useLocaleState();
    return (value: number) => formatMoney(value, locale, Number.isInteger(value) ? 0 : 2);
};

const localDay = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

const projectOf = (practices: FarmPractice[]) => practices.find((practice) => practice.project)?.project ?? null;

/** Whether the practices' project is over: marked as completed, or past its end date. */
const projectOver = (practices: FarmPractice[]) => {
    const project = projectOf(practices) as { status?: string; end_date?: string | null } | null;
    return project?.status === 'completed' || Boolean(project?.end_date && project.end_date.slice(0, 10) < localDay());
};

/** Where the incentive stands, in words: "9 286 $ à confirmer", "9 286 $ confirmé". */
export const usePerformanceText = () => {
    const translate = useTranslate();
    const money = useMoney();
    return (incentives: FarmIncentives) =>
        incentives.confirmation
            ? translate('app.performance.confirmed_amount', { amount: money(incentives.confirmation.amount) })
            : translate('app.performance.to_confirm', { amount: money(incentives.proposed) });
};

const SectionLabel = ({ children }: { children: ReactNode }) => (
    <Typography variant="overline" color="text.secondary" component="h3" sx={{ display: 'block', lineHeight: 1.6, mb: 0.75 }}>
        {children}
    </Typography>
);

const HeadCell = ({ children, right }: { children: ReactNode; right?: boolean }) => (
    <Box sx={{ fontSize: 12.5, fontWeight: 600, color: 'text.secondary', textAlign: right ? 'right' : 'left', whiteSpace: 'nowrap' }}>{children}</Box>
);

const NumberCell = ({ children, strong }: { children: ReactNode; strong?: boolean }) => (
    <Box sx={{ textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', fontWeight: strong ? 700 : 400 }}>{children}</Box>
);

/** How the amount is calculated: each practice's estimated and observed reduction, their totals, and the formula with its result. */
const Calculation = ({ practices, incentives }: { practices: FarmPractice[]; incentives: FarmIncentives }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const money = useMoney();
    const t = (key: string, options?: object) => translate(`app.performance.${key}`, options);
    const tonnes = (value: number) => `${formatNumber(value, locale, 1)} t`;
    const years = countedYears(projectOf(practices));
    const share = incentives.estimated > 0 ? incentives.observed / incentives.estimated : null;
    const raw = share === null ? 0 : incentives.performanceAmount * share;
    return (
        <Box>
            <SectionLabel>{t('how')}</SectionLabel>
            <Box
                sx={{
                    display: 'grid',
                    gridTemplateColumns: 'minmax(0, 1fr) auto auto',
                    columnGap: { xs: 1.5, sm: 3 },
                    rowGap: 1,
                    alignItems: 'center',
                    fontSize: 14,
                }}
            >
                <HeadCell>{t('practice')}</HeadCell>
                <HeadCell right>{t('estimated')}</HeadCell>
                <HeadCell right>{t('observed')}</HeadCell>
                {practices.map((practice) => (
                    <Fragment key={practice.id}>
                        <Stack direction="row" gap={1} alignItems="center" sx={{ minWidth: 0 }}>
                            <CodeBadge code={practice.practice?.code ?? '?'} color={practice.practice?.color ?? tokens.textSecondary} />
                            {/* A long name goes on two lines (a phone) rather than being cut. */}
                            <Box sx={{ minWidth: 0, lineHeight: 1.35, overflowWrap: 'anywhere' }}>{practice.practice?.name}</Box>
                        </Stack>
                        <NumberCell>{tonnes(estimatedTotal(practice))}</NumberCell>
                        <NumberCell>{tonnes(observedTotal(practice))}</NumberCell>
                    </Fragment>
                ))}
                <Box sx={{ gridColumn: '1 / -1', borderTop: `1px solid ${tokens.divider}` }} />
                <Box sx={{ fontWeight: 700 }}>{translate('app.farm_practices.totals')}</Box>
                <NumberCell strong>{tonnes(incentives.estimated)}</NumberCell>
                <NumberCell strong>{tonnes(incentives.observed)}</NumberCell>
            </Box>
            <Box sx={{ mt: 1.75, p: 1.75, borderRadius: 2.5, bgcolor: tokens.surface, border: `1px solid ${tokens.divider}` }}>
                {share === null ? (
                    <Typography variant="body2">{t('no_objective')}</Typography>
                ) : (
                    <Stack direction="row" gap={2} alignItems="center" justifyContent="space-between">
                        <Box sx={{ minWidth: 0 }}>
                            <Typography sx={{ fontSize: 14.5, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                                {t('formula', { full: money(incentives.performanceAmount), observed: tonnes(incentives.observed), estimated: tonnes(incentives.estimated) })}
                                {(share > 1 || share < 0) && ` = ${money(Math.round(raw))}`}
                            </Typography>
                            <Typography variant="caption" color="text.secondary" component="p">
                                {t('share', { share: formatPercent(share, locale) })}
                                {share > 1 && ` · ${t('capped', { full: money(incentives.performanceAmount) })}`}
                                {share < 0 && ` · ${t('floored')}`}
                            </Typography>
                        </Box>
                        <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                            <Typography variant="caption" color="text.secondary" component="div">
                                {t('calculated')}
                            </Typography>
                            <Typography data-testid="performance-calculated" sx={{ fontSize: 22, fontWeight: 800, lineHeight: 1.25, whiteSpace: 'nowrap' }}>
                                {money(incentives.proposed)}
                            </Typography>
                        </Box>
                    </Stack>
                )}
            </Box>
            <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1 }}>
                {years.length > 0 ? t('basis_years', { first: years[0], last: years[years.length - 1] }) : t('basis')}
                {incentives.refused > 0 && ` ${translate('app.tracking.organized.performance_refused', { smart_count: incentives.refused })}`}
            </Typography>
        </Box>
    );
};

/** "Confirmer 9 286 $": the button says the amount it will record. */
const ConfirmButton = () => {
    const translate = useTranslate();
    const money = useMoney();
    const { isSubmitting } = useFormState();
    const amount = useWatch({ name: 'performance_amount' }) as number | null | undefined;
    return (
        <Button type="submit" variant="contained" disabled={isSubmitting}>
            {typeof amount === 'number' ? translate('app.performance.confirm', { amount: money(amount) }) : translate('app.performance.confirm_empty')}
        </Button>
    );
};

/** Puts the calculated amount back in the field, once another one was typed. */
const UseCalculated = ({ calculated }: { calculated: number }) => {
    const translate = useTranslate();
    const money = useMoney();
    const { setValue } = useFormContext();
    const amount = useWatch({ name: 'performance_amount' }) as number | null | undefined;
    if (amount === calculated) return null;
    return (
        <Button
            size="small"
            onClick={() => setValue('performance_amount', calculated, { shouldDirty: true, shouldValidate: true })}
            sx={{ alignSelf: 'flex-start', mt: -0.5 }}
        >
            {translate('app.performance.use_calculated', { amount: money(calculated) })}
        </Button>
    );
};

const PerformanceContent = ({ practices, project, onClose }: Props & { onClose: () => void }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const money = useMoney();
    const notify = useNotify();
    const confirm = useConfirm();
    const queryClient = useQueryClient();
    const [update, { isPending }] = useUpdate();
    const { canAccess: canConfirm = false } = useCanAccess({ resource: 'project_farms', action: 'edit' });
    const incentives = farmIncentives(practices, project);
    const { confirmation } = incentives;
    const [editing, setEditing] = useState(false);
    // Taken once, when the dialog opens: a list refreshed behind it must not reset what is being typed.
    const [initial] = useState(() => ({
        performance_amount: confirmation?.amount ?? incentives.proposed,
        performance_note: confirmation?.note ?? '',
    }));
    const { data: author } = useGetOne<RaRecord & { full_name: string | null; email: string }>(
        'profiles',
        { id: confirmation?.by ?? '' },
        { enabled: Boolean(confirmation?.by) },
    );
    const t = (key: string, options?: object) => translate(`app.performance.${key}`, options);
    const tonnes = (value: number) => `${formatNumber(value, locale, 1)} t`;

    const enrollment = practices.find((practice) => practice.enrollment)?.enrollment ?? null;
    const projectRow = projectOf(practices);
    const farmName = practices.find((practice) => practice.farm)?.farm?.name ?? '';
    const projectName = projectRow ? (projectRow.code ? `${projectRow.code} · ${projectRow.name}` : projectRow.name) : '';
    const calculated = incentives.proposed;
    const full = incentives.performanceAmount;
    const over = projectOver(practices);
    const endDate = projectRow?.end_date ? formatCalendarDate(projectRow.end_date.slice(0, 10), locale) : null;
    const showForm = canConfirm && Boolean(enrollment) && (!confirmation || editing);

    const save = (data: { performance_amount: number | null; performance_note: string | null }, done: () => void, settled?: () => void) => {
        if (!enrollment) return;
        update(
            'project_farms',
            { id: enrollment.id, data, previousData: enrollment },
            {
                mutationMode: 'pessimistic',
                onSuccess: () => {
                    // Each practice carries its farm's enrollment: every list of practices, and the projects, read the new amount.
                    for (const resource of ['farm_practices', 'project_farms', 'projects']) void queryClient.invalidateQueries({ queryKey: [resource] });
                    done();
                    settled?.();
                    onClose();
                },
                onError: (error) => {
                    notify(error instanceof Error ? error.message : 'ra.notification.http_error', { type: 'error' });
                    settled?.();
                },
            },
        );
    };

    const handleSubmit = (values: Record<string, unknown>) =>
        new Promise<void>((resolve) => {
            const amount = Number(values.performance_amount);
            const note = typeof values.performance_note === 'string' && values.performance_note.trim() ? values.performance_note.trim() : null;
            save(
                { performance_amount: amount, performance_note: note },
                () => notify('app.performance.confirmed_toast', { type: 'success', messageArgs: { amount: money(amount), farm: farmName } }),
                resolve,
            );
        });

    const withdraw = async () => {
        if (!confirmation) return;
        const sure = await confirm(t('withdraw_question', { amount: money(confirmation.amount), farm: farmName }), {
            confirm: 'app.performance.withdraw',
            cancel: 'app.performance.keep',
            danger: true,
        });
        if (!sure) return;
        save({ performance_amount: null, performance_note: null }, () => notify('app.performance.withdrawn_toast', { type: 'success' }));
    };

    const withinIncentive = (value: unknown) =>
        typeof value === 'number' && value > full ? { message: 'app.performance.above_maximum_field', args: { full: money(full) } } : undefined;

    const header = (
        <Stack direction="row" alignItems="flex-start" gap={1} sx={{ px: { xs: 2, sm: 3 }, pt: 2.25, pb: 1.5, borderBottom: `1px solid ${tokens.divider}` }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography id="performance-dialog-title" variant="h6" component="h2" sx={{ fontWeight: 800, lineHeight: 1.3 }}>
                    {t('title')}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                    {[farmName, projectName].filter(Boolean).join(' · ')}
                </Typography>
            </Box>
            <IconButton onClick={onClose} aria-label={translate('ra.action.close')} sx={{ mt: -0.5, mr: -1 }}>
                <CloseIcon />
            </IconButton>
        </Stack>
    );

    // What was confirmed, by whom, and the calculation kept with it.
    const confirmedBox = confirmation && (
        <Box
            data-testid="performance-confirmed"
            sx={{
                p: 1.75,
                borderRadius: 2.5,
                border: (theme) => `1px solid ${tint(theme.palette.success.main, 45, tokens.paper)}`,
                bgcolor: (theme) => tint(theme.palette.success.main, 9, tokens.paper),
            }}
        >
            <Stack direction="row" gap={1} alignItems="center">
                <CheckRoundedIcon sx={{ color: 'success.main', fontSize: 22 }} />
                <Typography sx={{ fontSize: 18, fontWeight: 800 }}>{t('confirmed', { amount: money(confirmation.amount) })}</Typography>
            </Stack>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
                {confirmation.at &&
                    (author
                        ? t('confirmed_by', { date: formatDate(confirmation.at, locale), name: author.full_name || author.email })
                        : t('confirmed_on', { date: formatDate(confirmation.at, locale) }))}
            </Typography>
            {confirmation.calculated !== null && confirmation.full !== null && confirmation.estimated !== null && confirmation.observed !== null && (
                <Typography variant="body2" sx={{ mt: 1 }}>
                    {t('then', {
                        full: money(confirmation.full),
                        observed: tonnes(confirmation.observed),
                        estimated: tonnes(confirmation.estimated),
                        calculated: money(Math.round(confirmation.calculated)),
                    })}
                    {Math.round(confirmation.calculated) !== confirmation.amount && ` ${t('changed_amount')}`}
                </Typography>
            )}
            {confirmation.note && (
                <Typography variant="body2" sx={{ mt: 1, whiteSpace: 'pre-wrap' }}>
                    <b>{t('note')} :</b> {confirmation.note}
                </Typography>
            )}
        </Box>
    );

    // The follow-up changed since: said, the amount stays until someone changes it.
    const moved = confirmation && confirmation.calculated !== null && Math.round(confirmation.calculated) !== calculated && (
        <Alert severity="warning" sx={{ mt: 1.5 }}>
            {t('moved', { calculated: money(calculated), amount: money(confirmation.amount) })}
        </Alert>
    );

    const body = (
        <Stack gap={2.5}>
            <Calculation practices={practices} incentives={incentives} />
            {confirmation && !editing && (
                <Box>
                    {confirmedBox}
                    {moved}
                </Box>
            )}
            {!confirmation && !showForm && (
                <Alert severity="info" icon={<HourglassEmptyRoundedIcon fontSize="inherit" />}>
                    <b>{t('pending')}.</b> {t('pending_hint')} {t('who')}
                </Alert>
            )}
            {showForm && (
                <Stack gap={1.5}>
                    <SectionLabel>{t(confirmation ? 'change' : 'decide')}</SectionLabel>
                    {!over && endDate && (
                        <Alert severity="info" sx={{ mt: -0.5 }}>
                            {t('not_over', { date: endDate })}
                        </Alert>
                    )}
                    <DecimalInput
                        source="performance_amount"
                        label="app.performance.amount"
                        unit="$"
                        autoFocus
                        validate={[required(), withinIncentive]}
                        helperText={t('amount_hint', { calculated: money(calculated), full: money(full) })}
                        sx={{ maxWidth: 280 }}
                    />
                    <UseCalculated calculated={calculated} />
                    <TextInput
                        source="performance_note"
                        label="app.performance.note"
                        multiline
                        minRows={2}
                        validate={maxLength(2000)}
                        helperText="app.performance.note_hint"
                    />
                </Stack>
            )}
        </Stack>
    );

    const actions = showForm ? (
        <>
            <FormErrorSummary />
            <Button color="inherit" onClick={confirmation ? () => setEditing(false) : onClose}>
                {translate(confirmation ? 'app.performance.back' : 'ra.action.cancel')}
            </Button>
            <ConfirmButton />
        </>
    ) : (
        <>
            {canConfirm && confirmation && (
                <Button color="error" onClick={withdraw} disabled={isPending}>
                    {t('withdraw')}
                </Button>
            )}
            <Box sx={{ flex: 1 }} />
            <Button color="inherit" onClick={onClose}>
                {translate('ra.action.close')}
            </Button>
            {canConfirm && confirmation && (
                <Button variant="contained" onClick={() => setEditing(true)} disabled={isPending}>
                    {t('change')}
                </Button>
            )}
        </>
    );

    const content = (
        <>
            {header}
            <DialogContent sx={{ px: { xs: 2, sm: 3 }, py: 2.5 }}>{body}</DialogContent>
            <DialogActions sx={{ px: { xs: 2, sm: 3 }, py: 1.5, borderTop: `1px solid ${tokens.divider}`, flexWrap: 'wrap', rowGap: 1 }}>{actions}</DialogActions>
        </>
    );

    return showForm ? (
        <Form record={initial} onSubmit={handleSubmit} resource="project_farms">
            {content}
        </Form>
    ) : (
        content
    );
};

/** The farm's performance incentive over the page: its calculation, and its confirmation for those who manage projects. */
export const PerformanceDialog = ({ practices, project, onClose }: Props & { onClose: () => void }) => {
    const fullScreen = useCompact();
    return (
        <Dialog
            open
            onClose={onClose}
            fullWidth
            maxWidth="sm"
            fullScreen={fullScreen}
            scroll="paper"
            aria-labelledby="performance-dialog-title"
            // Opened from a line of a table: a click in here is not a click on that line.
            onClick={(event) => event.stopPropagation()}
            // The form is the dialog's column: its header and buttons stay, its content scrolls.
            slotProps={{ paper: { sx: { '& > form': { display: 'flex', flexDirection: 'column', minHeight: 0, flex: '1 1 auto' } } } }}
        >
            <PerformanceContent practices={practices} project={project} onClose={onClose} />
        </Dialog>
    );
};

/** "Voir le calcul et confirmer" for those who may, "Voir le calcul" otherwise or once confirmed: opens the farm's performance incentive. */
export const PerformanceButton = ({ practices, project, sx }: Props & { sx?: SxProps<Theme> }) => {
    const translate = useTranslate();
    const [open, setOpen] = useState(false);
    const { canAccess: canConfirm = false } = useCanAccess({ resource: 'project_farms', action: 'edit' });
    const toConfirm = canConfirm && !farmIncentives(practices, project).confirmation;
    return (
        <>
            <Button
                size="small"
                variant={toConfirm ? 'contained' : 'outlined'}
                data-testid="performance-button"
                onClick={(event) => {
                    event.stopPropagation();
                    setOpen(true);
                }}
                sx={sx}
            >
                {translate(toConfirm ? 'app.performance.see_and_confirm' : 'app.performance.see')}
            </Button>
            {open && <PerformanceDialog practices={practices} project={project} onClose={() => setOpen(false)} />}
        </>
    );
};

/**
 * The farm's performance incentive as a small button: its amount and where it
 * stands ("9 286 $ à confirmer", "+ 9 286 $" once confirmed); a click opens
 * the calculation. `short` keeps the mark alone (many year columns).
 */
export const PerformancePill = ({ practices, project, short = false, sx }: Props & { short?: boolean; sx?: SxProps<Theme> }) => {
    const translate = useTranslate();
    const [locale] = useLocaleState();
    const money = useMoney();
    const text = usePerformanceText();
    const [open, setOpen] = useState(false);
    const incentives = farmIncentives(practices, project);
    const { confirmation } = incentives;
    const projectRow = projectOf(practices);
    const endDate = projectRow?.end_date ? formatCalendarDate(projectRow.end_date.slice(0, 10), locale) : null;
    const tonnes = (value: number) => formatNumber(value, locale, 1);
    // Nothing calculated yet: the button stays, quieter.
    const color = confirmation ? 'success.main' : incentives.proposed > 0 ? TRI_STATE_COLORS.pending : 'text.secondary';
    const Icon = confirmation ? CheckRoundedIcon : HourglassEmptyRoundedIcon;
    const label = text(incentives);
    return (
        <>
            <Tooltip
                arrow
                disableInteractive
                title={
                    <TooltipLines
                        title={
                            endDate
                                ? translate('app.tracking.organized.performance_title', { date: endDate })
                                : translate('app.farm_practices.performance_incentive')
                        }
                        lines={[
                            incentives.estimated > 0
                                ? `${translate('app.farm_practices.performance_formula', {
                                      amount: money(incentives.performanceAmount),
                                      observed: tonnes(incentives.observed),
                                      estimated: tonnes(incentives.estimated),
                                  })} = ${money(incentives.proposed)}`
                                : translate('app.tracking.organized.performance_none'),
                            confirmation ? translate('app.performance.tip_confirmed', { amount: money(confirmation.amount) }) : translate('app.performance.tip_pending'),
                            translate('app.performance.tip_open'),
                        ]}
                    />
                }
            >
                <ButtonBase
                    data-testid="performance-pill"
                    aria-label={`${translate('app.farm_practices.performance_incentive')} : ${label}. ${translate('app.performance.tip_open')}`}
                    onClick={(event) => {
                        event.stopPropagation();
                        setOpen(true);
                    }}
                    sx={[
                        {
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 0.375,
                            px: 0.75,
                            py: 0.125,
                            borderRadius: '8px',
                            fontSize: 11.5,
                            fontWeight: 700,
                            lineHeight: 1.6,
                            whiteSpace: 'nowrap',
                            color,
                            border: `1px solid ${tint(tokens.text, 14, tokens.paper)}`,
                            bgcolor: 'background.paper',
                            '&:hover, &:focus-visible': { bgcolor: tokens.surface, borderColor: tint(tokens.text, 30, tokens.paper) },
                            '&:focus-visible': { outline: `2px solid ${tokens.primary}`, outlineOffset: 1 },
                        },
                        ...(Array.isArray(sx) ? sx : [sx]),
                    ]}
                >
                    <Icon sx={{ fontSize: 13 }} />
                    {!short && (confirmation ? `+ ${money(confirmation.amount)}` : label)}
                </ButtonBase>
            </Tooltip>
            {open && <PerformanceDialog practices={practices} project={project} onClose={() => setOpen(false)} />}
        </>
    );
};
