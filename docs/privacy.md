# Privacy and data

What pg_select1 keeps about the people who use it, where it sends anything, and what that
means for whoever runs it. It's written for the people who run pg_select1 and need to know
what it does with personal data, for example to add it to their GDPR record of processing.

pg_select1 is software you run yourself. Its makers, AliasedFox, never receive anything from
your copy of it: no telemetry, no usage statistics, no update checks, no crash reports. Whoever
runs a copy is the controller of the personal data in it, in GDPR's terms; AliasedFox is
neither its controller nor its processor.

## What it keeps

Everything is in pg_select1's own Postgres database, on your server, in these tables:

| Table                                    | What's in it                                                                                                                                                                             | How long                                                                                                |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `users`                                  | Each person's name, email and role, the theme they picked, and when they last looked at the activity page (for the bell's count of what's new). The web app doesn't show or set `image`. | Until an admin deletes them.                                                                            |
| `accounts`                               | Each person's password, as a hash (scrypt), never in plain text.                                                                                                                         | Until their user is deleted.                                                                            |
| `sessions`                               | One per signed-in browser: a token, when it expires, and the IP address and user agent it signed in from.                                                                                | Until it signs out or expires, 7 days after it's last used, then a nightly job deletes it.              |
| `verifications`                          | Set-password links, as a hash of their token, and the user each is for.                                                                                                                  | Until used or replaced, or 7 days, then the nightly job deletes it.                                     |
| `databases`                              | The databases people explore: host, port, database name, user name, and the password encrypted (AES-GCM, with `PG_SELECT1_SECRET_KEY`).                                                  | Until an admin deletes it.                                                                              |
| `saved_queries`, `dashboards`, `folders` | What people save, with who owns it. SQL can contain personal data if someone writes it in, for example `where email = '...'`.                                                            | Until deleted. A user's private ones go with them; their shared ones stay, with no owner.               |
| `saved_query_revisions`                  | Each saved query's history: every SQL, name, description and sharing it had, who changed it and when.                                                                                    | As long as its query. Someone's changes to a shared query stay when they're deleted, with no one named. |
| `alerts`                                 | Alerts on saved queries, with who owns them, how their last run went and its error, if any.                                                                                              | Until deleted. A user's private ones go with them; their shared ones stay, with no owner.               |
| `alert_events`                           | Each time an alert triggered, resolved or failed: how many rows its query returned, or Postgres's error, which can quote a value from the query.                                         | As long as its alert.                                                                                   |
| `fdw_builds`                             | A log of when each database's foreign tables were built, by database name.                                                                                                               | 90 days.                                                                                                |

With fdw queries on, the `pg_select1_fdw` database beside it also holds each database's user
name and password, in plain text, in its postgres_fdw user mapping, since that's how
postgres_fdw connects. The `select1_query` role that fdw queries run as can't read it, but
anyone with superuser on that Postgres server can.

Query results aren't stored. pg_select1 sends them to the browser that ran the query and keeps
nothing of them, except each database's list of tables and columns, which it keeps in memory to
help write SQL, and, for an alert's query, how many rows it returned.

The server doesn't log requests. It logs errors it didn't expect to standard error, with what
Postgres or the code said about them, and Better Auth logs failed sign-ins as warnings, without
the email they were for.

Deleting a user deletes their sessions, their password, their set-password links and their
private queries, dashboards, folders and alerts, with those queries' history and those alerts'
events, and signs them out everywhere.

## In the browser

- **One cookie**, Better Auth's session cookie (`better-auth.session_token`, or
  `__Secure-better-auth.session_token` over HTTPS). It's what keeps someone signed in, so it's
  strictly necessary, and needs no consent under the ePrivacy Directive: pg_select1 shows no
  cookie banner, and doesn't need one.
- **localStorage**, for the theme someone picked and which folders they left open: settings
  they chose, which need no consent either.
- **Nothing from anywhere else.** The web app is served by pg_select1 itself, fonts included
  (Geist, self-hosted with Fontsource rather than from Google Fonts), with no analytics,
  trackers, CDNs or embeds. The only links out are to pg_select1's repository and AliasedFox's
  site, on its resource pages.

## What it connects to

- **pg_select1's own Postgres database**, and the `pg_select1_fdw` database beside it when fdw
  queries are on.
- **The databases you add**, with the credentials you give it, to run queries on them.
- **Alerts' channels**, once alerts are in: the Slack and webhook URLs you set up, which are
  sent the alert's name and what its query found. Whatever that includes leaves your network
  for Slack or wherever the webhook points, so keep personal data out of alert queries'
  results unless that's where it's meant to go.

Nothing else. pg_select1 sends no email: set-password links are handed to people by whoever
made them.

## What's yours to do

As the one running pg_select1, you decide, and are responsible for:

- telling the people who use it what's kept about them (the table above has it),
- who can sign in, and deleting people who leave, on the Users page,
- what the databases you connect to hold, and who can query them: databases are read-only
  unless an admin marks one writable, and non-admins see only those an admin makes visible,
- keeping `PG_SELECT1_SECRET_KEY` secret and pg_select1's database backed up and private,
- serving pg_select1 over HTTPS when it isn't on your own machine.

Security problems in pg_select1 itself go to [SECURITY.md](../SECURITY.md).
