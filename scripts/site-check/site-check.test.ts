import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { REQUIRED_AI_CRAWLERS } from './checks/geo'
import { buildFailureReport, formatReport, runSiteCheck } from './index'
import { sniffImage } from './images'
import { isPathAllowed, parseRobots } from './robots'

const ORIGIN = 'https://example.com'
const DESCRIPTION =
  'Example is a test fixture site used to verify the publication checks in this repository.'
const ROOT_TEXT =
  'This fixture page carries enough readable text for crawlers that never execute JavaScript. '.repeat(
    5,
  )
const created: string[] = []

afterEach(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function png(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33)
  bytes.set(
    [
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44,
      0x52,
    ],
    0,
  )
  const view = new DataView(bytes.buffer)
  view.setUint32(16, width, false)
  view.setUint32(20, height, false)
  return bytes
}

function write(root: string, relPath: string, data: string | Uint8Array): void {
  const file = join(root, relPath)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, data)
}

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'site-check-'))
  created.push(root)
  return root
}

function validHtml(iconHref = '/favicon-48.png'): string {
  const title = 'Example Fixture Site — Publication Checks'
  const graph = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        url: `${ORIGIN}/`,
        name: 'Example',
        publisher: { '@id': `${ORIGIN}/#person` },
      },
      { '@type': 'Person', name: 'Example', sameAs: ['https://github.com/example'] },
    ],
  }
  return `<!doctype html>
<html lang="en">
  <head>
    <title>${title}</title>
    <meta name="description" content="${DESCRIPTION}" />
    <link rel="canonical" href="${ORIGIN}/" />
    <meta name="robots" content="index,follow" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Example Site" />
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${DESCRIPTION}" />
    <meta property="og:url" content="${ORIGIN}/" />
    <meta property="og:image" content="${ORIGIN}/og.png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:type" content="image/png" />
    <meta property="og:image:alt" content="Example card" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${title}" />
    <meta name="twitter:description" content="${DESCRIPTION}" />
    <meta name="twitter:image" content="${ORIGIN}/og.png" />
    <link rel="icon" type="image/png" sizes="48x48" href="${iconHref}" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <link rel="manifest" href="/site.webmanifest" />
    <link rel="alternate" type="text/plain" href="/llms.txt" title="llms.txt" />
    <script type="application/ld+json">${JSON.stringify(graph)}</script>
  </head>
  <body>
    <div id="root"><main><h1>Example</h1><p>${ROOT_TEXT}</p></main></div>
    <script type="module" src="/assets/app.js"></script>
  </body>
</html>
`
}

function validRobots(): string {
  const groups = ['*', ...REQUIRED_AI_CRAWLERS].map((agent) => `User-agent: ${agent}\nAllow: /`)
  return `${groups.join('\n\n')}\n\nSitemap: ${ORIGIN}/sitemap.xml\n`
}

function validLlmsTxt(): string {
  return `# Example\n\n> Example is a test fixture site used to verify the publication checks in this repository.\n\nCanonical: ${ORIGIN}/\n\n${'Extra summary line for length. '.repeat(6)}\n`
}

function validLlmsFull(): string {
  return `# Example — full content\n\n> Summary\n\nSource: ${ORIGIN}/\n\n## One\n\n${'Body text. '.repeat(220)}\n\n## Two\n\nMore body text.\n`
}

