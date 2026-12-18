import {
  canonicalHref,
  findNode,
  graphNodes,
  isErrorPage,
  linksByRel,
  metaValue,
  type ParsedPage,
} from '../html'
import { readDistText, type SiteContext } from '../context'
import { isPathAllowed, parseRobots } from '../robots'
import { decodeEntities } from '../text'
import type { Category, Reporter } from '../types'

const CATEGORY: Category = 'seo'
const MIN_TITLE = 15
const MAX_TITLE = 65
const MIN_DESCRIPTION = 50
const MAX_DESCRIPTION = 165

function result(
  reporter: Reporter,
  id: string,
  target: string,
  issues: string[],
  okMessage: string,
  expected: string,
): void {
  reporter.expect(
    CATEGORY,
    issues.length === 0,
    { id, target, message: okMessage },
    { id, target, message: issues.join('; '), expected, found: issues.join('; ') || 'none' },
  )
}

function titleIssues(page: ParsedPage): string[] {
  const title = page.title ?? ''
  if (!title) return ['<title> is missing or empty']
  if (title.length < MIN_TITLE || title.length > MAX_TITLE) {
    return [`title is ${title.length} chars, expected ${MIN_TITLE}-${MAX_TITLE}: "${title}"`]
  }
  return []
}

function descriptionIssues(page: ParsedPage): string[] {
  const description = metaValue(page, 'description') ?? ''
  if (!description) return ['meta description is missing or empty']
  if (description.length < MIN_DESCRIPTION || description.length > MAX_DESCRIPTION) {
    return [
      `description is ${description.length} chars, expected ${MIN_DESCRIPTION}-${MAX_DESCRIPTION}`,
    ]
  }
  return []
}

function canonicalIssues(ctx: SiteContext, page: ParsedPage): string[] {
  const links = linksByRel(page, 'canonical')
  if (links.length !== 1) return [`expected exactly one canonical link, found ${links.length}`]
  const href = links[0].href.trim()
  let url: URL
  try {
    url = new URL(href)
  } catch {
    return [`canonical href is not a valid URL: "${href}"`]
  }
  if (url.protocol !== 'https:') return [`canonical must be https, got ${href}`]
  const expected = ctx.origin ? `${ctx.origin}${page.route}` : null
  if (expected && href !== expected) return [`canonical is ${href}, expected ${expected}`]
  return []
}

function langIssues(page: ParsedPage): string[] {
  if (!page.lang) return ['<html lang> is missing']
  if (!/^[a-z]{2,3}(-[a-zA-Z0-9]+)*$/.test(page.lang))
    return [`<html lang="${page.lang}"> is not a valid language tag`]
  return []
}

function headingIssues(page: ParsedPage): string[] {
  if (page.h1s.length !== 1) return [`expected exactly one <h1>, found ${page.h1s.length}`]
  if (!page.h1s[0]) return ['<h1> is empty']
  return []
}

function robotsMetaIssues(page: ParsedPage): string[] {
  const value = metaValue(page, 'robots')
  if (!value) return ['meta robots is missing']
  const tokens = value
    .toLowerCase()
    .split(',')
    .map((token) => token.trim())
  if (tokens.includes('noindex')) return ['meta robots contains noindex on an indexable page']
  if (!tokens.includes('index')) return [`meta robots does not allow indexing: "${value}"`]
  return []
}

function ogUrlIssues(page: ParsedPage): string[] {
  const canonical = canonicalHref(page)
  const ogUrl = metaValue(page, 'og:url')
  if (!canonical) return ['canonical link is missing, cannot compare og:url']
  if (!ogUrl) return ['og:url is missing']
  if (ogUrl !== canonical) return [`og:url is ${ogUrl}, canonical is ${canonical}`]
  return []
}

