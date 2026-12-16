// The producer search palette: Ctrl K (⌘ K on a Mac) from anywhere, or the
// search box in the top bar.
//
// Every word typed must appear in a producer's names, reference, e-mail,
// phone, town or postal code, or in one of its farms (public.search_producers:
// accents ignored, RLS applies). Enter opens the profile; → or Tab turns the
// row into that producer's actions: its farms, documents, a meeting to plan.
import {
    Fragment,
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type KeyboardEvent as ReactKeyboardEvent,
    type MouseEvent,
    type ReactNode,
} from 'react';
import { Box, Chip, CircularProgress, Dialog, Divider, IconButton, InputBase, Menu, MenuItem, Tooltip, Typography, alpha } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import ArrowBackRoundedIcon from '@mui/icons-material/ArrowBackRounded';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded';
import FlagOutlinedIcon from '@mui/icons-material/FlagOutlined';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded';
import PeopleAltOutlinedIcon from '@mui/icons-material/PeopleAltOutlined';
import PersonAddAlt1OutlinedIcon from '@mui/icons-material/PersonAddAlt1Outlined';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import { useNavigate } from 'react-router-dom';
import { useNotify, usePermissions, useTranslate } from 'react-admin';
import { StatusDot } from '../common/fields';
import { PRODUCER_STATUSES, STATUS_COLORS, type ProducerStatus } from '../domain';
import { CalendarIcon, DocumentsIcon, EmissionsIcon, FarmsIcon, HistoryIcon, ProducersIcon } from '../icons';
import { ProducerAvatar } from '../producers/ProducerAvatar';
import { canWriteProducers } from '../providers/access';
import { tokens } from '../theme';
import { pushRecent, readRecents, refreshRecents, removeRecent, useRecentsScope } from './recentProducers';
import { isSearchShortcut, modifierLabel, onOpenSearch } from './searchBus';
import { containsAll, fold, matchParts, searchWords } from './text';
import { searchProducers, useProducerSearch, type SearchProducer } from './useProducerSearch';

const LIST_ID = 'producer-search-list';
const optionId = (index: number) => `producer-search-option-${index}`;
const CREATE_PATH = '/producers/create';

/** The app runs on hash routes: a page of it, in a new tab. */
const openInNewTab = (path: string) =>
    window.open(`${window.location.pathname}${window.location.search}#${path}`, '_blank', 'noopener');

/** Ctrl or ⌘ click, or a middle click, opens in a new tab, as for a link. */
const wantsNewTab = (event: MouseEvent) => event.ctrlKey || event.metaKey || event.button === 1;

/** What the browser can check of the database's matching, to narrow the rows while it answers. */
const matchesLocally = (producer: SearchProducer, words: string[]) =>
    containsAll(
        [
            producer.display_name,
            producer.reference,
            producer.email,
            producer.phone,
            producer.phone?.replace(/\D/g, ''),
            producer.city,
            producer.region,
            ...producer.farms.flatMap((farm) => [farm.name, farm.city]),
        ],
        words,
    );

type Intent = 'open' | 'schedule';

type Action = {
    id: string;
    icon: ReactNode;
    label: string;
    secondary?: string | null;
    hint?: string;
    /** A page: opened here, or in a new tab with ⇧↵, a Ctrl or ⌘ click, or a middle click. */
    path?: string;
    /** Anything else (copying). */
    run?: () => void;
};

const Kbd = ({ children }: { children: ReactNode }) => (
    <Box
        component="kbd"
        sx={{
            px: 0.75,
            minWidth: 22,
            display: 'inline-flex',
            justifyContent: 'center',
            borderRadius: '6px',
            fontSize: 11.5,
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            lineHeight: 1.7,
            color: 'text.secondary',
            bgcolor: 'background.paper',
            border: `1px solid ${tokens.border}`,
            boxShadow: `0 1px 0 ${tokens.border}`,
        }}
    >
        {children}
    </Box>
);

const Hint = ({ keys, label }: { keys: string[]; label: string }) => (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
        {keys.map((key) => (
            <Kbd key={key}>{key}</Kbd>
        ))}
        {label}
    </Box>
);

