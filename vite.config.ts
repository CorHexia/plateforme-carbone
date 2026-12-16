import { readFileSync } from 'node:fs';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react-swc';

/**
 * Writes dist/security-headers.caddy (the security headers of the platform's
 * site, imported by the web container's Caddyfile) from
 * selfhost/web/headers-platform.caddy, with the Supabase project this build
 * talks to filled into its content security policy, so the policy always names
 * that project and no other. The build fails without VITE_SUPABASE_URL.
 */
const securityHeaders = (supabaseUrl: string | undefined): Plugin => ({
    name: 'plateforme-carbone-security-headers',
    apply: 'build',
    generateBundle() {
        if (!supabaseUrl) throw new Error('VITE_SUPABASE_URL is not set (copy .env.example to .env.local)');
        const { origin, host } = new URL(supabaseUrl);
        const source = readFileSync(new URL('./selfhost/web/headers-platform.caddy', import.meta.url), 'utf8')
            .replaceAll('%SUPABASE_ORIGIN%', origin)
            .replaceAll('%SUPABASE_HOST%', host);
        this.emitFile({ type: 'asset', fileName: 'security-headers.caddy', source });
    },
});

/**
 * The libraries the app needs from its first screen (React, MUI, react-admin,
 * Supabase…) go in one file of their own. It stays the same from one
 * deployment to the next as long as the libraries do, and as long as the app
 * uses no piece of them it did not use before: a browser that already has it
 * then keeps it (selfhost/web/Caddyfile lets it, for a year) and fetches only the
 * app's own code, which is the small part. A library only one page uses (the
 * calendar, the iPhone photo converter…) stays with that page and still
 * loads on demand.
 */
export const vendorChunk = () => {
    let firstScreen: Set<string> | undefined;
    return (id: string, { getModuleIds, getModuleInfo }: { getModuleIds: () => IterableIterator<string>; getModuleInfo: (id: string) => { isEntry: boolean; importedIds: readonly string[] } | null }) => {
        if (!firstScreen) {
            // Everything reached from the entry without waiting for a page to be opened.
            firstScreen = new Set();
            const queue = [...getModuleIds()].filter((moduleId) => getModuleInfo(moduleId)?.isEntry);
            for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
                if (firstScreen.has(next)) continue;
                firstScreen.add(next);
                queue.push(...(getModuleInfo(next)?.importedIds ?? []));
            }
        }
        // The helpers the libraries share must sit with them, or the libraries' file would need the app's.
        return firstScreen.has(id) && (id.includes('/node_modules/') || id.includes('commonjsHelpers')) ? 'vendor' : undefined;
    };
};

export default defineConfig(({ mode }) => ({
    plugins: [react(), securityHeaders(loadEnv(mode, process.cwd(), 'VITE_').VITE_SUPABASE_URL)],
    server: { port: 5180 },
    build: { rollupOptions: { output: { manualChunks: vendorChunk() } } },
}));
