import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Box, Link, Typography, alpha, keyframes, useTheme, type SxProps, type Theme } from '@mui/material';
import ErrorOutlineRoundedIcon from '@mui/icons-material/ErrorOutlineRounded';
import { useFormContext, useFormState, useWatch, type FieldErrors } from 'react-hook-form';
import {
    Form as RaForm,
    checkHasDirtyFields,
    useNotify,
    useRecordFromLocation,
    useResourceContext,
    useTranslate,
    useTranslateLabel,
    type FormProps,
} from 'react-admin';
import { useUnsavedWork } from './unsaved';

// When a form refuses to save, it says what to fix and where, instead of
// react-admin's bare "Le formulaire n'est pas valide": the page (or dialog)
// glides to the first field to fix, which pulses red and takes the cursor;
// every field to fix is red with its reason, the cards holding one are
// outlined in red, and FormErrorSummary, next to the buttons, names them all,
// each a link to its field, until they are fixed. Forms without a summary
// name them in the notification instead.
//
// Fields are found the way react-admin marks its inputs: class
// `ra-input-<source>` (a custom input puts it on its root, with `data-label`
// when its label is not a <label>), else `name` or `data-field`.

type Problem = { path: string; label: string; element: HTMLElement | null };

/** The fields with an error, as paths ("name", "address.city"); the form's own `root` (a server error) is not a field. */
const errorPaths = (errors: FieldErrors | undefined, prefix = ''): string[] => {
    if (!errors || typeof errors !== 'object') return [];
    const paths: string[] = [];
    for (const [key, value] of Object.entries(errors)) {
        if (!value || typeof value !== 'object' || (prefix === '' && key === 'root')) continue;
        const path = prefix ? `${prefix}.${key}` : key;
        if (typeof (value as { type?: unknown }).type === 'string') paths.push(path.replace(/\.root$/, ''));
        else paths.push(...errorPaths(value as FieldErrors, path));
    }
    return [...new Set(paths)];
};

const shown = (element: HTMLElement | null) => (element && element.getClientRects().length > 0 ? element : null);

const findField = (form: HTMLElement, path: string): HTMLElement | null => {
    const key = CSS.escape(path);
    const named = form.querySelector<HTMLElement>(`[name="${key}"]`);
    return (
        shown(form.querySelector<HTMLElement>(`.ra-input-${key}`)) ??
        shown(form.querySelector<HTMLElement>(`[data-field="${key}"]`)) ??
        shown(named?.closest<HTMLElement>('.MuiFormControl-root') ?? named ?? null)
    );
};

/** What the field is called on screen, without the required mark. */
const labelOf = (element: HTMLElement | null) => {
    if (!element) return null;
    const own = element.getAttribute('data-label');
    if (own) return own;
    const label = element.querySelector('label, legend');
    if (!label) return element.getAttribute('aria-label') ?? element.querySelector('[aria-label]')?.getAttribute('aria-label') ?? null;
    const copy = label.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('[aria-hidden="true"], .MuiFormLabel-asterisk').forEach((node) => node.remove());
    return (copy.textContent ?? '').replace(/[\s*]+$/u, '').trim() || null;
};

/** The fields to fix, in the order they come on screen (those not on screen last), each with its name. */
const useDescribe = () => {
    const translateLabel = useTranslateLabel();
    const resource = useResourceContext();
    return (form: HTMLElement, paths: string[]): Problem[] =>
        paths
            .map((path) => {
                const element = findField(form, path);
                const named = translateLabel({ source: path, resource });
                return { path, element, label: labelOf(element) ?? (typeof named === 'string' ? named : path) };
            })
            .sort((a, b) => {
                if (!a.element || !b.element) return a.element ? -1 : b.element ? 1 : 0;
                return a.element.compareDocumentPosition(b.element) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
            });
};

const FOCUSABLE =
    'input:not([type="hidden"]):not([aria-hidden="true"]):not([disabled]), textarea:not([disabled]), [role="combobox"], [role="radio"], [role="checkbox"], button:not([disabled])';

const prefers = (query: string) => typeof window !== 'undefined' && window.matchMedia?.(query).matches;