function jsonLdIssues(page: ParsedPage): string[] {
  if (page.jsonLd.length === 0) return ['no application/ld+json block found']
  const issues: string[] = []
  for (const block of page.jsonLd) {
    if (block.error) issues.push(`JSON-LD does not parse: ${block.error}`)
    const context = block.data?.['@context']
    if (typeof context !== 'string' || !context.includes('schema.org')) {
      issues.push('JSON-LD @context must be schema.org')
    }
  }
  const nodes = graphNodes(page)
  if (nodes.length === 0) issues.push('JSON-LD @graph has no nodes')
  for (const type of ['WebSite', 'Person']) {
    if (!findNode(nodes, type)) issues.push(`JSON-LD graph is missing ${type}`)
  }
  if (metaValue(page, 'og:type') === 'article' && !findNode(nodes, 'BlogPosting')) {
    issues.push('article page JSON-LD is missing BlogPosting')
  }
  if (page.route === '/blog/' && !findNode(nodes, 'Blog')) {
    issues.push('blog index JSON-LD is missing Blog')
  }
  return issues
}

function checkDuplicates(
  ctx: SiteContext,
  id: string,
  label: string,
  entries: Array<{ value: string; route: string }>,
): void {
  const byValue = new Map<string, string[]>()
  for (const { value, route } of entries) {
    const key = value.toLowerCase()
    byValue.set(key, [...(byValue.get(key) ?? []), route])
  }
  const duplicates = [...byValue.entries()]
    .filter(([, routes]) => routes.length > 1)
    .map(([value, routes]) => `"${value}" used by ${routes.join(', ')}`)
  ctx.reporter.expect(
    CATEGORY,
    duplicates.length === 0,
    { id, target: 'site', message: `Every page has a unique ${label}` },
    {
      id,
      target: 'site',
      message: `Duplicate ${label}s: ${duplicates.join('; ')}`,
      expected: `unique ${label} per page`,
      found: duplicates.join('; ') || 'none',
    },
  )
}

function sitemapFileFor(pathname: string): string {
  const path = pathname.replace(/^\/+/, '')
  return pathname.endsWith('/') ? `${path}index.html` : path
}

function sitemapIssues(ctx: SiteContext, xml: string): string[] {
  const issues: string[] = []
  const text = xml.trim()
  if (!text.startsWith('<?xml') || !text.includes('<urlset') || !text.includes('</urlset>')) {
    return ['sitemap.xml is not a well-formed urlset document']
  }
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) =>
    decodeEntities(match[1]).trim(),
  )
  if (locs.length === 0) issues.push('sitemap.xml has no <loc> entries')
  const seen = new Set<string>()
  for (const loc of locs) {
    if (seen.has(loc)) issues.push(`duplicate sitemap URL: ${loc}`)
    seen.add(loc)
    let url: URL
    try {
      url = new URL(loc)
    } catch {
      issues.push(`sitemap URL is not absolute: ${loc}`)
      continue
    }
    if (url.protocol !== 'https:') issues.push(`sitemap URL is not https: ${loc}`)
    if (ctx.origin && url.origin !== ctx.origin)
      issues.push(`sitemap URL is outside ${ctx.origin}: ${loc}`)
    const file = sitemapFileFor(decodeURIComponent(url.pathname))
    if (!ctx.distFiles.has(file)) issues.push(`sitemap URL has no page in dist: ${loc}`)
  }
  const indexable = ctx.pages.filter(
    (page) =>
      !isErrorPage(page) && !(metaValue(page, 'robots') ?? '').toLowerCase().includes('noindex'),
  )
  const expectedRoutes = indexable.filter((page) => page.route.endsWith('/'))
  if (ctx.origin) {
    for (const page of expectedRoutes) {
      const expected = `${ctx.origin}${page.route}`
      if (!seen.has(expected)) issues.push(`page is missing from sitemap.xml: ${page.route}`)
    }
  }
  return issues
}

function checkSitemap(ctx: SiteContext): void {
  const xml = readDistText(ctx, 'sitemap.xml')
  if (xml === null) {
    result(
      ctx.reporter,
      'seo/sitemap',
      'sitemap.xml',
      ['dist/sitemap.xml is missing'],
      '',
      'sitemap.xml listing every indexable page',
    )
    return
  }
  const issues = sitemapIssues(ctx, xml)
  result(
    ctx.reporter,
    'seo/sitemap',
    'sitemap.xml',
    issues,
    'sitemap.xml lists every indexable page with absolute https URLs',
    'sitemap.xml with one absolute URL per indexable page',
  )
}

