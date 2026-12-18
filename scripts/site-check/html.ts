import { decodeEntities, textOf } from './text'
import { isRecord } from './types'

export type AttrMap = Record<string, string>

export interface LinkTag {
  rels: string[]
  href: string
  sizes: string | null
  type: string | null
  attrs: AttrMap
}

export interface JsonLdBlock {
  raw: string
  data: Record<string, unknown> | null
  error: string | null
}

export interface ParsedPage {
  route: string
  file: string
  html: string
  lang: string | null
  title: string | null
  /** Lower-cased meta key (`name` or `property`) to every content value seen. */
  metas: Record<string, string[]>
  links: LinkTag[]
  jsonLd: JsonLdBlock[]
  h1s: string[]
  rootHtml: string
  rootText: string
}

export function parseAttrs(source: string): AttrMap {
  const attrs: AttrMap = {}
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
  for (const match of source.matchAll(re)) {
    const name = match[1].toLowerCase()
    const value = match[2] ?? match[3] ?? match[4] ?? ''
    if (!(name in attrs)) attrs[name] = decodeEntities(value)
  }
  return attrs
}

function openingTags(html: string, tag: string): AttrMap[] {
  const tags: AttrMap[] = []
  const re = new RegExp(`<${tag}\\b([^>]*)>`, 'gi')
  for (const match of html.matchAll(re)) tags.push(parseAttrs(match[1]))
  return tags
}

function parseTitle(html: string): string | null {
  const match = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)
  return match ? decodeEntities(match[1]).trim() : null
}

function parseMetas(html: string): Record<string, string[]> {
  const metas: Record<string, string[]> = {}
  for (const attrs of openingTags(html, 'meta')) {
    const key = (attrs.property ?? attrs.name ?? '').toLowerCase()
    if (!key) continue
    const list = metas[key] ?? []
    list.push(attrs.content ?? '')
    metas[key] = list
  }
  return metas
}

function parseLinks(html: string): LinkTag[] {
  return openingTags(html, 'link').map((attrs) => ({
    rels: (attrs.rel ?? '').toLowerCase().split(/\s+/).filter(Boolean),
    href: attrs.href ?? '',
    sizes: attrs.sizes ?? null,
    type: attrs.type ?? null,
    attrs,
  }))
}

function parseJsonLd(html: string): JsonLdBlock[] {
  const blocks: JsonLdBlock[] = []
  const re = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  for (const match of html.matchAll(re)) {
    const raw = match[1].trim()
    try {
      const parsed: unknown = JSON.parse(raw)
      if (isRecord(parsed)) blocks.push({ raw, data: parsed, error: null })
      else blocks.push({ raw, data: null, error: 'JSON-LD root is not an object' })
    } catch (error) {
      blocks.push({
        raw,
        data: null,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }
  return blocks
}

function parseH1s(html: string): string[] {
  const headings: string[] = []
  const re = /<h1\b[^>]*>([\s\S]*?)<\/h1>/gi
  for (const match of html.matchAll(re)) headings.push(textOf(match[1]))
  return headings
}

function rootBounds(html: string): [number, number] | null {
  const open = /<div\b[^>]*\sid\s*=\s*["']?root["']?[^>]*>/i.exec(html)
  if (!open || open.index === undefined) return null
  const start = open.index + open[0].length
  const bodyClose = html.toLowerCase().lastIndexOf('</body>')
  const limit = bodyClose > start ? bodyClose : html.length
  const end = html.lastIndexOf('</div>', limit)
  if (end <= start) return null
  return [start, end]
}

function parseRoot(html: string): { rootHtml: string; rootText: string } {
  const bounds = rootBounds(html)
  if (!bounds) return { rootHtml: '', rootText: '' }
  const rootHtml = html.slice(bounds[0], bounds[1])
  return { rootHtml, rootText: textOf(rootHtml) }
}

export function parsePage(html: string, route: string, file: string): ParsedPage {
  const htmlTag = openingTags(html, 'html')[0]
  const { rootHtml, rootText } = parseRoot(html)
  return {
    route,
    file,
    html,
    lang: htmlTag?.lang?.trim() || null,
    title: parseTitle(html),
    metas: parseMetas(html),
    links: parseLinks(html),
    jsonLd: parseJsonLd(html),
    h1s: parseH1s(html),
    rootHtml,
    rootText,
  }
}

export function isErrorPage(page: ParsedPage): boolean {
  return /(^|\/)404\.html$/.test(page.file)
}

export function metaValues(page: ParsedPage, key: string): string[] {
  return page.metas[key.toLowerCase()] ?? []
}

export function metaValue(page: ParsedPage, key: string): string | null {
  const values = metaValues(page, key)
  return values.length > 0 ? values[0].trim() : null
}

export function linksByRel(page: ParsedPage, rel: string): LinkTag[] {
  return page.links.filter((link) => link.rels.includes(rel))
}

export function canonicalHref(page: ParsedPage): string | null {
  const canonical = linksByRel(page, 'canonical')
  if (canonical.length !== 1) return null
  return canonical[0].href.trim() || null
}

export function graphNodes(page: ParsedPage): Record<string, unknown>[] {
  const nodes: Record<string, unknown>[] = []
  for (const block of page.jsonLd) {
    if (!isRecord(block.data)) continue
    const graph = block.data['@graph']
    if (Array.isArray(graph)) {
      for (const node of graph) if (isRecord(node)) nodes.push(node)
    } else if ('@type' in block.data) {
      nodes.push(block.data)
    }
  }
  return nodes
}

export function nodeHasType(node: Record<string, unknown>, type: string): boolean {
  const value = node['@type']
  if (typeof value === 'string') return value === type
  if (Array.isArray(value)) return value.includes(type)
  return false
}

export function findNode(
  nodes: Record<string, unknown>[],
  type: string,
): Record<string, unknown> | undefined {
  return nodes.find((node) => nodeHasType(node, type))
}