/** Brings a field into view and pulses it; on a computer, the cursor goes in (a phone would open its keyboard over the page). */
const pointAt = (element: HTMLElement, color: string) => {
    const still = prefers('(prefers-reduced-motion: reduce)');
    element.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'center', inline: 'nearest' });
    if (prefers('(pointer: fine)')) {
        const target = element.matches(FOCUSABLE) ? element : element.querySelector<HTMLElement>(FOCUSABLE);
        target?.focus({ preventScroll: true });
    }
    const ring = element.querySelector<HTMLElement>('.MuiOutlinedInput-root, .MuiInputBase-root') ?? element;
    if (!still && typeof ring.animate === 'function') {
        ring.animate([{ boxShadow: `0 0 0 0 ${alpha(color, 0.5)}` }, { boxShadow: `0 0 0 9px ${alpha(color, 0)}` }], {
            duration: 850,
            iterations: 2,
            easing: 'ease-out',
        });
    }
};

/** The cards of the form holding a field to fix get `data-invalid` (the theme outlines them in red), until it is fixed. */
const markSections = (form: HTMLElement, elements: HTMLElement[]) => {
    const marked = new Set(
        elements.map((element) => element.closest<HTMLElement>('.MuiCard-root')).filter((card): card is HTMLElement => Boolean(card && form.contains(card))),
    );
    form.querySelectorAll<HTMLElement>('.MuiCard-root[data-invalid]').forEach((card) => {
        if (!marked.has(card)) card.removeAttribute('data-invalid');
    });
    marked.forEach((card) => card.setAttribute('data-invalid', 'true'));
};

// By react-hook-form control: the <form> element (for the summary, which may sit
// in a toolbar), and how many summaries a form shows (none: the notification
// names the fields).
const forms = new WeakMap<object, HTMLFormElement>();
const summaries = new WeakMap<object, number>();

