# wefaber/.github

Org profile ([`profile/README.md`](profile/README.md)) and the **house reusable workflows**. Repos call these
workflows instead of copying CI steps or writing standalone `checks.yml` / `format.yml` files. It is a public repo,
so any repo in any org can call them.

## Reusable workflows

| Workflow                         | What it does                                                                                   | Who calls it                                    |
| -------------------------------- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `.github/workflows/ci.yml`       | Checks gate: `bun install --frozen-lockfile` + `bun run check` (typecheck, lint, format, test) | every repo, from `.github/workflows/checks.yml` |
| `.github/workflows/security.yml` | Opengrep SAST + secret scan                                                                    | repos that opt into the security scan           |
| `security-rules/`                | House Opengrep rules, run by `security.yml` and tested by `rules.yml`                          | every caller of `security.yml`                  |
| `.github/workflows/site.yml`     | Publication gate for public sites (OG, favicon, SEO, GEO/AEO, house rules, workflow wiring)    | every public site, as an extra job              |

`ci.yml` also runs on this repo's own `pull_request` and `push` to `main`, so the house gate tests itself.

## Wire a repo

`.github/workflows/checks.yml` is the only checks workflow a repo needs:

```yaml
name: Checks

on:
  pull_request:
  push:

permissions:
  contents: read

jobs:
  check:
    uses: wefaber/.github/.github/workflows/ci.yml@main
```

No `branches:` filter under `push`: checks run on every pushed branch (main, dev, feature branches) and every pull
request. Optional inputs: `bun-version` (`1.5.0`), `runs-on` (`ubuntu-latest`), `check-command` (`bun run check`). A public
site adds the site gate job in the same file:

```yaml
site:
  uses: wefaber/.github/.github/workflows/site.yml@main
```

A service that wants the Opengrep scan adds:

```yaml
security:
  uses: wefaber/.github/.github/workflows/security.yml@main
```

`bun run check` already runs `format:check`, so there is no separate `format.yml`. Delete it when migrating a repo.
Site gate inputs, checks and the JSON report are documented in [`SITE-GATE.md`](SITE-GATE.md).

## Develop this repo

```sh
bun install
bun run format
bun run check
```
