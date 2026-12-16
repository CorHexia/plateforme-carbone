import { useEffect, useState } from 'react';

const THRESHOLD = 150;

// The on-screen keyboard shrinks the visual viewport; bars fixed to the bottom
// would then float above it, so they hide while it is up.
export const useKeyboardOpen = () => {
    const [open, setOpen] = useState(false);
    useEffect(() => {
        const viewport = window.visualViewport;
        if (!viewport) return;
        const check = () => setOpen(window.innerHeight - viewport.height > THRESHOLD);
        viewport.addEventListener('resize', check);
        check();
        return () => viewport.removeEventListener('resize', check);
    }, []);
    return open;
};