/** The feedback itself, mounted by Form below. (react-admin's SimpleForm would pass Form's options on to a <div>: build on Form instead.) */
const FormFeedback = () => {
    const anchor = useRef<HTMLSpanElement>(null);
    const { control } = useFormContext();
    const { submitCount, errors } = useFormState({ control });
    const seen = useRef(submitCount);
    const notify = useNotify();
    const theme = useTheme();
    const describe = useDescribe();
    const signature = errorPaths(errors).join('|');

    useLayoutEffect(() => {
        const form = anchor.current?.closest('form');
        if (form) forms.set(control, form);
        return () => {
            forms.delete(control);
        };
    }, [control]);

    useEffect(() => {
        const form = anchor.current?.closest('form');
        if (!form) return;
        const paths = signature ? signature.split('|') : [];
        const frame = requestAnimationFrame(() =>
            markSections(form, paths.map((path) => findField(form, path)).filter((element): element is HTMLElement => Boolean(element))),
        );
        return () => cancelAnimationFrame(frame);
    }, [signature, submitCount]);

    // After a save the form refused: to the first field to fix.
    useEffect(() => {
        if (submitCount === seen.current) return;
        seen.current = submitCount;
        const server = errors.root?.serverError?.message;
        if (typeof server === 'string') notify(server, { type: 'error' });
        const form = anchor.current?.closest('form');
        if (!form || !signature) return;
        requestAnimationFrame(() => {
            const problems = describe(form, signature.split('|'));
            const first = problems.find((problem) => problem.element);
            if (first?.element) pointAt(first.element, theme.palette.error.main);
            if (problems.length > 0 && !summaries.get(control)) {
                notify('app.form.invalid', {
                    type: 'error',
                    autoHideDuration: 8000,
                    messageArgs: { smart_count: problems.length, fields: problems.map((problem) => problem.label).join(', ') },
                });
            }
        });
        // Only once per refused save, with the errors of that moment.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [submitCount]);

    return <span ref={anchor} hidden />;
};

/** The same value, for what a page pre-fills (ids, lists of ids): nothing, null and '' are all "empty". */
const sameValue = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null) || ((a ?? '') === '' && (b ?? '') === '');

/**
 * Tells the layout's guard (unsaved.tsx) while the form holds typing no save
 * has taken yet, so leaving the page asks first. Not while a save runs: a
 * creation page then leaves on its own, for the record it just created; a
 * refused save puts the question back.
 *
 * What the page it was opened from filled in is not typing: "Ajouter une
 * ferme" on a producer's page comes with its producer, a project started from
 * a producer comes with their farms (react-admin hands those over as changed
 * values). Left as they came, they are not asked about; changed, they are.
 */
const ReportUnsaved = () => {
    const { dirtyFields, isSubmitting } = useFormState();
    const prefilled = useRecordFromLocation() as Record<string, unknown> | null;
    const names = useMemo(() => Object.keys(prefilled ?? {}), [prefilled]);
    const current = useWatch({ name: names }) as unknown[];
    const typed = Object.keys(dirtyFields).some((name) => {
        if (!checkHasDirtyFields({ [name]: (dirtyFields as Record<string, unknown>)[name] })) return false;
        const index = names.indexOf(name);
        return index === -1 || !sameValue(current[index], prefilled?.[name]);
    });
    useUnsavedWork(typed && !isSubmitting);
    return null;
};

/**
 * react-admin's Form, plus the feedback above and the question before unsaved
 * typing is left behind: use it for every form of the app, and put a
 * FormErrorSummary next to its buttons.
 */
export const Form = ({ children, ...props }: FormProps) => (
    <RaForm disableInvalidFormNotification shouldFocusError={false} {...props}>
        <FormFeedback />
        <ReportUnsaved />
        {children}
    </RaForm>
);

const appear = keyframes`from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; }`;

/**
 * Next to a form's buttons, once a save was refused: how many fields are left
 * to fix, each a link to its field. It follows the corrections and goes away
 * when nothing is left. On a phone it takes its own line above the buttons.
 */
export const FormErrorSummary = ({ sx }: { sx?: SxProps<Theme> }) => {
    const { control } = useFormContext();
    const { submitCount, errors } = useFormState({ control });
    const translate = useTranslate();
    const theme = useTheme();
    const describe = useDescribe();
    const signature = errorPaths(errors).join('|');
    const [problems, setProblems] = useState<Problem[]>([]);

    useLayoutEffect(() => {
        summaries.set(control, (summaries.get(control) ?? 0) + 1);
        return () => {
            const left = (summaries.get(control) ?? 1) - 1;
            if (left > 0) summaries.set(control, left);
            else summaries.delete(control);
        };
    }, [control]);

    useEffect(() => {
        const form = forms.get(control);
        if (!form || submitCount === 0 || !signature) {
            setProblems([]);
            return;
        }
        const frame = requestAnimationFrame(() => setProblems(describe(form, signature.split('|'))));
        return () => cancelAnimationFrame(frame);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [signature, submitCount]);

    if (problems.length === 0) return null;

    const go = (problem: Problem) => {
        const form = forms.get(control);
        const element = (form && findField(form, problem.path)) ?? problem.element;
        if (element) pointAt(element, theme.palette.error.main);
    };

    return (
        <Box
            role="alert"
            className="app-form-errors"
            sx={[
                {
                    display: 'flex',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    columnGap: 1,
                    rowGap: 0.25,
                    flex: '1 1 260px',
                    minWidth: 0,
                    mr: 'auto',
                    color: 'error.main',
                    fontSize: 13.5,
                    animation: `${appear} 180ms ease-out`,
                    '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
                },
                ...(Array.isArray(sx) ? sx : [sx]),
            ]}
        >
            <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
                <ErrorOutlineRoundedIcon sx={{ fontSize: 19 }} />
                <Typography component="span" sx={{ fontSize: 'inherit', fontWeight: 700 }}>
                    {translate('app.form.to_fix', { smart_count: problems.length })}
                </Typography>
            </Box>
            {/* The dot follows its name, so a wrapped line starts with a name. */}
            {problems.map((problem, index): ReactNode => (
                <Box component="span" key={problem.path} sx={{ display: 'inline-flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
                    {problem.element ? (
                        <Link
                            component="button"
                            type="button"
                            color="inherit"
                            underline="always"
                            onClick={() => go(problem)}
                            aria-label={translate('app.form.go_to', { name: problem.label })}
                            sx={{ fontSize: 'inherit', fontWeight: 600, textAlign: 'left', textUnderlineOffset: 3 }}
                        >
                            {problem.label}
                        </Link>
                    ) : (
                        <Box component="span" sx={{ fontWeight: 600 }}>
                            {problem.label}
                        </Box>
                    )}
                    {index < problems.length - 1 && (
                        <Box component="span" aria-hidden sx={{ opacity: 0.5 }}>
                            ·
                        </Box>
                    )}
                </Box>
            ))}
        </Box>
    );
};
