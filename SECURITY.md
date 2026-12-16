# Security

Plateforme Carbone holds farm and personal data, and its access rules are enforced in the database. Reports of weaknesses are welcome and are handled privately.

## Reporting a vulnerability

Please do not open a public issue, discussion or pull request about a security problem.

Report it privately on GitHub: in this repository, open the **Security** tab and choose **Report a vulnerability**. Only the maintainers see the report, and the fix can be prepared with you in a private advisory before anything is published.

Please include:

- what is affected (the platform, the operator console, a table's access rules, a function, a script) and the commit or version;
- the steps to reproduce it, and what someone could read, change or delete that they should not;
- a proof of concept if you have one, using test data only. The access checks in `supabase/tests` show what each role may do: a failing check added there is the clearest report.

## What is covered

- the web app (`src/`) and the operator console (`console/`);
- the database: tables, access rules (RLS), functions and triggers in `supabase/migrations`;
- the scripts in `scripts/`.

Not covered: Supabase, PostgreSQL and the other dependencies themselves (please report to their projects), and how a given organization has set up its own server or Supabase project.

## Supported versions

Fixes go into the latest version on `main`. Organizations that run the platform themselves should keep their copy up to date.

## When testing

- test only on your own installation, never on someone else's;
- do not access, change or keep other people's data;
- give us reasonable time to fix the problem before you publish anything about it.
