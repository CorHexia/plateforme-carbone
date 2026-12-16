# Security

Plateforme Carbone holds farm and personal data, so it was designed around security from its first table, and it is tested. This page says how it is protected, how you can check that yourself, and how to tell us if you think something deserves even more protection.

## How it is protected

- **Access rules are in the database, not only in the app.** Row-level security is on every table and on the files. Whatever a page or a script asks for, the database answers only with what that person's role allows.
- **Two-factor authentication.** With the organization's setting on (the default), the database itself refuses a session that has not given its authenticator code: a password alone reads and changes nothing.
- **No open sign-up.** Accounts are created by the organization's administrators. A partner sees only their own projects and the documents shared with them.
- **Private files.** Documents sit in a private bucket and open through links that last from a minute to an hour.
- **Nothing from outside.** The pages talk only to their own Supabase. Their content security policy allows no other address, and they load no outside script, font or tracker.
- **A full history.** Every addition, change and deletion is recorded with its author.
- **Short sessions.** Six days at most, and 48 hours without activity (adjustable).
- **Privileged functions kept out of reach.** Functions that need elevated rights live in a schema the API does not expose, behind narrow, checked entry points.

The details are in [docs/security.md](docs/security.md) and [docs/data-and-access.md](docs/data-and-access.md).

## Tested, and you can check it yourself

More than 350 automated checks (`supabase/tests`) verify what each kind of account can and cannot read, change or delete: an administrator, a manager, an advisor, a read-only account, a partner, a visitor who is not signed in, and a session without its second factor. One command runs them all on a throwaway database, without touching any other:

```sh
./scripts/test-stack.sh
```

All the code is in this repository. Nothing is hidden: an organization's IT team can read every rule that protects its data.

## If you think something needs more security

We would like to hear it. A rule that could be tighter, a safer default, a case the checks do not cover yet, or a weakness you have found: all are welcome.

- **An idea or a question that reveals nothing sensitive**: open an issue in this repository.
- **Anything that could put someone's data at risk**: please tell us privately instead, so that it is corrected before it is widely known. In this repository, open the **Security** tab and choose **Report a vulnerability** (GitHub's name for its private form). Only the maintainers see it, and the correction is prepared with you before anything is published.

What helps us act quickly:

- the part concerned (the platform, the operator console, a table's access rules, a function, a script) and the commit or version;
- the steps to see it, and what someone could read, change or delete that they should not;
- an example if you have one, with test data only. A check added to `supabase/tests` that shows the case is the clearest message of all.

## What this covers

- the web app (`src/`) and the operator console (`console/`);
- the database: tables, access rules, functions and triggers in `supabase/migrations`;
- the scripts in `scripts/`.

Supabase, PostgreSQL and the other building blocks have their own projects and their own security teams: what concerns them goes to them. How an organization has set up its own server or Supabase project is that organization's to look after; the guides in [docs/install/](docs/install/) say how to do it safely.

## Staying protected

Improvements go into the latest version on `main`. An organization that runs the platform gets them by updating (`scripts/update.sh`), when it chooses to.

## If you test it yourself

- test on your own installation, never on someone else's. The throwaway database of `scripts/test-stack.sh` and the trial on your own computer are made for that;
- use test data only, and do not read, change or keep other people's data;
- give us reasonable time to correct what you found before you write about it publicly.