function makeFixture(): string {
  const root = tempRoot()
  write(root, 'src/seo/site.ts', `export const SITE_URL = '${ORIGIN}'\n`)
  write(root, 'dist/index.html', validHtml())
  write(root, 'dist/og.png', png(1200, 630))
  write(root, 'dist/favicon-48.png', png(48, 48))
  write(root, 'dist/icon-192.png', png(192, 192))
  write(root, 'dist/icon-512.png', png(512, 512))
  write(root, 'dist/apple-touch-icon.png', png(180, 180))
  write(
    root,
    'dist/site.webmanifest',
    JSON.stringify({
      name: 'Example Site',
      short_name: 'Example',
      start_url: '/',
      icons: [
        { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      ],
    }),
  )
  write(
    root,
    'dist/sitemap.xml',
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${ORIGIN}/</loc></url>\n</urlset>\n`,
  )
  write(root, 'dist/robots.txt', validRobots())
  write(root, 'dist/llms.txt', validLlmsTxt())
  write(root, 'dist/llms-full.txt', validLlmsFull())
  return root
}

describe('site check', () => {
  test('valid fixture passes opengraph, favicon, seo and geo', () => {
    const root = makeFixture()
    const report = runSiteCheck({
      root,
      only: ['opengraph', 'favicon', 'seo', 'geo'],
      now: new Date('2026-01-01T00:00:00.000Z'),
    })
    expect(report.failures).toEqual([])
    expect(report.ok).toBe(true)
    expect(report.origin).toBe(ORIGIN)
    expect(report.generatedAt).toBe('2026-01-01T00:00:00.000Z')
    expect(report.summary.failed).toBe(0)
    expect(report.summary.total).toBeGreaterThan(20)
  })

  test('a 404 page without OG, canonical or JSON-LD does not fail the gate', () => {
    const root = makeFixture()
    const html = `<!doctype html><html lang="en"><head>
      <title>Page not found — Example Site</title>
      <link rel="icon" href="/favicon-48.png" />
      <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
      <link rel="manifest" href="/site.webmanifest" />
      <link rel="alternate" type="text/plain" href="/llms.txt" />
    </head><body><div id="root"><main><h1>Page not found</h1><p>Go back home.</p></main></div></body></html>`
    write(root, 'dist/404.html', html)
    const report = runSiteCheck({ root, only: ['opengraph', 'favicon', 'seo', 'geo'] })
    expect(report.failures).toEqual([])
    expect(report.ok).toBe(true)
  })

  test('missing OG image fails and is listed in the JSON failures', () => {
    const root = makeFixture()
    unlinkSync(join(root, 'dist/og.png'))
    const report = runSiteCheck({ root, only: ['opengraph'] })
    expect(report.ok).toBe(false)
    const failure = report.failures.find((item) => item.id === 'opengraph/image')
    expect(failure?.status).toBe('fail')
    expect(failure?.target).toBe('/')
    expect(failure?.message).toContain('not found in dist')
    const roundTrip = JSON.parse(JSON.stringify(report)) as typeof report
    expect(roundTrip.failures.some((item) => item.id === 'opengraph/image')).toBe(true)
  })

  test('the Vite default favicon fails the check', () => {
    const root = makeFixture()
    write(root, 'dist/index.html', validHtml('/vite.svg'))
    write(
      root,
      'dist/vite.svg',
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 410 404"></svg>',
    )
    write(root, 'public/vite.svg', '<svg xmlns="http://www.w3.org/2000/svg"></svg>')
    write(root, 'index.html', '<link rel="icon" href="/vite.svg" />')
    const report = runSiteCheck({ root, only: ['favicon'] })
    expect(report.ok).toBe(false)
    const failure = report.failures.find((item) => item.id === 'favicon/not-vite')
    expect(failure).toBeDefined()
    expect(failure?.message).toContain('vite.svg')
  })

  test('SEO and GEO gaps show up as individual failures', () => {
    const root = makeFixture()
    write(
      root,
      'dist/index.html',
      validHtml().replace(`<meta name="description" content="${DESCRIPTION}" />`, ''),
    )
    write(
      root,
      'dist/robots.txt',
      `User-agent: *\nAllow: /\n\nUser-agent: GPTBot\nDisallow: /\n\nSitemap: ${ORIGIN}/sitemap.xml\n`,
    )
    unlinkSync(join(root, 'dist/llms.txt'))
    const report = runSiteCheck({ root, only: ['seo', 'geo'] })
    const ids = report.failures.map((item) => item.id)
    expect(ids).toContain('seo/description')
    expect(ids).toContain('geo/ai-crawlers')
    expect(ids).toContain('geo/llms-txt')
    expect(report.failures.find((item) => item.id === 'geo/ai-crawlers')?.message).toContain(
      'GPTBot',
    )
  })

  test('missing dist reports a build failure', () => {
    const root = tempRoot()
    const report = runSiteCheck({ root })
    expect(report.ok).toBe(false)
    expect(report.failures[0].id).toBe('build/dist')
    expect(report.failures[0].category).toBe('build')
  })

  test('build failure report is valid JSON with a build failure', () => {
    const report = buildFailureReport('build command failed (bun run build) with exit code 1', {
      now: new Date('2026-01-01T00:00:00.000Z'),
    })
    expect(report.ok).toBe(false)
    expect(report.failures[0].id).toBe('build/succeeds')
    expect(JSON.parse(JSON.stringify(report)).failures).toHaveLength(1)
    expect(formatReport(report)).toContain('FAIL [build] build/succeeds')
  })

  test('workflows must call the shared site gate on PRs and main', () => {
    const root = tempRoot()
    write(root, 'dist/index.html', '<html></html>')
    const gate = `name: Site gate
on:
  pull_request:
  push:
    branches: [main]
permissions:
  contents: read
jobs:
  site:
    uses: wefaber/.github/.github/workflows/site.yml@main
`
    write(root, '.github/workflows/site.yml', gate)
    const ok = runSiteCheck({ root, only: ['workflows'] })
    expect(ok.failures).toEqual([])
    expect(ok.ok).toBe(true)

    write(
      root,
      '.github/workflows/site.yml',
      gate.replace('  pull_request:\n', '').replace('site.yml@main', 'site.yml@main\n      # noop'),
    )
    const before = runSiteCheck({ root, only: ['workflows'] })
    expect(before.failures.map((item) => item.id)).toContain('workflows/site-gate-triggers')

    write(root, '.github/workflows/site.yml', 'name: Empty\non: [push]\n')
    const missing = runSiteCheck({ root, only: ['workflows'] })
    expect(missing.failures.map((item) => item.id)).toContain('workflows/site-gate-called')
  })
})

describe('house checks', () => {
  test('clean minimal repo passes and template leftovers fail', () => {
    const root = tempRoot()
    write(root, 'src/seo/site.ts', `export const SITE_URL = '${ORIGIN}'\n`)
    write(root, 'dist/index.html', '<html lang="en"><body><div id="root"></div></body></html>')
    write(
      root,
      'package.json',
      JSON.stringify({ name: 'example', scripts: { build: 'bun run x' } }),
    )
    write(root, 'bun.lock', '')
    write(root, 'tsconfig.app.json', '{ "compilerOptions": { "strict": true } }')
    write(root, 'README.md', '# Example\n\nReal project README.\n')
    write(root, 'index.html', '<!doctype html><html><body></body></html>')
    const clean = runSiteCheck({ root, only: ['house'] })
    expect(clean.failures).toEqual([])
    expect(clean.ok).toBe(true)

    write(root, 'src/assets/react.svg', '<svg xmlns="http://www.w3.org/2000/svg"></svg>')
    write(root, 'package.json', JSON.stringify({ name: 'example', scripts: { dev: 'npm run x' } }))
    write(
      root,
      'README.md',
      'This template provides a minimal setup to get React working in Vite\n\nRun npm install\n',
    )
    write(root, 'src/main.ts', 'console.log("debug")\n')
    const dirty = runSiteCheck({ root, only: ['house'] })
    const ids = dirty.failures.map((item) => item.id)
    expect(ids).toContain('house/no-vite-boilerplate')
    expect(ids).toContain('house/bun-only-scripts')
    expect(ids).toContain('house/bun-only-docs')
    expect(ids).toContain('house/no-console-log')
  })
})

describe('parsers', () => {
  test('robots.txt: specific agent beats wildcard, allow wins ties', () => {
    const file = parseRobots('User-agent: *\nAllow: /\n\nUser-agent: GPTBot\nDisallow: /\n')
    expect(isPathAllowed(file, '*', '/')).toBe(true)
    expect(isPathAllowed(file, 'GPTBot', '/')).toBe(false)
    expect(isPathAllowed(file, 'ClaudeBot', '/')).toBe(true)
  })

  test('sniffImage reads PNG dimensions and rejects junk', () => {
    expect(sniffImage(png(1200, 630))).toEqual({
      format: 'png',
      mime: 'image/png',
      width: 1200,
      height: 630,
    })
    expect(sniffImage(new Uint8Array([1, 2, 3, 4]))).toBeNull()
  })
})
