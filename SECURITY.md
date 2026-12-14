# Security policy

node-guard decides whether a process may start. A vulnerability is a Node.js version or environment
that the configured range or checks should refuse and that starts, a range string that the parser
reads differently from npm, or an environment report that prints a value it should not (an
environment variable, a path with a secret).

## Reporting

Please report vulnerabilities privately through GitHub: the **Security** tab of this repository,
**Report a vulnerability** (a private security advisory). Do not open a public issue or pull request
for a version or environment that starts although it should be refused.

A useful report says which version, the range or options, the Node version and platform, and what
node-guard reported. For the parser, the range string next to what `semver` answers is enough.

## What to expect

- An acknowledgement within 7 days.
- A fix, or an explanation of why the behaviour is intended, within 30 days of the acknowledgement;
  a limit the README documents is not a vulnerability unless the report shows the documentation is
  wrong.
- A release with a CHANGELOG entry that credits the reporter, unless they ask not to be named, and a
  published advisory once the fixed version is on npm.

## Supported versions

Only the latest release on npm gets fixes. The package is pre-1.0, so a fix may come in a minor
version that changes the API; such a version has a **Migration** section in the CHANGELOG.
