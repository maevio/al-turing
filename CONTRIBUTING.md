# Contributing

Thank you for your interest in al:turing.

## Issues welcome

Bug reports, ideas and questions are very welcome as GitHub issues. A good bug report contains:

- the version (bottom of the window, or *Settings → About*) and the operating system,
- what you did, what you expected and what happened instead,
- whether the problem survives a restart, and a screenshot if the interface is involved.

Never attach a real workspace, a vault file or backups: they contain your personal data. Describe the content instead
or build a small example workspace.

## Pull requests

Pull requests are welcome. al:turing is licensed under the GNU General Public License, version 3 only
([LICENSE](LICENSE)).

- **Contributor License Agreement:** a pull request can be merged once its author has agreed to the
  [Contributor License Agreement](CLA.md), by ticking the box in the pull request template. Contributors keep the
  copyright of their work and grant maevio a license to it, which includes the right to license the project under other
  terms in the future. The agreement is still a draft under legal review; pull requests are merged once the reviewed
  version is in place.
- **Larger changes:** open an issue first, so that the approach is agreed on before the work starts.
- **Conventions:** the developer guide [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) describes the module boundaries, the
  data-safety rules, the test requirements for every change to the storage path, and the dependency and license policy.
  `npm run lint` and `npm run test:all` must pass; changes to the interface also need `npm run e2e:web`.
- **Commits:** Conventional Commits in English, for example `fix(editor): keep the selection after undo`.
- **Name and logo:** forks and modified versions need a name and a logo of their own; see [TRADEMARKS.md](TRADEMARKS.md).

## Security

Please do not open public issues for security problems. See [SECURITY.md](SECURITY.md).
