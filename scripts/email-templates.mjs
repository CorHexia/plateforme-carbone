// The e-mails Supabase Auth sends for the platform: an invitation (a colleague,
// or a partner's user), "forgot password", and the few others Auth can send.
//
//     node scripts/email-templates.mjs                 writes supabase/templates/ (the templates, subjects.md, subjects.env)
//     node scripts/email-templates.mjs --samples DIR   also writes filled-in examples to DIR
//
// Each file of supabase/templates is pasted as it is into the Supabase
// dashboard (Authentication → Emails), with its subject from subjects.md.
// They are Go templates: Supabase Auth fills them in when it sends.
//
// One frame for all of them. The same text is written once, and comes out
// either as a Go template (what Auth needs) or filled in with example values
// (to look at it, or to send a test): `go` and `sample` below are the two ways
// of writing a variable, a condition, a language choice.
//
// What a template knows about the person comes from the account's metadata,
// which the database keeps up to date (migration 20261130150000):
// locale, full_name, and while an invitation is open: invitation ('team' or
// 'partner'), invited_by, invited_to, invited_for.
//
// The link goes to the app's own "choose a password" page with a one-time
// token, never straight to Supabase: the token is only spent when the person
// presses the page's button, so a mail filter that opens every link to scan it
// does not use the link up (src/auth/ResetPasswordPage.tsx).

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// The platform's own colours (src/themes/palettes.ts, the default theme).
const C = {
    page: '#f3f6f1',
    card: '#ffffff',
    border: '#dbe3d8',
    forest: '#1f3b27',
    green: '#2f6b3a',
    copper: '#b8652a',
    text: '#17251b',
    muted: '#4f5f53',
    faint: '#7b8a7e',
    tint: '#eef4ec',
    onDark: '#ffffff',
    onDarkMuted: '#bcd5c0',
};
const SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const SERIF = "Georgia, 'Times New Roman', Times, serif";
const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

const escapeHtml = (value) =>
    String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

// Two ways of writing the same template -----------------------------------------------------------

/** As a Go template, for Supabase Auth. */
const go = {
    // Before anything else: the language, and the kind of invitation still open ("<nil>" when none).
    head: '{{- $en := eq (printf "%v" .Data.locale) "en" -}}{{- $kind := printf "%v" .Data.invitation -}}',
    lang: (fr, en) => `{{ if $en }}${en}{{ else }}${fr}{{ end }}`,
    has: (key, yes, no = '') => `{{ if .Data.${key} }}${yes}{{ else }}${no}{{ end }}`,
    data: (key) => `{{ .Data.${key} }}`,
    kind: ({ team, partner, other }) => `{{ if eq $kind "partner" }}${partner}{{ else if eq $kind "team" }}${team}{{ else }}${other}{{ end }}`,
    email: '{{ .Email }}',
    site: '{{ .SiteURL }}',
    code: '{{ .Token }}',
    confirmation: '{{ .ConfirmationURL }}',
    /** The app's page that spends the token when its button is pressed. */
    pageLink: (type) => `{{ .RedirectTo }}#/reset-password?token_hash={{ .TokenHash }}&amp;type=${type}`,
};

/** Filled in with example values, to look at or to send as a test. */
const sample = ({ locale = 'fr', data = {}, email, site, redirectTo }) => ({
    head: '',
    lang: (fr, en) => (locale === 'en' ? en : fr),
    has: (key, yes, no = '') => (data[key] ? yes : no),
    data: (key) => escapeHtml(data[key]),
    kind: ({ team, partner, other }) => (data.invitation === 'partner' ? partner : data.invitation === 'team' ? team : other),
    email: escapeHtml(email),
    site,
    code: '482913',
    confirmation: `${site}/#/login`,
    pageLink: (type) => `${redirectTo}#/reset-password?token_hash=EXEMPLE-0000000000000000000000000000000000000000&amp;type=${type}`,
});

