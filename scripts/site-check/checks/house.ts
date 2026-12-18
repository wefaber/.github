import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { listFiles, type SiteContext } from '../context'
import { isRecord } from '../types'

const TS_CONFIGS = [
  'tsconfig.app.json',
  'tsconfig.node.json',
  'admin/tsconfig.json',
  'server/tsconfig.json',
]
const LOCKFILES = ['bun.lock', 'bun.lockb']
const FOREIGN_LOCKFILES = [
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'pnpm-lock.yaml',
]
const PACKAGE_FILES = ['package.json', 'admin/package.json', 'server/package.json']
const FOREIGN_TOOL = /\b(npm|npx|yarn|pnpm)\b/i
const VITE_README_MARKERS = [
  'This template provides a minimal setup to get React working in Vite',
  'Currently, two official plugins are available',
]

function readIfExists(file: string): string | null {
  return existsSync(file) ? readFileSync(file, 'utf8') : null
}

function readPackage(ctx: SiteContext, relPath: string): Record<string, unknown> | null {
  const text = readIfExists(join(ctx.root, relPath))
  if (text === null) return null
  try {
    const parsed: unknown = JSON.parse(text)
    return isRecord(parsed) ? parsed : null
  } catch {
    return null
  }
}

function checkTypeScriptStrict(ctx: SiteContext): void {
  const { reporter } = ctx
  const found = TS_CONFIGS.filter((relPath) => existsSync(join(ctx.root, relPath)))
  if (found.length === 0) {
    reporter.fail('house', {
      id: 'house/typescript-strict',
      target: 'tsconfig',
      message: 'No tsconfig project files found',
      expected: TS_CONFIGS.join(', '),
      found: 'none',
    })
    return
  }
  for (const relPath of found) {
    const text = readFileSync(join(ctx.root, relPath), 'utf8')
    const strict = /"strict"\s*:\s*true\b/.test(text)
    reporter.expect(
      'house',
      strict,
      { id: 'house/typescript-strict', target: relPath, message: 'TypeScript strict mode is on' },
      {
        id: 'house/typescript-strict',
        target: relPath,
        message: 'tsconfig does not set "strict": true',
        expected: '"strict": true',
        found: 'not set',
      },
    )
  }
}

function checkLockfiles(ctx: SiteContext): void {
  const { reporter } = ctx
  const bunLock = LOCKFILES.find((name) => existsSync(join(ctx.root, name)))
  reporter.expect(
    'house',
    Boolean(bunLock),
    { id: 'house/lockfile-bun', target: bunLock ?? 'repo', message: 'Bun lockfile is committed' },
    {
      id: 'house/lockfile-bun',
      target: 'repo',
      message: `No Bun lockfile found (${LOCKFILES.join(' or ')})`,
      expected: 'bun.lock committed at the repo root',
      found: 'missing',
    },
  )
  const foreign: string[] = []
  for (const dir of ['', 'admin', 'server']) {
    for (const name of FOREIGN_LOCKFILES) {
      const relPath = dir ? `${dir}/${name}` : name
      if (existsSync(join(ctx.root, relPath))) foreign.push(relPath)
    }
  }
  reporter.expect(
    'house',
    foreign.length === 0,
    { id: 'house/foreign-lockfile', target: 'repo', message: 'No npm, yarn or pnpm lockfiles' },
    {
      id: 'house/foreign-lockfile',
      target: 'repo',
      message: `Foreign lockfiles found: ${foreign.join(', ')}`,
      expected: 'only bun.lock',
      found: foreign.join(', '),
    },
  )
}

function checkPackageScripts(ctx: SiteContext): void {
  const { reporter } = ctx
  for (const relPath of PACKAGE_FILES) {
    const pkg = readPackage(ctx, relPath)
    if (!pkg) {
      if (relPath === 'package.json') {
        reporter.fail('house', {
          id: 'house/bun-only-scripts',
          target: relPath,
          message: 'package.json is missing or not valid JSON',
          expected: 'valid package.json with bun scripts',
          found: 'missing or invalid',
        })
      }
      continue
    }
    const scripts = isRecord(pkg.scripts) ? pkg.scripts : {}
    const offenders = Object.entries(scripts)
      .filter(([, value]) => typeof value === 'string' && FOREIGN_TOOL.test(value))
      .map(([name, value]) => `${name}: ${String(value)}`)
    reporter.expect(
      'house',
      offenders.length === 0,
      { id: 'house/bun-only-scripts', target: relPath, message: 'Scripts use Bun only' },
      {
        id: 'house/bun-only-scripts',
        target: relPath,
        message: `Scripts call npm, npx, yarn or pnpm: ${offenders.join('; ')}`,
        expected: 'Bun commands only (bun, bunx, bun run)',
        found: offenders.join('; '),
      },
    )
  }
}