/** The text with the typed words in bold, accents and case ignored. */
const Highlight = ({ text, words }: { text: string; words: string[] }) => (
    <>
        {matchParts(text, words).map((part, index) =>
            part.match ? (
                <Box key={index} component="mark" sx={{ bgcolor: 'transparent', color: 'primary.main', fontWeight: 800 }}>
                    {part.text}
                </Box>
            ) : (
                <Fragment key={index}>{part.text}</Fragment>
            ),
        )}
    </>
);

/** The status in a line of text: its colour, and always its name. */
const InlineStatus = ({ status }: { status: ProducerStatus }) => {
    const translate = useTranslate();
    return (
        <>
            <Box
                component="span"
                aria-hidden
                sx={{ display: 'inline-block', width: 8, height: 8, mr: 0.75, borderRadius: '50%', verticalAlign: 'middle', bgcolor: STATUS_COLORS[status] }}
            />
            {translate(`app.status.${status}`)}
        </>
    );
};

type RowProps = {
    id: string;
    rowRef: (element: HTMLElement | null) => void;
    selected: boolean;
    onHover: () => void;
    onActivate: (event: MouseEvent) => void;
    icon: ReactNode;
    primary: ReactNode;
    secondary?: ReactNode;
    trailing?: ReactNode;
    onActions?: () => void;
    actionsLabel?: string;
};

const Row = ({ id, rowRef, selected, onHover, onActivate, icon, primary, secondary, trailing, onActions, actionsLabel }: RowProps) => (
    <Box
        id={id}
        ref={rowRef}
        role="option"
        aria-selected={selected}
        // Moving the pointer selects; scrolling under a still pointer does not.
        onMouseMove={selected ? undefined : onHover}
        onClick={onActivate}
        onAuxClick={(event) => {
            if (event.button === 1) onActivate(event);
        }}
        sx={{
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            gap: 1.5,
            px: 1.5,
            py: 0.875,
            mx: 1,
            borderRadius: '10px',
            cursor: 'pointer',
            bgcolor: selected ? (theme) => alpha(theme.palette.primary.main, 0.08) : 'transparent',
            '&::before': {
                content: '""',
                position: 'absolute',
                left: 0,
                top: '22%',
                height: '56%',
                width: 3,
                borderRadius: '3px',
                bgcolor: 'primary.main',
                opacity: selected ? 1 : 0,
            },
            // A row's own buttons show on the selected row only, so a tap on a
            // phone never lands on a button it could not see.
            '& .row-extra': { visibility: selected ? 'visible' : 'hidden' },
        }}
    >
        <Box sx={{ display: 'flex', flexShrink: 0, color: 'text.secondary' }}>{icon}</Box>
        <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography noWrap sx={{ fontSize: 14.5, fontWeight: 600, lineHeight: 1.35 }}>
                {primary}
            </Typography>
            {secondary && (
                <Typography noWrap variant="caption" color="text.secondary" component="div">
                    {secondary}
                </Typography>
            )}
        </Box>
        {trailing}
        {onActions && (
            <IconButton
                size="small"
                tabIndex={-1}
                aria-label={actionsLabel}
                onClick={(event) => {
                    event.stopPropagation();
                    onActions();
                }}
                sx={{ opacity: selected ? 1 : 0.35 }}
            >
                <ChevronRightRoundedIcon fontSize="small" />
            </IconButton>
        )}
    </Box>
);

const SectionLabel = ({ id, icon, children }: { id: string; icon: ReactNode; children: ReactNode }) => (
    <Box id={id} role="presentation" sx={{ display: 'flex', alignItems: 'center', gap: 0.75, px: 2.5, pt: 1.25, pb: 0.5, color: 'text.secondary' }}>
        {icon}
        <Typography variant="caption" sx={{ fontWeight: 700, letterSpacing: 0.6, textTransform: 'uppercase' }}>
            {children}
        </Typography>
    </Box>
);

