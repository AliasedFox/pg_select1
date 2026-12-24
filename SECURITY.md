# Security

pg_select1 holds credentials for production databases, so we take reports of security
problems in it seriously and thank whoever sends one.

## Reporting a vulnerability

Please don't open a public issue. Email **select1@aliasedfox.com** with what you found, how to
reproduce it, the version or commit, and what someone could do with it. We'll answer within 3
working days, keep you posted while we fix it, and credit you when the fix is out unless you'd
rather we didn't.

Please give us 90 days, or until a fix is out if that's sooner, before you disclose it publicly.

## What's in scope

Anything that gets around what pg_select1 promises, for example:

- reading a database's password or connection string, from the browser, the API, logs or
  pg_select1's tables,
- writing to a database that isn't marked writable, or escaping a query's `READ ONLY`
  transaction, `statement_timeout` or row cap,
- the `select1_query` role reading pg_select1's own tables or a foreign server's user mapping,
- seeing or changing what your role or a query's scope shouldn't let you, or signing in as
  someone else,
- cross-site scripting, request forgery or injection in the web app, the API or its MCP server.

Problems in how a copy is run, such as a weak `PG_SELECT1_SECRET_KEY`, pg_select1 served over
plain HTTP on a network, or a database user with more rights than it needs, are the operator's
to fix, but tell us if pg_select1 makes them easy to get wrong.

## Supported versions

pg_select1 is in early development: only the latest release is supported. Fixes go to `main`, then
out in a new release, listed in the [changelog](CHANGELOG.md).