// The frame ---------------------------------------------------------------------------------------

const paragraph = (html, style = '') =>
    `<p class="text" style="margin:0 0 18px;font-family:${SANS};font-size:16px;line-height:26px;color:${C.text};${style}">${html}</p>`;

const button = (href, label) => `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 22px;">
  <tr>
    <td align="center" bgcolor="${C.green}" style="background:${C.green};border-radius:12px;">
      <a class="btn" href="${href}" target="_blank" style="display:inline-block;padding:15px 30px;font-family:${SANS};font-size:16px;line-height:20px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:12px;">${label}&nbsp;&nbsp;&rarr;</a>
    </td>
  </tr>
</table>`;

const steps = (items) => `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 6px;">
${items
    .map(
        (item, at) => `  <tr>
    <td width="44" valign="top" style="padding:7px 0;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
        <td class="step" align="center" width="30" height="30" bgcolor="${C.tint}" style="width:30px;height:30px;background:${C.tint};border-radius:15px;font-family:${SANS};font-size:14px;line-height:30px;font-weight:700;color:${C.green};">${at + 1}</td>
      </tr></table>
    </td>
    <td class="text" valign="top" style="padding:9px 0 7px;font-family:${SANS};font-size:15px;line-height:24px;color:${C.text};">${item}</td>
  </tr>`,
    )
    .join('\n')}
</table>`;

const rule = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="rule" style="border-top:1px solid ${C.border};font-size:0;line-height:0;height:1px;padding:0;">&nbsp;</td></tr></table>`;

/** A quiet remark with a copper edge: what to do when the message was not expected. */
const aside = (html) => `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 0;">
  <tr>
    <td width="3" bgcolor="${C.copper}" style="background:${C.copper};border-radius:2px;font-size:0;line-height:0;">&nbsp;</td>
    <td class="muted" style="padding:2px 0 2px 14px;font-family:${SANS};font-size:14px;line-height:22px;color:${C.muted};">${html}</td>
  </tr>
