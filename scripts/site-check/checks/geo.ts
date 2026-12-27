import { readDistText, resolveHref, type SiteContext } from '../context'
import { findNode, graphNodes, isErrorPage, linksByRel, type ParsedPage } from '../html'
import { isPathAllowed, parseRobots } from '../robots'
import { isRecord, type Reporter } from '../types'

const MIN_STATIC_CHARS = 150
const MIN_LLMS_TXT = 200
const MIN_LLMS_FULL = 2000

export const REQUIRED_AI_CRAWLERS = [
  'GPTBot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'ClaudeBot',
  'Claude-SearchBot',
  'Claude-User',
  'PerplexityBot',
  'Perplexity-User',
  // Not Google-Extended: naming it, even with Allow: /, makes Gemini answer
  // URL_FETCH_STATUS_GOOGLE_EXTENDED_OPT_OUT. The wildcard group covers it.
  'Applebot',
  'Applebot-Extended',
  'CCBot',
]

function staticContentIssues(page: ParsedPage): string[] {
  const issues: string[] = []
  if (!page.rootHtml.trim())
    return ['#root has no prerendered HTML; the page is empty without JavaScript']
  if (page.rootText.length < MIN_STATIC_CHARS) {
    issues.push(
      `#root has ${page.rootText.length} chars of readable text, expected at least ${MIN_STATIC_CHARS}`,
    )
  }
  if (!/<h1\b/i.test(page.rootHtml)) issues.push('#root static content has no <h1>')
  return issues
}

function llmsLinkIssues(ctx: SiteContext, page: ParsedPage): string[] {
  const links = linksByRel(page, 'alternate').filter((link) => link.type === 'text/plain')
  if (links.length === 0)
    return ['missing <link rel="alternate" type="text/plain" href="/llms.txt">']
  const match = links.find((link) => {
    const resolved = resolveHref(ctx, link.href)
    return resolved.ok && resolved.sitePath === '/llms.txt'
  })
  if (!match)
    return [
      `text/plain alternate link does not point at /llms.txt: ${links.map((link) => link.href).join(', ')}`,
    ]
  return []
}

function checkPage(ctx: SiteContext, page: ParsedPage): void {
  const { reporter } = ctx
  // 404 pages are not indexable: they still need a title, lang, h1 and the llms link,
  // but not the minimum static text of a content page.
  if (!isErrorPage(page)) {
    const content = staticContentIssues(page)
    reporter.expect(
      'geo',
      content.length === 0,
      {
        id: 'geo/static-content',
        target: page.route,
        message: `Readable without JavaScript (${page.rootText.length} chars)`,
      },
      {
        id: 'geo/static-content',
        target: page.route,
        message: content.join('; '),
        expected: 'prerendered #root content with an <h1> and at least 150 chars of readable text',
        found: content.join('; ') || 'none',
      },
    )
  }
  const link = llmsLinkIssues(ctx, page)
  reporter.expect(
    'geo',
    link.length === 0,
    {
      id: 'geo/llms-link',
      target: page.route,
      message: 'Page links to /llms.txt as a text/plain alternate',
    },
    {
      id: 'geo/llms-link',
      target: page.route,
      message: link.join('; '),
      expected: '<link rel="alternate" type="text/plain" href="/llms.txt">',
      found: link.join('; ') || 'none',
    },
  )
}

function llmsTxtIssues(ctx: SiteContext, text: string): string[] {
  const issues: string[] = []
  const trimmed = text.trim()
  if (!trimmed.startsWith('# ')) issues.push('llms.txt must open with a markdown H1 ("# Name")')
  if (!trimmed.split(/\r?\n/).some((line) => line.trim().startsWith('> '))) {
    issues.push('llms.txt needs a ">" summary blockquote')
  }
  if (trimmed.length < MIN_LLMS_TXT)
    issues.push(`llms.txt is ${trimmed.length} chars, expected at least ${MIN_LLMS_TXT}`)
  if (ctx.origin && !text.includes(ctx.origin)) issues.push(`llms.txt must reference ${ctx.origin}`)
  return issues
}