function checkDocsCommands(ctx: SiteContext): void {
  const { reporter } = ctx
  const docs = [
    'README.md',
    ...listFiles(join(ctx.root, 'docs'))
      .filter((file) => file.endsWith('.md'))
      .map((file) => `docs/${file}`),
  ]
  for (const relPath of docs) {
    const text = readIfExists(join(ctx.root, relPath))
    if (text === null) continue
    const offenders = text
      .split(/\r?\n/)
      .map((line, index) => ({ line, number: index + 1 }))
      .filter(({ line }) => FOREIGN_TOOL.test(line))
      .map(({ line, number }) => `line ${number}: ${line.trim().slice(0, 80)}`)
    reporter.expect(
      'house',
      offenders.length === 0,
      { id: 'house/bun-only-docs', target: relPath, message: 'Docs use Bun commands only' },
      {
        id: 'house/bun-only-docs',
        target: relPath,
        message: `Docs mention npm, npx, yarn or pnpm: ${offenders.join('; ')}`,
        expected: 'Bun commands only in docs',
        found: offenders.join('; '),
      },
    )
  }
}

function checkViteBoilerplate(ctx: SiteContext): void {
  const issues: string[] = []
  const srcFiles = listFiles(join(ctx.root, 'src'))
  const publicFiles = listFiles(join(ctx.root, 'public'))
  for (const file of srcFiles) {
    if (/(^|\/)(react|vite)\.svg$/i.test(file))
      issues.push(`template asset left in src: src/${file}`)
  }
  for (const file of publicFiles) {
    if (/(^|\/)vite\.svg$/i.test(file)) issues.push(`template asset left in public: public/${file}`)
  }
  const readme = readIfExists(join(ctx.root, 'README.md'))
  if (readme === null) issues.push('README.md is missing')
  else if (VITE_README_MARKERS.some((marker) => readme.includes(marker)))
    issues.push('README.md is still the Vite template README')
  const index = readIfExists(join(ctx.root, 'index.html'))
  if (index && /vite\s*\+\s*react/i.test(index))
    issues.push('index.html still has the Vite template title')
  ctx.reporter.expect(
    'house',
    issues.length === 0,
    { id: 'house/no-vite-boilerplate', target: 'repo', message: 'No Vite template leftovers' },
    {
      id: 'house/no-vite-boilerplate',
      target: 'repo',
      message: issues.join('; '),
      expected: 'no vite.svg/react.svg template assets, a real README and no Vite template title',
      found: issues.join('; ') || 'none',
    },
  )
}

function checkSourcemaps(ctx: SiteContext): void {
  const issues = [...ctx.distFiles]
    .filter((file) => file.endsWith('.map'))
    .map((file) => `dist ships a sourcemap: ${file}`)
  for (const name of ['vite.config.ts', 'vite.config.mts', 'vite.config.js', 'vite.config.mjs']) {
    const text = readIfExists(join(ctx.root, name))
    if (text && /sourcemap\s*:\s*(true|['"](?:inline|hidden)['"])/.test(text)) {
      issues.push(`${name} enables production sourcemaps`)
    }
  }
  ctx.reporter.expect(
    'house',
    issues.length === 0,
    {
      id: 'house/no-sourcemaps',
      target: 'dist',
      message: 'No sourcemaps shipped in the production build',
    },
    {
      id: 'house/no-sourcemaps',
      target: 'dist',
      message: issues.join('; '),
      expected: 'no .map files in dist and no sourcemap: true in the Vite config',
      found: issues.join('; ') || 'none',
    },
  )
}

function checkConsoleLog(ctx: SiteContext): void {
  const issues: string[] = []
  const files = listFiles(join(ctx.root, 'src')).filter(
    (file) => /\.(ts|tsx|js|jsx)$/.test(file) && !/\.(test|spec)\./.test(file),
  )
  for (const file of files) {
    const text = readIfExists(join(ctx.root, 'src', file))
    if (text === null) continue
    text.split(/\r?\n/).forEach((line, index) => {
      const match = /\bconsole\.log\s*\(|\bdebugger\b/.exec(line)
      if (match) issues.push(`src/${file}:${index + 1} uses ${match[0].replace(/\s*\($/, '')}`)
    })
  }
  ctx.reporter.expect(
    'house',
    issues.length === 0,
    {
      id: 'house/no-console-log',
      target: 'src',
      message: 'No console.log or debugger in site source',
    },
    {
      id: 'house/no-console-log',
      target: 'src',
      message: issues.join('; '),
      expected: 'no console.log or debugger statements in src/',
      found: issues.join('; ') || 'none',
    },
  )
}

export function checkHouse(ctx: SiteContext): void {
  checkTypeScriptStrict(ctx)
  checkLockfiles(ctx)
  checkPackageScripts(ctx)
  checkDocsCommands(ctx)
  checkViteBoilerplate(ctx)
  checkSourcemaps(ctx)
  checkConsoleLog(ctx)
}
