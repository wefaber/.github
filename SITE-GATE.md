# Site gate (reusable workflow)

Publication gate for **every public site**. One copy of the gate lives here (`.github/workflows/site.yml` + `scripts/site-check.ts`); each site calls it from its checks workflow instead of copying a script. Future checks are added here and every site gets them on its next run.

## Call it from a site

```yaml
# .github/workflows/checks.yml (or site.yml) in the site repo
name: Checks

on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read

jobs:
  site:
    uses: wefaber/.github/.github/workflows/site.yml@main
```

Or as an extra job next to an existing checks job:

```yaml
jobs:
  check:
    # existing install + bun run check
  site:
    uses: wefaber/.github/.github/workflows/site.yml@main
```

Any repo in any org can call it because this repo is public. The job runs on GitHub-hosted `ubuntu-latest`, checks out the caller repo and `wefaber/.github`, installs, builds, runs the gate, and uploads `reports/site-check.json` as the `site-check-report` artifact with `if: always()` (so the JSON is published even when the job fails).

## Inputs (all optional)

| Input             | Default                         | What it does                                                                                                    |
| ----------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `dist`            | `dist`                          | Built site directory, relative to the repo root                                                                 |
| `origin`          | `""`                            | Expected canonical origin; empty reads `SITE_URL` from `src/seo/site.ts`, then falls back to the home canonical |
| `install-command` | `bun install --frozen-lockfile` | Command run before the build; empty skips install                                                               |
| `build-command`   | `bun run build`                 | Command that builds the site; its failure still writes a JSON report                                            |
| `bun-version`     | `1.5.0`                         | Bun version                                                                                                     |
| `runs-on`         | `ubuntu-latest`                 | Runner label                                                                                                    |
| `report-path`     | `reports/site-check.json`       | Where the JSON report is written and uploaded from                                                              |
| `gate-ref`        | `main`                          | Ref of `wefaber/.github` to check out (pin or test a gate version)                                              |

Example with a custom build command (e.g. a monorepo):

```yaml
site:
  uses: wefaber/.github/.github/workflows/site.yml@main
  with:
    dist: web/dist
    origin: https://jobs.wefaber.net
    install-command: bun install --frozen-lockfile
    build-command: bun run --cwd web build
```

## What it checks

The gate fails if anything is missing. Categories:

- **Open Graph**: required `og:*` tags on every built page; `og:image` resolves to a real PNG/JPEG/WebP in `dist/` of at least 1200×630 with ~1.91:1 ratio and matching `og:image:width/height/type`; Twitter card tags; `article:published_time` on article pages.
- **Favicon**: `rel="icon"`, `apple-touch-icon` and `rel="manifest"` links resolve to valid image files in `dist/` with real, square dimensions matching declared sizes (touch icon ≥ 180 PNG); manifest has name, `start_url` and 192×192 + 512×512 icons; **fails on the Vite template logo** (`vite.svg` referenced, left in `public/`/`dist/`, or icon content matching the Vite SVG).
- **SEO**: per page title (15–65 chars, unique), meta description (50–165 chars, unique), one absolute `https` canonical matching the route, `<html lang>`, exactly one non-empty `<h1>`, indexable robots meta, `og:url` equal to canonical, schema.org JSON-LD (`WebSite` + `Person`, plus `Blog`/`BlogPosting` where expected). `sitemap.xml` must be well-formed, list every indexable page and only real pages; `robots.txt` allows crawling and declares `<origin>/sitemap.xml`.
- **GEO/AEO**: every page has prerendered readable content in `#root` without JavaScript (≥150 chars + `<h1>`) and links `/llms.txt` as `text/plain`; `llms.txt` opens with an H1, has a `>` summary and the origin; `llms-full.txt` has an H1, ≥2 `##` sections, ≥2000 chars and the origin; `robots.txt` names and allows the main AI crawlers (`GPTBot`, `OAI-SearchBot`, `ChatGPT-User`, `ClaudeBot`, `Claude-SearchBot`, `Claude-User`, `PerplexityBot`, `Perplexity-User`, `Applebot`, `Applebot-Extended`, `CCBot`; never name `Google-Extended`, because Gemini treats it as an opt-out even with `Allow: /`); home JSON-LD has `Person` (name + `sameAs`) and `WebSite` (url + publisher).
- **House code rules**: `"strict": true` in every tsconfig project that exists; Bun only (Bun lockfile, no npm/yarn/pnpm lockfiles, no npm/npx/yarn/pnpm in package scripts or README/docs); no Vite template leftovers (`src/**/react.svg`, `public/vite.svg`, template README markers, Vite title in `index.html`); no `.map` files in `dist/` or `sourcemap: true` in the Vite config; no `console.log` or `debugger` in `src/`.
- **Workflows**: at least one `.github/workflows/*.yml` calls `.../site.yml@...`, and that workflow triggers on `pull_request` and `push` to `main` with `permissions: contents: read`; no npm/npx/yarn/pnpm commands in workflows.
- **Error pages**: a `404.html` is not treated as an indexable page. It still needs `<title>`, `lang`, one `<h1>`, favicon links and the `/llms.txt` link, but it is not required to carry canonical, Open Graph, Twitter, JSON-LD or an indexable robots meta, and it is not expected in `sitemap.xml`.
- **Build**: if the build command fails, the run still writes the JSON report with `build/succeeds` failing.

Not every existing site passes yet: the gate is the forcing function. A failing site should get the missing pieces, not a muted check.

## The JSON report

`reports/site-check.json` (uploaded as `site-check-report`):

```json
{
  "ok": false,
  "generatedAt": "2026-12-18T21:09:12.037Z",
  "origin": "https://facupresa.com",
  "dist": "dist",
  "summary": { "total": 78, "passed": 72, "failed": 6 },
  "checks": [
    {
      "id": "opengraph/image",
      "category": "opengraph",
      "status": "fail",
      "target": "/",
      "message": "og:image target not found in dist: /og.png",
      "expected": "...",
      "found": "https://facupresa.com/og.png"
    }
  ],
  "failures": [
    {
      "id": "opengraph/image",
      "category": "opengraph",
      "status": "fail",
      "target": "/",
      "message": "og:image target not found in dist: /og.png",
      "expected": "...",
      "found": "https://facupresa.com/og.png"
    }
  ]
}
```

`failures` mirrors every failed entry of `checks`. Exit code is `0` only when every check passes, `1` when any fails, `2` on bad CLI arguments.

## Run it locally

From a site repo, export the gate next to it (or run it straight from this repo with `--root`):

```sh
bun /path/to/wefaber-.github/scripts/site-check.ts --root . --build
bun /path/to/wefaber-.github/scripts/site-check.ts --root . --origin https://facupresa.com --json
bun /path/to/wefaber-.github/scripts/site-check.ts --root . --only seo,geo
```

## Add future checks

Add a module under `scripts/site-check/checks/`, call it from `scripts/site-check/index.ts` under a category in `scripts/site-check/types.ts`, add fixture tests in `scripts/site-check/site-check.test.ts`, and document the rule above. Sites get it automatically; nothing is copied into site repos. The `project` scaffold consumes the same reusable workflows when it emits a new repo's `.github/workflows`.

## Develop this repo

```sh
bun install
bun run format
bun run typecheck
bun run test
```