</table>`;

/** The address written out, for when the button does not open. */
const fallback = (w, href) => `
<p class="muted" style="margin:22px 0 6px;font-family:${SANS};font-size:13px;line-height:20px;color:${C.muted};">${w.lang(
    'Le bouton ne s’ouvre pas ? Copiez cette adresse dans votre navigateur&nbsp;:',
    'The button does not open? Copy this address into your browser:',
)}</p>
<p class="link" style="margin:0;font-family:${MONO};font-size:12px;line-height:18px;color:${C.green};word-break:break-all;">${href}</p>`;

const frame = (w, { preheader, label, headline, body, footer }) => `${w.head}<!doctype html>
<html lang="${w.lang('fr', 'en')}" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>Plateforme Carbone</title>
<style>
  body { margin: 0; padding: 0; }
  a { color: ${C.green}; }
  @media (max-width: 620px) {
    .pad { padding-left: 24px !important; padding-right: 24px !important; }
    .headline { font-size: 25px !important; line-height: 32px !important; }
    .outer { padding: 16px 8px 24px !important; }
    .btn { padding-left: 22px !important; padding-right: 22px !important; }
  }
  @media (prefers-color-scheme: dark) {
    .page { background: #0f1711 !important; }
    .card { background: #17221a !important; border-color: #2a3b2e !important; }
    .text { color: #e8f0e9 !important; }
    .muted { color: #a9b9ad !important; }
    .faint { color: #8a9a8e !important; }
    .rule { border-color: #2a3b2e !important; }
    .step { background: #253a2b !important; color: #cfe6d4 !important; }
    .link, .link a { color: #8fd3a1 !important; }
    .code { background: #253a2b !important; color: #e8f0e9 !important; }
  }
</style>
</head>
<body class="page" style="margin:0;padding:0;background:${C.page};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:${C.page};">${preheader}</div>
<table role="presentation" class="page" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.page}" style="background:${C.page};">
  <tr>
    <td class="outer" align="center" style="padding:32px 12px 40px;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">
        <tr>
          <td class="pad" bgcolor="${C.forest}" style="background:${C.forest};background-image:linear-gradient(135deg, #16301e 0%, ${C.green} 100%);border-radius:18px 18px 0 0;padding:28px 40px 38px;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td valign="middle" style="padding-right:12px;"><img src="${w.site}/icons/icon-192.png" width="40" height="40" alt="" style="display:block;width:40px;height:40px;border:0;border-radius:10px;"></td>
                <td valign="middle" style="font-family:${SANS};">
                  <div style="font-size:16px;line-height:20px;font-weight:700;color:${C.onDark};letter-spacing:0.1px;">Plateforme Carbone</div>
                  <div style="font-size:12.5px;line-height:17px;color:${C.onDarkMuted};">${w.lang('Service de décarbonation', 'Decarbonization service')}</div>
                </td>
              </tr>
            </table>
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:34px;">
              <tr><td bgcolor="${C.copper}" style="background:${C.copper};border-radius:999px;padding:5px 12px;font-family:${SANS};font-size:11px;line-height:14px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:#ffffff;">${label}</td></tr>
            </table>
            <h1 class="headline" style="margin:14px 0 0;font-family:${SERIF};font-size:30px;line-height:38px;font-weight:400;color:${C.onDark};">${headline}</h1>
          </td>
        </tr>
        <tr>
          <td class="card pad" bgcolor="${C.card}" style="background:${C.card};border:1px solid ${C.border};border-top:0;border-radius:0 0 18px 18px;padding:34px 40px 34px;">
${body}
          </td>
        </tr>
        <tr>
          <td class="pad" style="padding:22px 40px 0;">
            <p class="faint" style="margin:0 0 6px;font-family:${SANS};font-size:12.5px;line-height:19px;color:${C.faint};">${footer}</p>
            <p class="faint" style="margin:0;font-family:${SANS};font-size:12.5px;line-height:19px;color:${C.faint};">Plateforme Carbone · ${w.lang('Service de décarbonation', 'Decarbonization service')} · ${w.lang(
                'Message automatique, merci de ne pas y répondre.',
                'Automatic message, please do not reply.',
            )}</p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>
`;

// The texts -----------------------------------------------------------------------------------------

const greeting = (w) => paragraph(w.has('full_name', w.lang(`Bonjour ${w.data('full_name')},`, `Hello ${w.data('full_name')},`), w.lang('Bonjour,', 'Hello,')));

const validity = (w) =>
    `<p class="muted" style="margin:0 0 26px;font-family:${SANS};font-size:14px;line-height:22px;color:${C.muted};">${w.lang(
        'Ce lien est personnel et reste valable 24&nbsp;heures. Passé ce délai, cliquez sur «&nbsp;Mot de passe oublié&nbsp;» sur la page de connexion pour en recevoir un nouveau.',
        'This link is yours alone and works for 24&nbsp;hours. After that, press “Forgot password” on the sign-in page to get a new one.',
    )}</p>`;

/** "Forgot password", which is also how an invitation is sent: an invited account has no password yet. */
const recovery = (w) => {
    const link = w.pageLink('recovery');
    const org = w.data('invited_to');
    const partner = w.data('invited_for');
    const by = w.data('invited_by');
    return frame(w, {
        preheader: w.kind({
            team: w.lang(`Votre accès à la Plateforme Carbone est prêt : il ne reste qu’à choisir votre mot de passe.`, `Your access to Plateforme Carbone is ready: all that is left is choosing your password.`),
            partner: w.lang(`Votre accès au portail partenaire est prêt : il ne reste qu’à choisir votre mot de passe.`, `Your access to the partner portal is ready: all that is left is choosing your password.`),
            other: w.lang('Le lien pour choisir un nouveau mot de passe, valable 24 heures.', 'The link to choose a new password, valid for 24 hours.'),
        }),
        label: w.kind({ team: 'Invitation', partner: 'Invitation', other: w.lang('Mot de passe', 'Password') }),
        headline: w.kind({
            team: w.has(
                'invited_by',
                w.lang(`${by} vous invite à rejoindre l’équipe de ${org}`, `${by} invites you to join the ${org} team`),
                w.lang(`Rejoignez l’équipe de ${org}`, `Join the ${org} team`),
            ),
            partner: w.has(
                'invited_by',
                w.lang(`${by} vous invite à suivre les projets de ${partner}`, `${by} invites you to follow ${partner}’s projects`),
                w.lang(`Suivez les projets de ${partner}`, `Follow ${partner}’s projects`),
            ),
            other: w.lang('Choisissez un nouveau mot de passe', 'Choose a new password'),
        }),
        body: [
            greeting(w),
            w.kind({
                team: paragraph(
                    w.lang(
                        `Un compte vous attend sur la Plateforme Carbone, l’outil où l’équipe suit les producteurs, leurs fermes, les bilans carbone et les pratiques de réduction. Pour y entrer, il ne vous reste qu’à choisir votre mot de passe.`,
                        `An account is waiting for you on Plateforme Carbone, where the team follows producers, their farms, carbon assessments and reduction practices. To get in, all that is left is choosing your password.`,
                    ),
                ),
                partner: paragraph(
                    w.lang(
                        `${org} vous ouvre son portail partenaire sur la Plateforme Carbone. Vous y suivez, en lecture seule, les projets auxquels ${partner} participe : les fermes inscrites, leurs pratiques de réduction, les bilans carbone et les documents partagés avec vous. Il ne vous reste qu’à choisir votre mot de passe.`,
                        `${org} is opening its partner portal to you on Plateforme Carbone. There you follow, read-only, the projects ${partner} takes part in: the enrolled farms, their reduction practices, the carbon assessments and the documents shared with you. All that is left is choosing your password.`,
                    ),
                ),
                other: paragraph(
                    w.lang(
                        `Vous avez demandé à changer le mot de passe du compte <strong>${w.email}</strong>. Le bouton ci-dessous ouvre la page où vous en choisissez un nouveau.`,
                        `You asked to change the password of the account <strong>${w.email}</strong>. The button below opens the page where you choose a new one.`,
                    ),
                ),
            }),
            button(
                link,
                w.kind({
                    team: w.lang('Choisir mon mot de passe', 'Choose my password'),
                    partner: w.lang('Choisir mon mot de passe', 'Choose my password'),
                    other: w.lang('Changer mon mot de passe', 'Change my password'),
                }),
            ),
            validity(w),
            w.kind({
                team:
                    rule +
                    steps([
                        w.lang('Choisissez votre mot de passe.', 'Choose your password.'),
                        w.lang(`Connectez-vous avec votre courriel, <strong>${w.email}</strong>.`, `Sign in with your e-mail, <strong>${w.email}</strong>.`),
                        w.lang('Retrouvez les producteurs, les fermes et les projets de l’équipe.', 'Find the team’s producers, farms and projects.'),
                    ]) +
                    rule,
                partner:
                    rule +
                    steps([
                        w.lang('Choisissez votre mot de passe.', 'Choose your password.'),
                        w.lang(`Connectez-vous avec votre courriel, <strong>${w.email}</strong>.`, `Sign in with your e-mail, <strong>${w.email}</strong>.`),
                        w.lang(`Ouvrez le portail de ${partner} : projets, fermes, bilans carbone et documents.`, `Open ${partner}’s portal: projects, farms, carbon assessments and documents.`),
                    ]) +
                    rule,
                other: aside(
                    w.lang(
                        'Vous n’avez rien demandé ? Ignorez ce message : votre mot de passe actuel reste valable, et personne n’est entré dans votre compte.',
                        'You did not ask for this? Ignore this message: your current password still works, and nobody got into your account.',
                    ),
                ),
            }),
            fallback(w, link),
        ].join('\n'),
        footer: w.kind({
            team: w.lang(
                `Vous recevez ce message parce qu’un accès à la Plateforme Carbone a été créé pour ${w.email}. Vous ne l’attendiez pas ? Ignorez-le : sans mot de passe, le compte reste fermé.`,
                `You are receiving this message because an access to Plateforme Carbone was created for ${w.email}. Not expecting it? Ignore it: without a password, the account stays closed.`,
            ),
            partner: w.lang(
                `Vous recevez ce message parce qu’un accès au portail partenaire a été créé pour ${w.email}. Vous ne l’attendiez pas ? Ignorez-le : sans mot de passe, le compte reste fermé.`,
                `You are receiving this message because an access to the partner portal was created for ${w.email}. Not expecting it? Ignore it: without a password, the account stays closed.`,
            ),
            other: w.lang(
                `Vous recevez ce message parce qu’un changement de mot de passe a été demandé pour ${w.email}.`,
                `You are receiving this message because a password change was asked for ${w.email}.`,
            ),
        }),
    });
};

/** Supabase's own "Invite user" (from its dashboard): the same welcome, without an inviter or an organization. */
const invite = (w) => {
    const link = w.pageLink('invite');
    return frame(w, {
        preheader: w.lang('Votre accès à la Plateforme Carbone est prêt : il ne reste qu’à choisir votre mot de passe.', 'Your access to Plateforme Carbone is ready: all that is left is choosing your password.'),
        label: 'Invitation',
        headline: w.lang('Bienvenue sur la Plateforme Carbone', 'Welcome to Plateforme Carbone'),
        body: [
            greeting(w),
            paragraph(
                w.lang(
                    'Un compte vous attend sur la Plateforme Carbone. Pour y entrer, il ne vous reste qu’à choisir votre mot de passe.',
                    'An account is waiting for you on Plateforme Carbone. To get in, all that is left is choosing your password.',
                ),
            ),
            button(link, w.lang('Choisir mon mot de passe', 'Choose my password')),
            validity(w),
            fallback(w, link),
        ].join('\n'),
        footer: w.lang(
            `Vous recevez ce message parce qu’un accès à la Plateforme Carbone a été créé pour ${w.email}.`,
            `You are receiving this message because an access to Plateforme Carbone was created for ${w.email}.`,
        ),
    });
};

/** The other e-mails Auth can send, in the same frame (the platform itself asks for none of them today). */
const simple = ({ label, headline, text, action, footer }) => (w) =>
    frame(w, {
        preheader: w.lang(text[0], text[1]),
        label: w.lang(label[0], label[1]),
        headline: w.lang(headline[0], headline[1]),
        body: [greeting(w), paragraph(w.lang(text[0], text[1])), button(w.confirmation, w.lang(action[0], action[1])), fallback(w, w.confirmation)].join('\n'),
        footer: w.lang(`${footer[0]} ${w.email}.`, `${footer[1]} ${w.email}.`),
    });

const magicLink = simple({
    label: ['Connexion', 'Sign-in'],
    headline: ['Votre lien de connexion', 'Your sign-in link'],
    text: ['Ce lien vous connecte à la Plateforme Carbone. Il ne sert qu’une fois.', 'This link signs you in to Plateforme Carbone. It works once.'],
    action: ['Me connecter', 'Sign in'],
    footer: ['Vous recevez ce message parce qu’un lien de connexion a été demandé pour', 'You are receiving this message because a sign-in link was asked for'],
});

const confirmation = simple({
    label: ['Confirmation', 'Confirmation'],
    headline: ['Confirmez votre adresse', 'Confirm your address'],
    text: ['Confirmez que cette adresse est bien la vôtre pour terminer la création de votre compte.', 'Confirm this address is yours to finish creating your account.'],
    action: ['Confirmer mon adresse', 'Confirm my address'],
    footer: ['Vous recevez ce message parce qu’un compte a été créé pour', 'You are receiving this message because an account was created for'],
});

const emailChange = simple({
    label: ['Courriel', 'E-mail'],
    headline: ['Confirmez votre nouvelle adresse', 'Confirm your new address'],
    text: ['Confirmez cette nouvelle adresse pour qu’elle devienne celle de votre compte.', 'Confirm this new address to make it your account’s.'],
    action: ['Confirmer la nouvelle adresse', 'Confirm the new address'],
    footer: ['Vous recevez ce message parce qu’un changement d’adresse a été demandé pour le compte', 'You are receiving this message because an address change was asked for the account'],
});

const reauthentication = (w) =>
    frame(w, {
        preheader: w.lang('Le code qui confirme que c’est bien vous.', 'The code that confirms it is you.'),
        label: w.lang('Confirmation', 'Confirmation'),
        headline: w.lang('Votre code de confirmation', 'Your confirmation code'),
        body: [
            greeting(w),
            paragraph(w.lang('Saisissez ce code dans la Plateforme Carbone pour confirmer que c’est bien vous.', 'Enter this code in Plateforme Carbone to confirm it is you.')),
            `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 22px;"><tr><td class="code" bgcolor="${C.tint}" style="background:${C.tint};border-radius:12px;padding:16px 26px;font-family:${MONO};font-size:30px;line-height:36px;font-weight:700;letter-spacing:6px;color:${C.text};">${w.code}</td></tr></table>`,
            aside(w.lang('Vous n’avez rien demandé ? Changez votre mot de passe.', 'You did not ask for this? Change your password.')),
        ].join('\n'),
        footer: w.lang(`Vous recevez ce message parce qu’une confirmation a été demandée pour ${w.email}.`, `You are receiving this message because a confirmation was asked for ${w.email}.`),
    });

// Subjects are Go templates too. No name goes in them: Supabase Auth writes a subject as it
// writes HTML, so an apostrophe in a name (O'Neil, D'Amours) would arrive as "&#39;".
// The dashboard refuses a subject of more than 255 characters, its code included. The recovery
// one holds four wordings, so it is written tight and says the shared ending once.
const SUBJECT_LIMIT = 255;
const subjects = {
    recovery:
        '{{$en := eq (printf "%v" .Data.locale) "en"}}{{if .Data.invitation}}{{if $en}}Your invitation to{{else}}Votre invitation à la{{end}}{{else}}{{if $en}}Choose a new password ·{{else}}Choisissez un nouveau mot de passe ·{{end}}{{end}} Plateforme Carbone',
    invite: '{{ if eq (printf "%v" .Data.locale) "en" }}Your access to Plateforme Carbone{{ else }}Votre accès à la Plateforme Carbone{{ end }}',
    magic_link: '{{ if eq (printf "%v" .Data.locale) "en" }}Your sign-in link · Plateforme Carbone{{ else }}Votre lien de connexion · Plateforme Carbone{{ end }}',
    confirmation: '{{ if eq (printf "%v" .Data.locale) "en" }}Confirm your address · Plateforme Carbone{{ else }}Confirmez votre adresse · Plateforme Carbone{{ end }}',
    email_change: '{{ if eq (printf "%v" .Data.locale) "en" }}Confirm your new address · Plateforme Carbone{{ else }}Confirmez votre nouvelle adresse · Plateforme Carbone{{ end }}',
    reauthentication: '{{ if eq (printf "%v" .Data.locale) "en" }}Your confirmation code · Plateforme Carbone{{ else }}Votre code de confirmation · Plateforme Carbone{{ end }}',
};

for (const [name, subject] of Object.entries(subjects)) {
    if (subject.length > SUBJECT_LIMIT) throw new Error(`The subject of ${name} is ${subject.length} characters long: Supabase accepts ${SUBJECT_LIMIT} at most.`);
}

const templates = { recovery, invite, magic_link: magicLink, confirmation, email_change: emailChange, reauthentication };

/** Where each one goes in the Supabase dashboard (Authentication → Emails → Templates), under the names shown there. */
const dashboardNames = {
    recovery: 'Reset password',
    invite: 'Invite user',
    magic_link: 'Magic link or OTP',
    confirmation: 'Confirm sign up',
    email_change: 'Change email address',
    reauthentication: 'Reauthentication',
};

// Writing them out ------------------------------------------------------------------------------------

const out = join(root, 'supabase', 'templates');
mkdirSync(out, { recursive: true });
for (const [name, template] of Object.entries(templates)) writeFileSync(join(out, `${name}.html`), template(go));
writeFileSync(
    join(out, 'subjects.md'),
    [
        '# Subjects of the e-mails',
        '',
        'Written by `scripts/email-templates.mjs`: do not edit by hand. In the Supabase dashboard (Authentication → Emails → Templates),',
        'each template takes its subject from here and its body from the file of the same name.',
        '',
        ...Object.keys(templates).flatMap((name) => [`## ${dashboardNames[name]} (\`${name}.html\`)`, '', '```', subjects[name], '```', '']),
    ].join('\n'),
);
// The same subjects as environment variables, for a self-hosted Supabase: Auth reads them from its own
// environment (selfhost/docker-compose.carbone.yml lists this file as an env_file of the auth service), and
// the bodies from the web container, by address. Single-quoted, so Docker Compose keeps `$` and `{{` as written.
writeFileSync(
    join(out, 'subjects.env'),
    [
        '# Written by scripts/email-templates.mjs: do not edit by hand.',
        '# The subjects of the e-mails, as Supabase Auth (GoTrue) reads them when self-hosted.',
        ...Object.entries(subjects).map(([name, subject]) => {
            if (subject.includes("'")) throw new Error(`The subject of ${name} holds a single quote: it cannot be written to subjects.env.`);
            return `GOTRUE_MAILER_SUBJECTS_${name.toUpperCase()}='${subject}'`;
        }),
        '',
    ].join('\n'),
);
console.log(`wrote ${Object.keys(templates).length} templates, subjects.md and subjects.env to supabase/templates`);

// Filled-in examples: each kind of message, in both languages.
const samplesAt = process.argv.indexOf('--samples');
if (samplesAt > -1) {
    const dir = process.argv[samplesAt + 1];
    mkdirSync(dir, { recursive: true });
    const site = process.env.SAMPLE_SITE ?? 'https://plateforme.example';
    const base = { email: 'marie.cote@example.com', site, redirectTo: `${site}/?reset=true` };
    const cases = {
        'invitation-equipe': [recovery, { full_name: 'Marie Côté', invitation: 'team', invited_by: 'Camille Roy', invited_to: 'Coop des Érables' }],
        'invitation-partenaire': [recovery, { full_name: 'Marie Côté', invitation: 'partner', invited_by: 'Camille Roy', invited_to: 'Coop des Érables', invited_for: 'Laiterie Boréale' }],
        'invitation-console': [recovery, { full_name: 'Marie Côté', invitation: 'team', invited_to: 'Coop des Érables' }],
        'mot-de-passe': [recovery, { full_name: 'Marie Côté' }],
        'mot-de-passe-sans-nom': [recovery, {}],
        'invite-supabase': [invite, { full_name: 'Marie Côté' }],
        'lien-de-connexion': [magicLink, { full_name: 'Marie Côté' }],
        'code': [reauthentication, { full_name: 'Marie Côté' }],
    };
    for (const [name, [template, data]] of Object.entries(cases)) {
        for (const locale of ['fr', 'en']) {
            writeFileSync(join(dir, `${name}.${locale}.html`), template(sample({ ...base, locale, data: { ...data, locale } })));
        }
    }
    console.log(`wrote ${Object.keys(cases).length * 2} examples to ${dir}`);
}