function llmsFullIssues(ctx: SiteContext, text: string): string[] {
  const issues: string[] = []
  const trimmed = text.trim()
  if (!trimmed.startsWith('# ')) issues.push('llms-full.txt must open with a markdown H1')
  if (trimmed.length < MIN_LLMS_FULL)
    issues.push(`llms-full.txt is ${trimmed.length} chars, expected at least ${MIN_LLMS_FULL}`)
  const sections = trimmed.split(/\r?\n/).filter((line) => line.startsWith('## ')).length
  if (sections < 2) issues.push(`llms-full.txt has ${sections} "## " sections, expected at least 2`)
  if (ctx.origin && !text.includes(ctx.origin))
    issues.push(`llms-full.txt must reference ${ctx.origin}`)
  return issues
}

function reportTextFile(
  reporter: Reporter,
  id: string,
  target: string,
  text: string | null,
  issues: (text: string) => string[],
  okMessage: string,
  expected: string,
): void {
  if (text === null) {
    reporter.fail('geo', {
      id,
      target,
      message: `${target} is missing from dist`,
      expected,
      found: 'missing',
    })
    return
  }
  const found = issues(text)
  reporter.expect(
    'geo',
    found.length === 0,
    { id, target, message: okMessage },
    { id, target, message: found.join('; '), expected, found: found.join('; ') || 'none' },
  )
}

function crawlerIssues(text: string): string[] {
  const file = parseRobots(text)
  const agents = new Set(file.groups.flatMap((group) => group.agents))
  const issues: string[] = []
  for (const crawler of REQUIRED_AI_CRAWLERS) {
    const name = crawler.toLowerCase()
    if (!agents.has(name)) issues.push(`${crawler} is not named in robots.txt`)
    else if (!isPathAllowed(file, crawler, '/')) issues.push(`${crawler} is disallowed from /`)
  }
  return issues
}

function entityGraphIssues(ctx: SiteContext): string[] {
  const home = ctx.pages.find((page) => page.route === '/')
  if (!home) return ['home page (route /) is missing']
  const nodes = graphNodes(home)
  const issues: string[] = []
  const person = findNode(nodes, 'Person')
  if (!person) {
    issues.push('JSON-LD Person node is missing')
  } else {
    const sameAs = person.sameAs
    if (!Array.isArray(sameAs) || sameAs.length === 0)
      issues.push('Person.sameAs must list at least one profile URL')
    if (typeof person.name !== 'string' || !person.name.trim())
      issues.push('Person.name is missing')
  }
  const website = findNode(nodes, 'WebSite')
  if (!website) {
    issues.push('JSON-LD WebSite node is missing')
  } else {
    if (ctx.origin && website.url !== `${ctx.origin}/`)
      issues.push(`WebSite.url is ${String(website.url)}, expected ${ctx.origin}/`)
    if (!isRecord(website.publisher) && typeof website.publisher !== 'string')
      issues.push('WebSite.publisher is missing')
  }
  return issues
}

export function checkGeo(ctx: SiteContext): void {
  for (const page of ctx.pages) checkPage(ctx, page)

  const { reporter } = ctx
  reportTextFile(
    reporter,
    'geo/llms-txt',
    'llms.txt',
    readDistText(ctx, 'llms.txt'),
    (text) => llmsTxtIssues(ctx, text),
    'llms.txt has an H1, summary and canonical origin',
    'llms.txt with H1, ">" summary and the canonical origin',
  )
  reportTextFile(
    reporter,
    'geo/llms-full-txt',
    'llms-full.txt',
    readDistText(ctx, 'llms-full.txt'),
    (text) => llmsFullIssues(ctx, text),
    'llms-full.txt has an H1, sections and the canonical origin',
    'llms-full.txt with H1, at least two sections and the canonical origin',
  )
  reportTextFile(
    reporter,
    'geo/ai-crawlers',
    'robots.txt',
    readDistText(ctx, 'robots.txt'),
    crawlerIssues,
    `robots.txt explicitly allows ${REQUIRED_AI_CRAWLERS.length} AI crawlers`,
    `explicit Allow: / groups for ${REQUIRED_AI_CRAWLERS.join(', ')}`,
  )
  const graph = entityGraphIssues(ctx)
  reporter.expect(
    'geo',
    graph.length === 0,
    { id: 'geo/entity-graph', target: '/', message: 'Person and WebSite entities are complete' },
    {
      id: 'geo/entity-graph',
      target: '/',
      message: graph.join('; '),
      expected: 'Person with name and sameAs, WebSite with url and publisher',
      found: graph.join('; ') || 'none',
    },
  )
}
