import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from '@mui/material';
import { useTranslate } from 'react-admin';

export type ConfirmOptions = {
    /** A heading above the question (text, already translated). */
    title?: string;
    /** The confirm button: a translation key or text, naming what happens ("Supprimer"). */
    confirm?: string;
    /** The button that backs out, "Annuler" unless given. */
    cancel?: string;
    /** A red confirm button, for removals. */
    danger?: boolean;
};

/** Asks a yes/no question in the app's own dialog; true once the person confirms. */
export type Confirm = (message: string, options?: ConfirmOptions) => Promise<boolean>;

type Question = ConfirmOptions & { message: string };

const ConfirmContext = createContext<Confirm | null>(null);

const browserConfirm: Confirm = (message) => Promise.resolve(window.confirm(message));

/**
 * One confirmation dialog for the whole app, in place of the browser's grey
 * `window.confirm` box: `if (!(await confirm(question, { confirm: 'ra.action.delete', danger: true }))) return;`.
 * It opens above any dialog that asked, and Escape or a click outside answers no.
 */
export const ConfirmProvider = ({ children }: { children: ReactNode }) => {
    const translate = useTranslate();
    // Kept after closing, so the text doesn't vanish while the dialog fades out.
    const [question, setQuestion] = useState<Question | null>(null);
    const [open, setOpen] = useState(false);
    const pending = useRef<((answer: boolean) => void) | null>(null);
    const confirmButton = useRef<HTMLButtonElement>(null);

    const confirm = useCallback<Confirm>(
        (message, options = {}) =>
            new Promise<boolean>((resolve) => {
                // A second question while one is open: the first one is a no.
                pending.current?.(false);
                pending.current = resolve;
                setQuestion({ ...options, message });
                setOpen(true);
            }),
        [],
    );

    const answer = (value: boolean) => {
        pending.current?.(value);
        pending.current = null;
        setOpen(false);
    };

    const label = (key: string) => translate(key, { _: key });

    return (
        <ConfirmContext.Provider value={confirm}>
            {children}
            <Dialog
                open={open}
                onClose={() => answer(false)}
                maxWidth="xs"
                fullWidth
                aria-labelledby={question?.title ? 'app-confirm-title' : 'app-confirm-message'}
                // Asked from inside another dialog, that one's focus trap takes the
                // focus back while this one opens: give it to the button once open.
                slotProps={{ transition: { onEntered: () => confirmButton.current?.focus() } }}
            >
                {question?.title && <DialogTitle id="app-confirm-title">{question.title}</DialogTitle>}
                <DialogContent>
                    <DialogContentText id="app-confirm-message" sx={{ color: 'text.primary', whiteSpace: 'pre-line' }}>
                        {question?.message}
                    </DialogContentText>
                </DialogContent>
                <DialogActions sx={{ px: 3, pb: 2 }}>
                    <Button color="inherit" onClick={() => answer(false)}>
                        {label(question?.cancel ?? 'ra.action.cancel')}
                    </Button>
                    <Button ref={confirmButton} variant="contained" color={question?.danger ? 'error' : 'primary'} onClick={() => answer(true)} autoFocus>
                        {label(question?.confirm ?? 'ra.action.confirm')}
                    </Button>
                </DialogActions>
            </Dialog>
        </ConfirmContext.Provider>
    );
};

/** The app's confirmation dialog (ConfirmProvider, in AppLayout); the browser's box outside it. */
export const useConfirm = (): Confirm => useContext(ConfirmContext) ?? browserConfirm;
