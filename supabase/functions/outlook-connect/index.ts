// Linking an Outlook calendar (docs/outlook-sync.md, section 8). Called by the platform and the
// console with the person's own session; every check (signed in, second factor, feature on, may
// link, operator) is the database's, through that person's token.
//
//   { action: 'start' }                    → { url }: Microsoft's sign-in page, for this person
//   { action: 'finish', code, state }      → { account_email }: Microsoft sent the person back
//   { action: 'config' }                   → { missing, redirect_uri }: for the console (operators)

import {
    asCaller,
    asService,
    authorizeUrl,
    calendarOwner,
    CORS,
    GrantRefused,
    json,
    missingSecrets,
    newAttempt,
    redeemCode,
    redirectUri,
    Refusal,
    seal,
    sha256Hex,
    workerSettings,
} from '../_shared/outlook.ts';

const start = async (request: Request) => {
    if (missingSecrets().length) throw new Refusal('OUTLOOK_NOT_CONFIGURED', 503);
    const attempt = await newAttempt();
    await asCaller(request, 'outlook_begin_link', { p_state_hash: attempt.stateHash, p_code_verifier: attempt.verifier });
    await workerSettings();
    return { url: authorizeUrl(attempt.state, attempt.challenge) };
};

const finish = async (request: Request, code: unknown, state: unknown) => {
    if (missingSecrets().length) throw new Refusal('OUTLOOK_NOT_CONFIGURED', 503);
    if (typeof code !== 'string' || typeof state !== 'string' || !code || !state.startsWith('outlook.')) throw new Refusal('OUTLOOK_STATE_INVALID', 400);
    const attempt = await asCaller<{ user_id: string; organization_id: string; code_verifier: string }>(request, 'outlook_finish_link', {
        p_state_hash: await sha256Hex(state),
    });
    let tokens;
    try {
        tokens = await redeemCode(code, attempt.code_verifier);
    } catch (error) {
        if (error instanceof GrantRefused) throw new Refusal('OUTLOOK_CONSENT_REFUSED', 400, error.message);
        throw error;
    }
    const accountEmail = await calendarOwner(tokens.access_token);
    await workerSettings();
    await asService('outlook_worker_save_link', {
        p_user_id: attempt.user_id,
        p_organization_id: attempt.organization_id,
        p_account_email: accountEmail,
        p_sealed: await seal(tokens),
    });
    return { account_email: accountEmail };
};

const config = async (request: Request) => {
    if (!(await asCaller<boolean>(request, 'is_operator'))) throw new Refusal('OPERATOR_REQUIRED', 403);
    return { missing: missingSecrets(), redirect_uri: missingSecrets().includes('APP_URL') ? null : redirectUri() };
};

Deno.serve(async (request) => {
    if (request.method === 'OPTIONS') return new Response('ok', { headers: CORS });
    if (request.method !== 'POST') return json({ error: 'METHOD' }, 405);
    try {
        const body = (await request.json().catch(() => ({}))) as { action?: string; code?: unknown; state?: unknown };
        switch (body.action) {
            case 'start':
                return json(await start(request));
            case 'finish':
                return json(await finish(request, body.code, body.state));
            case 'config':
                return json(await config(request));
            default:
                return json({ error: 'ACTION' }, 400);
        }
    } catch (error) {
        if (error instanceof Refusal) return json({ error: error.code, message: error.message }, error.status);
        console.error('outlook-connect', error);
        return json({ error: 'OUTLOOK_FAILED', message: error instanceof Error ? error.message : String(error) }, 502);
    }
});
