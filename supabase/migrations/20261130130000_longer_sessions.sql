-- A session lasts up to 6 days, and ends after 48 hours without activity.
--
-- Since 20261126120000 a session ended 12 hours after the password step, and
-- the app signed out after 4 hours without a click or a key: everyone signed in
-- again every morning. So private.auth_settings.session_max_hours goes from 12
-- to 144 (6 days) and idle_minutes from 240 to 2880 (48 hours). Someone who works in the platform
-- during the week now signs in about once a week, and a weekend away ends the
-- session.
--
-- idle_minutes was capped at 1440, a day. Its cap becomes 10080, a week: the
-- longest session that session_max_hours allows (168 hours).
--
-- Nothing else changes. authz.session_ok() still refuses a session that was
-- signed out or reset, and one older than session_max_hours. The app reads both
-- values from my_access() (session.max_hours, session.idle_minutes), so they
-- apply without a new build; a page that is already open keeps the values it
-- loaded until it is reloaded. The operators' console (20261126180000) reads
-- the same two values, and still asks for the code at every sign-in. The second
-- factor switch (20261128210000) stays as it is.
--
-- On the Pro plan, Supabase's own settings (Authentication > Sessions) must not
-- be shorter, or they end the session first: Time-box user sessions = 144
-- hours, Inactivity timeout = 48 hours.
--
-- To change them again, for every organization at once:
--     update private.auth_settings set session_max_hours = 12, idle_minutes = 240;
--
-- Checked by supabase/tests/013_second_factor.sql.

alter table private.auth_settings drop constraint auth_settings_idle_minutes_check;
alter table private.auth_settings
    add constraint auth_settings_idle_minutes_check check (idle_minutes between 5 and 10080);

alter table private.auth_settings
    alter column session_max_hours set default 144,
    alter column idle_minutes set default 2880;

update private.auth_settings set session_max_hours = 144, idle_minutes = 2880;

comment on column private.auth_settings.session_max_hours is
    'How long a session lasts, counted from the password step: the database refuses an older one (authz.session_ok). 144 = 6 days; at most 168, a week.';
comment on column private.auth_settings.idle_minutes is
    'How long a session survives without a click, a key or a scroll: the app signs out after that (the database cannot tell idleness). 2880 = 48 hours; at most 10080, a week.';
