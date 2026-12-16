# One organization, first run and the console

## One organization

The platform serves one organization. `organization_id` stays in every table as an
internal key, but the database refuses a second organization: the trigger
`organizations_one` (`supabase/migrations/20261214100000_single_organization.sql`) answers
`ONE_ORGANIZATION` (23505). It takes an advisory lock, so two inserts at the same moment
cannot both pass.

What went with it:

- the console's list of organizations and its "new organization" form, and the functions
  `operator_organizations`, `operator_create_organization` and the old
  `operator_update_organization(uuid, …)`;
- the `organization` parameter of `operator_add_member`, `operator_update_member`,
  `operator_accounts` and `operator_log`;
- `supabase/seed/organization.sql` and `supabase/seed/operator.sql`: the console's setup
  screen replaces them.

The platform's admins can no longer rename the organization or change its country: that is
done in the console (Organisation). They still set the organization's own settings, such as
document sharing.

## First run

1. Apply the migrations. On a database without an organization, the last migration
   (`20261214101000_first_run_console.sql`) makes a **one-time setup code** and turns the
   second factor on.
2. Read the code as the database owner (psql, or the SQL editor of Supabase Studio):

   ```sql
   select code from private.setup;
   ```

   It is 20 characters in groups of 4 (Crockford base 32, 100 bits), for example
   `7QK2-M9XD-…`. Case, dashes and spaces do not matter when typing it; I, L and O are read
   as 1, 1 and 0.
3. Open the console. With nothing set up, it shows the setup screen: the code, the first
   console account (e-mail, name, password of at least 12 characters), the organization's
   name and country, its logo (optional) and the switch "Code à deux facteurs" (on by
   default).
4. The console signs in with that account and asks to set up its authenticator (the console
   always asks for the code, whatever the switch says).
5. The console then asks for the **first platform admin**: console accounts and platform
   accounts stay separate (`20261130140000`), so the person who installs is not a member of
   the organization. The admin gets an e-mail to choose their password, or a temporary
   password.

The setup is one transaction: the account, the organization, the logo, the switch, the
code spent and the journal entry (`setup.completed`) all happen together, or nothing does.
Once an organization exists, `setup_platform` answers `ALREADY_SET_UP`.

A wrong code answers `SETUP_CODE_INVALID`. A new code, if the first one is lost (only before
the setup; it replaces the old one):

```sql
select private.new_setup_code();
```

Until the setup is done, the platform's sign-in page says the platform is not set up yet and
to open the console. With `VITE_CONSOLE_URL` set (`.env.example`), it also shows a button to
open it.

## What anyone can read before signing in

Two functions are callable without an account, the only exceptions in
`supabase/tests/000_catalog_safety.sql`, which lists them by name:

| Function | Gives | Why |
|---|---|---|
| `platform_identity()` | `{configured, name, logo}`, nothing else | the sign-in page and the header show the organization's name and logo |
| `setup_platform(...)` | the setup | the first account does not exist yet; the setup code is the gate |

`supabase/tests/033_single_organization.sql` checks that an anonymous visitor gets these
three keys and is refused everything else it tries.

## The logo

Kept in the database (`private.organization_logo`), not in the files bucket, since the
sign-in page needs it before anyone signs in. PNG, JPEG or WebP only (read from the file's
first bytes, not its name), at most 200 KB; never SVG. The console shrinks the image to 512
px on its longest side before sending it. `platform_identity()` gives it as a `data:` URL.
The history (`audit_log`, table `organization_logo`) records the type, size and SHA-256
of the image, never the image itself.

## Sign-in security

Console → Sécurité changes `private.auth_settings`:

| Setting | Bounds |
|---|---|
| second factor required | on or off |
| longest session | 1 to 168 hours |
| idle time before sign-out | 5 to 10,080 minutes, and not longer than the session |

Each change is written to the console's journal (`settings.updated`, with before and after)
and to the organization's history (`audit_log`, table `auth_settings`).

## Lost console access

Another operator can reset the authenticator or send a password e-mail from the console
(Comptes). If no operator can sign in, as the database owner:

```sql
-- A lost phone: the next sign-in asks to set up a new authenticator.
delete from auth.mfa_factors where user_id = (select id from auth.users where email = 'operator@example.com');

-- A lost password.
update auth.users set encrypted_password = extensions.crypt('a new long password', extensions.gen_salt('bf', 10))
where email = 'operator@example.com';
```

A second console account: create the user (Supabase Studio → Authentication → Add user),
then:

```sql
insert into private.operators (user_id) select id from auth.users where email = 'second.operator@example.com';
```

The account must not be a member of the organization (`OPERATOR_ACCOUNT`).

## Tests

- `033_single_organization.sql`: the guard, `platform_identity`, what an anonymous visitor
  can do, the removed functions.
- `034_first_run_console.sql`: the setup code, every refusal of the setup, a full setup (on
  a fresh database only), then the console's organization, logo and security settings.

Every SQL test file builds its own organizations, so each starts with:

```sql
begin;
set local plateforme.allow_extra_organizations = on;
```

The tests that use the console's functions also set `plateforme.test_organization` to their
own organization, so they run on an installed database without touching its organization.
Both settings can only be set by an SQL session; requests through the API cannot set them.
