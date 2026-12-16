import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react-swc';

// The operator console: its own site, built from this folder, with the
// platform's packages (the repository's node_modules) and some of its code
// (`@app/…` is the platform's src/: theme, sign-in steps, Supabase client).
// It reads the same .env.local as the platform: the same Supabase project.

const repo = fileURLToPath(new URL('..', import.meta.url));

/** dist/security-headers.caddy from selfhost/web/headers-console.caddy, with the Supabase project of this build in its content security policy. */
const securityHeaders = (supabaseUrl: string | undefined): Plugin => ({
    name: 'plateforme-carbone-console-security-headers',
    apply: 'build',
    generateBundle() {
        if (!supabaseUrl) throw new Error('VITE_SUPABASE_URL is not set (copy .env.example to .env.local at the repository root)');
        const { origin, host } = new URL(supabaseUrl);
        const source = readFileSync(new URL('../selfhost/web/headers-console.caddy', import.meta.url), 'utf8')
            .replaceAll('%SUPABASE_ORIGIN%', origin)
            .replaceAll('%SUPABASE_HOST%', host);
        this.emitFile({ type: 'asset', fileName: 'security-headers.caddy', source });
    },
});

export default defineConfig(({ mode }) => ({
    root: fileURLToPath(new URL('.', import.meta.url)),
    envDir: repo,
    plugins: [react(), securityHeaders(loadEnv(mode, repo, 'VITE_').VITE_SUPABASE_URL)],
    resolve: { alias: { '@app': fileURLToPath(new URL('../src', import.meta.url)) } },
    // Its own pre-bundled packages: sharing the platform's cache, two dev servers would re-bundle each other's.
    cacheDir: fileURLToPath(new URL('../node_modules/.vite-console', import.meta.url)),
    server: { port: 5190, strictPort: true, fs: { allow: [repo] } },
    preview: { port: 5191 },
    // react-admin and MUI in one file, like the platform: an internal tool, loaded once.
    build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 1600 },
}));
