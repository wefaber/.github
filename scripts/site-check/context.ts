import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { canonicalHref, parsePage, type ParsedPage } from './html'
import { stripHash } from './text'
import { Reporter } from './types'

export interface SiteContext {
  root: string
  dist: string
  origin: string | null
  pages: ParsedPage[]
  /** Posix paths, relative to `dist`, of every file in the built site. */
  distFiles: Set<string>
  reporter: Reporter
}

export interface HrefResolution {
  ok: boolean
  reason?: string
  sitePath?: string
  /** Posix path relative to `dist`. */
  file?: string
  exists: boolean
}

export function toPosix(path: string): string {
  return path.replaceAll('\\', '/')
}

export function listFiles(dir: string, base = dir): string[] {
  if (!existsSync(dir)) return []
  const files: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) files.push(...listFiles(full, base))
    else if (entry.isFile()) files.push(toPosix(relative(base, full)))
  }
  return files.sort()
}

export function routeFor(relFile: string): string {
  if (relFile === 'index.html') return '/'
  if (relFile.endsWith('/index.html')) return `/${relFile.slice(0, 'index.html'.length * -1)}`
  return `/${relFile}`
}

export function normalizeOrigin(value: string | null | undefined): string | null {
  if (!value) return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    return url.origin
  } catch {
    return null
  }
}

/** Reads `SITE_URL` from `src/seo/site.ts` without executing the module. */
export function originFromSource(root: string): string | null {
  const file = join(root, 'src', 'seo', 'site.ts')
  if (!existsSync(file)) return null
  const match = /export\s+const\s+SITE_URL\s*=\s*['"]([^'"]+)['"]/.exec(readFileSync(file, 'utf8'))
  return match ? normalizeOrigin(match[1]) : null
}

function originFromCanonical(pages: ParsedPage[]): string | null {
  const home = pages.find((page) => page.route === '/')
  const href = home ? canonicalHref(home) : null
  return href ? normalizeOrigin(href) : null
}

function resolveAbsolute(ctx: SiteContext, href: string): HrefResolution {
  let url: URL
  try {
    url = new URL(href)
  } catch {
    return { ok: false, reason: 'not a valid URL', exists: false }
  }
  if (url.protocol !== 'https:') {
    return { ok: false, reason: `expected an https URL, got ${url.protocol}`, exists: false }
  }
  if (ctx.origin && url.origin !== ctx.origin) {
    return { ok: false, reason: `expected origin ${ctx.origin}, got ${url.origin}`, exists: false }
  }
  let sitePath: string
  try {
    sitePath = decodeURIComponent(url.pathname)
  } catch {
    return { ok: false, reason: 'invalid URL encoding', exists: false }
  }
  return finishPath(ctx, sitePath)
}

function finishPath(ctx: SiteContext, rawPath: string): HrefResolution {
  const sitePath = rawPath.startsWith('/') ? rawPath : `/${rawPath}`
  if (sitePath.split('/').includes('..')) {
    return { ok: false, reason: 'path escapes the site root', exists: false }
  }
  const file = sitePath.endsWith('/') ? `${sitePath.slice(1)}index.html` : sitePath.slice(1)
  return { ok: true, sitePath, file, exists: ctx.distFiles.has(file) }
}

/** Resolves a root-relative href or an absolute https URL to a file in `dist`. */
export function resolveHref(ctx: SiteContext, href: string): HrefResolution {
  const value = href.trim()
  if (!value) return { ok: false, reason: 'empty href', exists: false }
  if (value.startsWith('//')) return resolveAbsolute(ctx, `https:${value}`)
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return resolveAbsolute(ctx, value)
  const pathOnly = stripHash(value)
  if (!pathOnly.startsWith('/')) {
    return {
      ok: false,
      reason: 'href must be root-relative (/...) or an absolute https URL',
      exists: false,
    }
  }
  let decoded: string
  try {
    decoded = decodeURIComponent(pathOnly)
  } catch {
    return { ok: false, reason: 'invalid URL encoding', exists: false }
  }
  return finishPath(ctx, decoded)
}

export function distPath(ctx: SiteContext, relFile: string): string {
  return join(ctx.dist, relFile)
}

export function readDistText(ctx: SiteContext, relFile: string): string | null {
  const file = distPath(ctx, relFile)
  return existsSync(file) ? readFileSync(file, 'utf8') : null
}

export interface ContextOptions {
  root?: string
  dist?: string
  origin?: string | null
}

export function buildContext(options: ContextOptions = {}): SiteContext {
  const root = resolve(options.root ?? process.cwd())
  const dist = isAbsolute(options.dist ?? 'dist')
    ? resolve(options.dist!)
    : resolve(root, options.dist ?? 'dist')
  const distFiles = new Set(listFiles(dist))
  const pages = [...distFiles]
    .filter((file) => file.endsWith('.html'))
    .map((file) => parsePage(readFileSync(join(dist, file), 'utf8'), routeFor(file), file))
    .sort((a, b) => a.route.localeCompare(b.route))
  const origin =
    normalizeOrigin(options.origin) ?? originFromSource(root) ?? originFromCanonical(pages)
  return { root, dist, origin, pages, distFiles, reporter: new Reporter() }
}