const RowButton = ({ label, onClick, children, hideOnPhone }: { label: string; onClick: () => void; children: ReactNode; hideOnPhone?: boolean }) => (
    <Tooltip title={label}>
        <IconButton
            className="row-extra"
            size="small"
            tabIndex={-1}
            aria-label={label}
            onClick={(event) => {
                event.stopPropagation();
                onClick();
            }}
            sx={hideOnPhone ? { display: { xs: 'none', sm: 'inline-flex' } } : undefined}
        >
            {children}
        </IconButton>
    </Tooltip>
);

const SearchPalette = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
    const translate = useTranslate();
    const navigate = useNavigate();
    const notify = useNotify();
    const { permissions } = usePermissions<string[]>();
    const scope = useRecentsScope();
    const { term, setTerm, status, setStatus, reset, flush, producers, settled, loading, failed, notInstalled, loadMore, truncated } =
        useProducerSearch(open);

    const [cursor, setCursor] = useState(0);
    const [actionsFor, setActionsFor] = useState<SearchProducer | null>(null);
    // In the actions, the same box filters the actions and the search is left as it was.
    const [actionQuery, setActionQuery] = useState('');
    const [recents, setRecents] = useState<SearchProducer[]>([]);
    const [statusMenu, setStatusMenu] = useState<HTMLElement | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const rowRefs = useRef<(HTMLElement | null)[]>([]);
    // Enter pressed before the results for what is typed had arrived: done when they do.
    const pendingRef = useRef<{ intent: Intent; newTab: boolean } | null>(null);

    const granted = Array.isArray(permissions) ? permissions : [];
    const canSchedule = granted.includes('calendar.write');
    const canWrite = canWriteProducers(granted);
    const canCreate = granted.includes('producers.create');

    // Every opening starts afresh: words or a status left from last time would
    // hide producers without saying so.
    useEffect(() => {
        if (!open) return;
        reset();
        setCursor(0);
        setActionsFor(null);
        setActionQuery('');
        pendingRef.current = null;
    }, [open, reset]);

    // The stored list shows at once, then what the database says about it.
    useEffect(() => {
        if (!open || !scope) return;
        const stored = readRecents(scope);
        setRecents(stored);
        if (stored.length === 0) return;
        let cancelled = false;
        searchProducers({ ids: stored.map((row) => row.id), limit: stored.length })
            .then((fresh) => {
                if (!cancelled) setRecents(refreshRecents(scope, fresh));
            })
            .catch(() => undefined); // the stored rows stay: they are only shortcuts
        return () => {
            cancelled = true;
        };
    }, [open, scope]);

    const typed = term.trim();
    const words = useMemo(() => searchWords(typed), [typed]);
    const actionWords = useMemo(() => searchWords(actionQuery), [actionQuery]);

    const go = useCallback(
        (path: string, producer: SearchProducer | null) => {
            if (producer && scope) pushRecent(scope, producer);
            onClose();
            navigate(path);
        },
        [scope, onClose, navigate],
    );

    // A new tab leaves the palette open, and what was being done here with it.
    const goNewTab = useCallback(
        (path: string, producer: SearchProducer | null) => {
            if (producer && scope) pushRecent(scope, producer);
            openInNewTab(path);
        },
        [scope],
    );

    const actions = useMemo((): Action[] => {
        const producer = actionsFor;
        if (!producer) return [];
        const profile = `/producers/${producer.id}/show`;
        // Copied before the palette closes, while the key press or click still
        // counts as the user's; the clipboard only exists on https (and localhost).
        const copy = (value: string, message: string) => () => {
            (navigator.clipboard?.writeText(value) ?? Promise.reject(new Error('no clipboard'))).then(
                () => notify(message, { type: 'info' }),
                () => notify('app.search.copy_failed', { type: 'warning' }),
            );
            onClose();
        };
        const items: Action[] = [
            { id: 'open', icon: <ProducersIcon size={20} />, label: translate('app.search.action.open'), hint: '↵', path: profile },
            {
                id: 'new_tab',
                icon: <OpenInNewRoundedIcon fontSize="small" />,
                label: translate('app.search.action.new_tab'),
                hint: '⇧↵',
                run: () => goNewTab(profile, producer),
            },
        ];
        if (canSchedule) {
            items.push({
                id: 'schedule',
                icon: <CalendarIcon size={20} />,
                label: translate('app.search.action.schedule'),
                hint: `${modifierLabel()}↵`,
                path: `/calendar?producer=${producer.id}`,
            });
        }
        for (const farm of producer.farms) {
            items.push({ id: `farm-${farm.id}`, icon: <FarmsIcon size={20} />, label: farm.name, secondary: farm.city, path: `/farms/${farm.id}/show` });
        }
        if (canWrite) {
            items.push({
                id: 'add_farm',
                icon: <AddRoundedIcon fontSize="small" />,
                label: translate('app.farm.add'),
                // The create form reads the producer from the address, in this tab or a new one.
                path: `/farms/create?source=${encodeURIComponent(JSON.stringify({ producer_id: producer.id }))}`,
            });
        }
        items.push(
            { id: 'documents', icon: <DocumentsIcon size={20} />, label: translate('app.tabs.documents'), path: `${profile}/documents` },
            { id: 'estimates', icon: <EmissionsIcon size={20} />, label: translate('app.tabs.estimates'), path: `${profile}/estimates` },
            { id: 'history', icon: <HistoryIcon size={20} />, label: translate('app.tabs.history'), path: `${profile}/history` },
        );
        if (producer.email) {
            items.push({
                id: 'copy_email',
                icon: <ContentCopyRoundedIcon fontSize="small" />,
                label: translate('app.search.action.copy_email'),
                secondary: producer.email,
                run: copy(producer.email, 'app.search.copied_email'),
            });
        }
        if (producer.phone) {
            items.push({
                id: 'copy_phone',
                icon: <ContentCopyRoundedIcon fontSize="small" />,
                label: translate('app.search.action.copy_phone'),
                secondary: producer.phone,
                run: copy(producer.phone, 'app.search.copied_phone'),
            });
        }
        return items;
    }, [actionsFor, canSchedule, canWrite, translate, notify, onClose, goNewTab]);

    const visibleActions = useMemo(
        () => (actionWords.length === 0 ? actions : actions.filter((action) => containsAll([action.label, action.secondary], actionWords))),
        [actions, actionWords],
    );

    // Nothing typed: recently viewed first, then everyone. Until the database
    // answers what is typed, the rows on screen are narrowed here, so the list
    // keeps up with the typing.
    const sections = useMemo(() => {
        const rows = settled ? producers : producers.filter((row) => (!status || row.status === status) && matchesLocally(row, words));
        if (typed || status) return [{ key: 'results' as const, items: rows }];
        const recentIds = new Set(recents.map((row) => row.id));
        return [
            { key: 'recent' as const, items: recents },
            { key: 'all' as const, items: rows.filter((row) => !recentIds.has(row.id)) },
        ].filter((section) => section.items.length > 0);
    }, [settled, producers, status, words, typed, recents]);

    const flat = useMemo(() => sections.flatMap((section) => section.items), [sections]);
    const recentCount = sections[0]?.key === 'recent' ? sections[0].items.length : 0;
    // A search that finds nobody is often a new producer.
    const showCreate = canCreate && typed.length > 0;
    const total = actionsFor ? visibleActions.length : flat.length + (showCreate ? 1 : 0);

    useEffect(() => {
        setCursor((current) => (current >= total ? Math.max(total - 1, 0) : current));
    }, [total]);

    useEffect(() => {
        rowRefs.current[cursor]?.scrollIntoView({ block: 'nearest' });
    }, [cursor, actionsFor]);

    const enterActions = useCallback((producer: SearchProducer) => {
        setActionsFor(producer);
        setActionQuery('');
        setCursor(0);
        inputRef.current?.focus();
    }, []);

    // Back on the row the actions were for.
    const exitActions = useCallback(() => {
        const index = flat.findIndex((row) => row.id === actionsFor?.id);
        setActionsFor(null);
        setActionQuery('');
        setCursor(Math.max(index, 0));
        inputRef.current?.focus();
    }, [flat, actionsFor]);

    const runAction = useCallback(
        (action: Action, newTab: boolean) => {
            if (!actionsFor) return;
            if (action.path) {
                if (newTab) goNewTab(action.path, actionsFor);
                else go(action.path, actionsFor);
            } else {
                action.run?.();
            }
        },
        [actionsFor, go, goNewTab],
    );

    const runResult = useCallback(
        (intent: Intent, newTab: boolean) => {
            const producer = flat[cursor];
            if (!producer) {
                if (showCreate && cursor === flat.length) {
                    if (newTab) goNewTab(CREATE_PATH, null);
                    else go(CREATE_PATH, null);
                }
                return;
            }
            const path = intent === 'schedule' && canSchedule ? `/calendar?producer=${producer.id}` : `/producers/${producer.id}/show`;
            if (newTab) goNewTab(path, producer);
            else go(path, producer);
        },
        [flat, cursor, showCreate, canSchedule, go, goNewTab],
    );

    useEffect(() => {
        if (!settled || !pendingRef.current) return;
        const { intent, newTab } = pendingRef.current;
        pendingRef.current = null;
        runResult(intent, newTab);
    }, [settled, runResult]);

    const openActionsAtCursor = () => {
        const producer = flat[cursor];
        if (producer) enterActions(producer);
    };

    const pickStatus = (value: ProducerStatus | null) => {
        setStatus(value);
        setStatusMenu(null);
        setCursor(0);
        requestAnimationFrame(() => inputRef.current?.focus());
    };

    const onKeyDown = (event: ReactKeyboardEvent) => {
        if (event.nativeEvent.isComposing) return;
        const input = inputRef.current;
        // The arrows move through the list only once the caret cannot go further,
        // so editing a word still works as in any text field.
        const caretAtEnd = !input || (input.selectionStart === input.value.length && input.selectionEnd === input.value.length);
        const caretAtStart = !input || (input.selectionStart === 0 && input.selectionEnd === 0);
        const step = (delta: number) => {
            event.preventDefault();
            if (total > 0) setCursor((current) => (current + delta + total) % total);
        };

        switch (event.key) {
            case 'ArrowDown':
                return step(1);
            case 'ArrowUp':
                return step(-1);
            case 'Enter': {
                event.preventDefault();
                if (actionsFor) {
                    const action = visibleActions[cursor];
                    if (action) runAction(action, event.shiftKey);
                    return;
                }
                const intent: Intent = event.metaKey || event.ctrlKey ? 'schedule' : 'open';
                // The rows on screen may still be the previous words': wait for the answer.
                if (!settled && cursor >= recentCount) {
                    pendingRef.current = { intent, newTab: event.shiftKey };
                    flush();
                    return;
                }
                return runResult(intent, event.shiftKey);
            }
            case 'Tab':
                if (actionsFor || event.shiftKey) return;
                event.preventDefault();
                return openActionsAtCursor();
            case 'ArrowRight':
                if (actionsFor || !caretAtEnd) return;
                event.preventDefault();
                return openActionsAtCursor();
            case 'ArrowLeft':
                if (!actionsFor || !caretAtStart) return;
                event.preventDefault();
                return exitActions();
            case 'Backspace':
                if (actionsFor && !actionQuery) {
                    event.preventDefault();
                    exitActions();
                }
                return;
            case 'Escape':
                // Leaves the actions only; without them, the dialog closes itself.
                if (actionsFor) {
                    event.preventDefault();
                    event.stopPropagation();
                    exitActions();
                }
                return;
            default:
        }
    };

    const renderProducer = (producer: SearchProducer, index: number, recent: boolean) => {
        const profile = `/producers/${producer.id}/show`;
        // Found through a farm and not by its name: say which farm.
        const farm =
            words.length > 0 && !containsAll([producer.display_name], words)
                ? producer.farms.find((item) => words.some((word) => fold(item.name).includes(word)))
                : undefined;
        const details = [producer.city || producer.region, producer.reference && `№ ${producer.reference}`].filter(
            (text): text is string => Boolean(text),
        );
        return (
            <Row
                key={`${recent ? 'recent' : 'row'}-${producer.id}`}
                id={optionId(index)}
                rowRef={(element) => {
                    rowRefs.current[index] = element;
                }}
                selected={cursor === index}
                onHover={() => setCursor(index)}
                onActivate={(event) => (wantsNewTab(event) ? goNewTab(profile, producer) : go(profile, producer))}
                onActions={() => enterActions(producer)}
                actionsLabel={translate('app.search.show_actions')}
                icon={<ProducerAvatar producer={producer} size={36} />}
                primary={<Highlight text={producer.display_name} words={words} />}
                secondary={
                    <>
                        <InlineStatus status={producer.status} />
                        {details.map((text, position) => (
                            <Fragment key={position}>
                                {' · '}
                                <Highlight text={text} words={words} />
                            </Fragment>
                        ))}
                        {farm && (
                            <>
                                {' · 🏡 '}
                                <Highlight text={farm.name} words={words} />
                            </>
                        )}
                    </>
                }
                trailing={
                    <Box sx={{ display: 'flex', alignItems: 'center' }}>
                        <RowButton label={translate('app.search.action.new_tab')} onClick={() => goNewTab(profile, producer)} hideOnPhone>
                            <OpenInNewRoundedIcon sx={{ fontSize: 16 }} />
                        </RowButton>
                        {recent && (
                            <RowButton
                                label={translate('app.search.remove_recent')}
                                onClick={() => {
                                    if (scope) removeRecent(scope, producer.id);
                                    setRecents((rows) => rows.filter((row) => row.id !== producer.id));
                                }}
                            >
                                <CloseRoundedIcon sx={{ fontSize: 16 }} />
                            </RowButton>
                        )}
                    </Box>
                }
            />
        );
    };

    let index = -1;
    const emptyMessage = actionsFor
        ? visibleActions.length === 0 && translate('app.search.no_action')
        : settled && flat.length === 0 && translate('app.search.no_match');

    return (
        <Dialog
            open={open}
            onClose={onClose}
            fullWidth
            maxWidth="sm"
            transitionDuration={{ enter: 140, exit: 100 }}
            slotProps={{
                backdrop: { sx: { backdropFilter: 'blur(3px)', backgroundColor: 'rgba(16, 28, 20, 0.35)' } },
                paper: {
                    // On the paper: it is the element with role="dialog".
                    'aria-label': translate('app.search.button'),
                    onKeyDown,
                    sx: {
                        position: 'absolute',
                        top: { xs: 8, sm: '9vh' },
                        m: 0,
                        width: { xs: 'calc(100% - 16px)', sm: '100%' },
                        maxWidth: 640,
                        maxHeight: { xs: 'calc(100% - 16px)', sm: '82vh' },
                        borderRadius: '18px',
                        overflow: 'hidden',
                        border: `1px solid ${tokens.divider}`,
                        boxShadow: '0 24px 60px rgba(16, 32, 20, 0.28)',
                    },
                },
            }}
        >
            {/* The search box, or in the actions the producer they are for. */}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, px: 2, py: 1.5 }}>
                {actionsFor ? (
                    <>
                        <Tooltip title={translate('app.search.back')}>
                            <IconButton size="small" onClick={exitActions} aria-label={translate('app.search.back')}>
                                <ArrowBackRoundedIcon fontSize="small" />
                            </IconButton>
                        </Tooltip>
                        <ProducerAvatar producer={actionsFor} size={30} />
                        <Typography noWrap sx={{ fontWeight: 700, maxWidth: '40%', flexShrink: 0 }}>
                            {actionsFor.display_name}
                        </Typography>
                    </>
                ) : (
                    <SearchRoundedIcon sx={{ color: 'text.secondary', ml: 0.5 }} />
                )}
                {/* One box for both: replacing it would lose the focus, and the arrows with it. */}
                <InputBase
                    inputRef={inputRef}
                    autoFocus
                    value={actionsFor ? actionQuery : term}
                    onChange={(event) => {
                        pendingRef.current = null;
                        if (actionsFor) setActionQuery(event.target.value);
                        else setTerm(event.target.value);
                        setCursor(0);
                    }}
                    placeholder={translate(actionsFor ? 'app.search.filter_actions' : 'app.search.placeholder')}
                    inputProps={{
                        role: 'combobox',
                        'aria-expanded': true,
                        'aria-controls': LIST_ID,
                        'aria-autocomplete': 'list',
                        'aria-activedescendant': total > 0 ? optionId(cursor) : undefined,
                        'aria-label': translate(actionsFor ? 'app.search.filter_actions' : 'app.search.button'),
                        autoComplete: 'off',
                        autoCorrect: 'off',
                        autoCapitalize: 'off',
                        spellCheck: false,
                        enterKeyHint: 'go',
                    }}
                    sx={{ flex: 1, minWidth: 0, fontSize: actionsFor ? 15.5 : 18, fontWeight: 500 }}
                />
                {!actionsFor && (
                    <>
                        {loading && <CircularProgress size={16} aria-hidden />}
                        <Tooltip title={translate('app.search.status_filter')}>
                            <IconButton
                                size="small"
                                color={status ? 'primary' : 'default'}
                                aria-label={translate('app.search.status_filter')}
                                aria-haspopup="menu"
                                onClick={(event) => setStatusMenu(event.currentTarget)}
                            >
                                <FlagOutlinedIcon fontSize="small" />
                            </IconButton>
                        </Tooltip>
                    </>
                )}
                <Box sx={{ display: { xs: 'none', sm: 'flex' } }}>
                    <Kbd>esc</Kbd>
                </Box>
                <IconButton size="small" onClick={onClose} aria-label={translate('app.search.close')} sx={{ display: { sm: 'none' } }}>
                    <CloseRoundedIcon fontSize="small" />
                </IconButton>
            </Box>

            {status && !actionsFor && (
                <Box sx={{ px: 2, pb: 1.25, mt: -0.5 }}>
                    <Chip
                        size="small"
                        label={<StatusDot status={status} />}
                        onDelete={() => pickStatus(null)}
                        sx={{ bgcolor: `${STATUS_COLORS[status]}1a`, border: `1px solid ${STATUS_COLORS[status]}66` }}
                    />
                </Box>
            )}

            <Divider />

            <Box
                id={LIST_ID}
                role="listbox"
                aria-label={translate(actionsFor ? 'app.search.show_actions' : 'app.search.button')}
                onScroll={(event) => {
                    const element = event.currentTarget;
                    if (!actionsFor && element.scrollTop + element.clientHeight >= element.scrollHeight - 120) loadMore();
                }}
                sx={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain', py: 0.75 }}
            >
                {actionsFor
                    ? visibleActions.map((action, position) => (
                          <Row
                              key={action.id}
                              id={optionId(position)}
                              rowRef={(element) => {
                                  rowRefs.current[position] = element;
                              }}
                              selected={cursor === position}
                              onHover={() => setCursor(position)}
                              onActivate={(event) => runAction(action, wantsNewTab(event))}
                              icon={action.icon}
                              primary={<Highlight text={action.label} words={actionWords} />}
                              secondary={action.secondary ? <Highlight text={action.secondary} words={actionWords} /> : undefined}
                              trailing={action.hint ? <Kbd>{action.hint}</Kbd> : undefined}
                          />
                      ))
                    : sections.map((section) => {
                          const labelId = `producer-search-${section.key}`;
                          return (
                              <Box key={section.key} role="group" aria-labelledby={section.key === 'results' ? undefined : labelId}>
                                  {section.key === 'recent' && (
                                      <SectionLabel id={labelId} icon={<HistoryRoundedIcon sx={{ fontSize: 15 }} />}>
                                          {translate('app.search.recent')}
                                      </SectionLabel>
                                  )}
                                  {section.key === 'all' && (
                                      <SectionLabel id={labelId} icon={<PeopleAltOutlinedIcon sx={{ fontSize: 15 }} />}>
                                          {translate('app.search.all')}
                                      </SectionLabel>
                                  )}
                                  {section.items.map((producer) => {
                                      index += 1;
                                      return renderProducer(producer, index, section.key === 'recent');
                                  })}
                              </Box>
                          );
                      })}

                {emptyMessage && (
                    <Typography color="text.secondary" sx={{ px: 2.5, py: 2, fontSize: 14 }}>
                        {emptyMessage}
                    </Typography>
                )}

                {!actionsFor && failed && !loading && (
                    <Typography color="error" sx={{ px: 2.5, py: 1.5, fontSize: 14 }}>
                        {translate(notInstalled ? 'app.search.not_installed' : 'app.search.load_error')}
                    </Typography>
                )}

                {!actionsFor && showCreate && (
                    <Row
                        id={optionId(flat.length)}
                        rowRef={(element) => {
                            rowRefs.current[flat.length] = element;
                        }}
                        selected={cursor === flat.length}
                        onHover={() => setCursor(flat.length)}
                        onActivate={(event) => (wantsNewTab(event) ? goNewTab(CREATE_PATH, null) : go(CREATE_PATH, null))}
                        icon={
                            <Box
                                sx={{ width: 36, height: 36, display: 'grid', placeItems: 'center', borderRadius: '50%', bgcolor: tokens.surfaceSunken, color: 'primary.main' }}
                            >
                                <PersonAddAlt1OutlinedIcon fontSize="small" />
                            </Box>
                        }
                        primary={translate('app.search.create')}
                    />
                )}

                {!actionsFor && truncated && (
                    <Typography variant="caption" color="text.secondary" component="p" sx={{ px: 2.5, py: 1 }}>
                        {translate('app.search.refine')}
                    </Typography>
                )}
            </Box>

            {/* The keys, for keyboards; phones have none. */}
            <Divider sx={{ display: { xs: 'none', sm: 'block' } }} />
            <Box
                sx={{
                    display: { xs: 'none', sm: 'flex' },
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    columnGap: 2,
                    rowGap: 0.5,
                    px: 2,
                    py: 1,
                    bgcolor: tokens.surface,
                    color: 'text.secondary',
                    fontSize: 12,
                }}
            >
                <Hint keys={['↑', '↓']} label={translate('app.search.hint.navigate')} />
                <Hint keys={['↵']} label={translate(actionsFor ? 'app.search.hint.run' : 'app.search.hint.open')} />
                <Hint keys={['⇧↵']} label={translate('app.search.hint.new_tab')} />
                {actionsFor ? (
                    <Hint keys={['←']} label={translate('app.search.hint.back')} />
                ) : (
                    <>
                        <Hint keys={['→']} label={translate('app.search.hint.actions')} />
                        {canSchedule && <Hint keys={[`${modifierLabel()}↵`]} label={translate('app.search.hint.schedule')} />}
                    </>
                )}
            </Box>

            <Menu
                anchorEl={statusMenu}
                open={Boolean(statusMenu)}
                onClose={() => setStatusMenu(null)}
                disableRestoreFocus
                anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                transformOrigin={{ vertical: 'top', horizontal: 'right' }}
            >
                <MenuItem selected={status === null} onClick={() => pickStatus(null)}>
                    {translate('app.search.all_statuses')}
                </MenuItem>
                {PRODUCER_STATUSES.map((code) => (
                    <MenuItem key={code} selected={status === code} onClick={() => pickStatus(code)}>
                        <StatusDot status={code} />
                    </MenuItem>
                ))}
            </Menu>
        </Dialog>
    );
};

/** In the layout: listens for the shortcut, and mounts the palette at its first opening. */
export const ProducerSearch = () => {
    const [open, setOpen] = useState(false);
    // Then it stays mounted, with its cache, so opening it again is instant.
    const [mounted, setMounted] = useState(false);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (!isSearchShortcut(event)) return;
            event.preventDefault();
            setMounted(true);
            setOpen((current) => !current);
        };
        window.addEventListener('keydown', onKeyDown);
        const stopListening = onOpenSearch(() => {
            setMounted(true);
            setOpen(true);
        });
        return () => {
            window.removeEventListener('keydown', onKeyDown);
            stopListening();
        };
    }, []);

    const close = useCallback(() => setOpen(false), []);
    return mounted ? <SearchPalette open={open} onClose={close} /> : null;
};
