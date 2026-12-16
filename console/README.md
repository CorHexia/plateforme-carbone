# Console des opérateurs

The operator console of Plateforme Carbone: a separate site, hosted on its own,
for the people who install and run the platform. The platform holds one
organization; the console is where it is set up and administered:

- **First run.** On a fresh install the console opens a setup screen: the
  one-time setup code, the first console account, the organization's name,
  its logo (optional) and the second-factor switch. It then asks for the first
  platform admin.
- **Comptes.** Create accounts. For any account: reset the authenticator of a
  lost or new phone, send a password e-mail, give a temporary password, sign it
  out everywhere, change its role, or disable or re-enable its access.
- **Organisation.** The organization's name, country and logo (shown on the
  platform's sign-in page and in its header).
- **Sécurité.** Whether sign-in asks for the authenticator's code, the
  longest session and the idle time before sign-out.
- **Journal.** Every console action. Changes to the organization and to its
  sign-in security also appear in the platform's history (`audit_log`).
- **Mises à jour.** What open tabs do when a new build is online.

Console accounts are separate from platform accounts: an operator has no role
in the organization, and a platform admin has no access to the console.
The console always asks for the authenticator's code.

```sh
pnpm console           # from the repository root: http://localhost:5190
pnpm console:build     # console/dist; on a server the web container builds and serves it (docs/install/)
```

It reads the repository's `.env.local` (same Supabase project) and imports the
platform's sign-in steps, theme and messages from `src/` as `@app/…`. The
database side is in `supabase/migrations/`: `20261126180000_operator_console.sql`,
`20261214100000_single_organization.sql` and `20261214101000_first_run_console.sql`.
First run, the setup code and a lost console access: [docs/first-run.md](../docs/first-run.md).