function robotsIssues(ctx: SiteContext, text: string): string[] {
  const file = parseRobots(text)
  const issues: string[] = []
  const wildcard = file.groups.find((group) => group.agents.includes('*'))
  if (!wildcard) issues.push('robots.txt has no User-agent: * group')
  if (!isPathAllowed(file, '*', '/')) issues.push('robots.txt disallows / for User-agent: *')
  if (ctx.origin) {
    const expected = `${ctx.origin}/sitemap.xml`
    if (!file.sitemaps.includes(expected))
      issues.push(`robots.txt must declare "Sitemap: ${expected}"`)
  } else if (file.sitemaps.length === 0) {
    issues.push('robots.txt declares no Sitemap')
  }
  for (const sitemap of file.sitemaps) {
    if (!/^https:\/\//.test(sitemap))
      issues.push(`robots.txt Sitemap is not an absolute https URL: ${sitemap}`)
  }
  return issues
}

function checkRobots(ctx: SiteContext): void {
  const text = readDistText(ctx, 'robots.txt')
  if (text === null) {
    result(
      ctx.reporter,
      'seo/robots-txt',
      'robots.txt',
      ['dist/robots.txt is missing'],
      '',
      'robots.txt allowing crawlers and declaring the sitemap',
    )
    return
  }
  const issues = robotsIssues(ctx, text)
  result(
    ctx.reporter,
    'seo/robots-txt',
    'robots.txt',
    issues,
    'robots.txt allows crawling and points at sitemap.xml',
    'robots.txt with User-agent: *, Allow: / and Sitemap: <origin>/sitemap.xml',
  )
}

export function checkSeo(ctx: SiteContext): void {
  const { reporter } = ctx
  for (const page of ctx.pages) {
    const errorPage = isErrorPage(page)
    result(
      reporter,
      'seo/title',
      page.route,
      titleIssues(page),
      'Title is present and within length limits',
      `15-65 char <title>`,
    )
    result(
      reporter,
      'seo/lang',
      page.route,
      langIssues(page),
      '<html lang> is set',
      'a valid lang attribute on <html>',
    )
    result(
      reporter,
      'seo/h1',
      page.route,
      headingIssues(page),
      'Page has exactly one non-empty <h1>',
      'exactly one non-empty <h1>',
    )
    // 404 pages are not indexable: they need a title, lang and h1, not canonical/OG/JSON-LD.
    if (errorPage) continue
    result(
      reporter,
      'seo/description',
      page.route,
      descriptionIssues(page),
      'Meta description is present and within length limits',
      `50-165 char meta description`,
    )
    result(
      reporter,
      'seo/canonical',
      page.route,
      canonicalIssues(ctx, page),
      'Canonical URL matches the page route',
      'one absolute https canonical link matching the route',
    )
    result(
      reporter,
      'seo/robots-meta',
      page.route,
      robotsMetaIssues(page),
      'Meta robots allows indexing',
      'meta robots with index and without noindex',
    )
    result(
      reporter,
      'seo/og-url',
      page.route,
      ogUrlIssues(page),
      'og:url matches the canonical URL',
      'og:url equal to the canonical link',
    )
    result(
      reporter,
      'seo/json-ld',
      page.route,
      jsonLdIssues(page),
      'JSON-LD parses and declares the expected types',
      'schema.org JSON-LD graph with WebSite and Person',
    )
  }
  const indexablePages = ctx.pages.filter((page) => !isErrorPage(page))
  checkDuplicates(
    ctx,
    'seo/unique-titles',
    'title',
    indexablePages
      .filter((page) => page.title)
      .map((page) => ({ value: page.title ?? '', route: page.route })),
  )
  checkDuplicates(
    ctx,
    'seo/unique-descriptions',
    'description',
    indexablePages
      .filter((page) => metaValue(page, 'description'))
      .map((page) => ({ value: metaValue(page, 'description') ?? '', route: page.route })),
  )
  checkSitemap(ctx)
  checkRobots(ctx)
}
