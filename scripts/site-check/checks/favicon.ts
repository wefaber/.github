import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { distPath, listFiles, resolveHref, type SiteContext } from '../context'
import { linksByRel, type LinkTag, type ParsedPage } from '../html'
import { looksLikeViteLogo, sniffImage } from '../images'
import { isRecord } from '../types'

const MIN_TOUCH_ICON = 180
const MIN_ICON = 32

interface IconLink {
  href: string
  label: string
  sizes: string | null
}

function iconLinks(page: ParsedPage): IconLink[] {
  const icons = linksByRel(page, 'icon').map((link) => ({
    href: link.href,
    label: 'icon',
    sizes: link.sizes,
  }))
  const touch = linksByRel(page, 'apple-touch-icon').map((link) => ({
    href: link.href,
    label: 'apple-touch-icon',
    sizes: link.sizes,
  }))
  return [...icons, ...touch]
}

function checkLinks(ctx: SiteContext, page: ParsedPage): void {
  const missing: string[] = []
  if (linksByRel(page, 'icon').length === 0) missing.push('<link rel="icon">')
  if (linksByRel(page, 'apple-touch-icon').length === 0)
    missing.push('<link rel="apple-touch-icon">')
  if (linksByRel(page, 'manifest').length === 0) missing.push('<link rel="manifest">')
  ctx.reporter.expect(
    'favicon',
    missing.length === 0,
    {
      id: 'favicon/links',
      target: page.route,
      message: 'Favicon, touch icon and manifest links are declared',
    },
    {
      id: 'favicon/links',
      target: page.route,
      message: `Missing favicon declarations: ${missing.join(', ')}`,
      expected: 'rel="icon", rel="apple-touch-icon" and rel="manifest" links',
      found: missing.join(', ') || 'none',
    },
  )
}

function parseSizes(value: string | null): string[] | null {
  if (!value || value.toLowerCase() === 'any') return null
  return value.toLowerCase().match(/\d+x\d+/g)
}

function iconIssues(ctx: SiteContext, ref: IconLink): string[] {
  const issues: string[] = []
  const prefix = `${ref.label} ${ref.href || '(empty)'}`
  const resolved = resolveHref(ctx, ref.href)
  if (!resolved.ok) return [`${prefix}: ${resolved.reason}`]
  if (!resolved.exists || !resolved.file)
    return [`${prefix}: target not found in dist (${resolved.sitePath})`]

  const bytes = readFileSync(distPath(ctx, resolved.file))
  if (bytes.length === 0) return [`${prefix}: file is empty`]
  const image = sniffImage(bytes)
  if (!image) return [`${prefix}: not a recognised image`]
  if (!['png', 'ico', 'svg', 'webp'].includes(image.format))
    issues.push(`${prefix}: unsupported format ${image.format}`)

  const declared = parseSizes(ref.sizes)
  if (declared && image.width !== null && image.height !== null) {
    const actual = `${image.width}x${image.height}`
    for (const size of declared) {
      if (size !== actual) issues.push(`${prefix}: declares ${size} but the file is ${actual}`)
    }
  }
  if (image.width !== null && image.height !== null && image.width !== image.height) {
    issues.push(`${prefix}: icons must be square, got ${image.width}x${image.height}`)
  }
  if (ref.label === 'apple-touch-icon') {
    if (image.format !== 'png') issues.push(`${prefix}: apple-touch-icon must be a PNG`)
    if (
      image.width !== null &&
      image.height !== null &&
      (image.width < MIN_TOUCH_ICON || image.height < MIN_TOUCH_ICON)
    ) {
      issues.push(
        `${prefix}: apple-touch-icon is ${image.width}x${image.height}, expected at least ${MIN_TOUCH_ICON}x${MIN_TOUCH_ICON}`,
      )
    }
  } else if (
    image.width !== null &&
    image.height !== null &&
    Math.max(image.width, image.height) < MIN_ICON
  ) {
    issues.push(
      `${prefix}: icon is ${image.width}x${image.height}, expected at least ${MIN_ICON}px`,
    )
  }
  return issues
}

function checkFiles(ctx: SiteContext, page: ParsedPage): void {
  const refs = iconLinks(page)
  const issues = refs.flatMap((ref) => iconIssues(ctx, ref))
  ctx.reporter.expect(
    'favicon',
    issues.length === 0,
    {
      id: 'favicon/files',
      target: page.route,
      message: `${refs.length} icon link(s) resolve to valid files`,
    },
    {
      id: 'favicon/files',
      target: page.route,
      message: issues.join('; '),
      expected: 'icon files in dist with valid format, real dimensions and matching sizes',
      found: issues.join('; ') || 'none',
    },
  )
}

interface ManifestIcon {
  src: string
  sizes: string | null
}

function manifestIcons(value: unknown): ManifestIcon[] | null {
  if (!Array.isArray(value)) return null
  const icons: ManifestIcon[] = []
  for (const entry of value) {
    if (!isRecord(entry)) return null
    icons.push({
      src: typeof entry.src === 'string' ? entry.src : '',
      sizes: typeof entry.sizes === 'string' ? entry.sizes : null,
    })
  }
  return icons
}

function manifestIssues(ctx: SiteContext, href: string): string[] {
  const resolved = resolveHref(ctx, href)
  if (!resolved.ok) return [`manifest link: ${resolved.reason}`]
  if (!resolved.exists || !resolved.file)
    return [`manifest target not found in dist: ${resolved.sitePath}`]
  let data: unknown
  try {
    data = JSON.parse(readFileSync(distPath(ctx, resolved.file), 'utf8'))
  } catch (error) {
    return [`manifest is not valid JSON: ${error instanceof Error ? error.message : String(error)}`]
  }
  if (!isRecord(data)) return ['manifest root must be an object']

  const issues: string[] = []
  if (!data.name && !data.short_name) issues.push('manifest needs a name or short_name')
  if (typeof data.start_url !== 'string' || !data.start_url.trim())
    issues.push('manifest needs start_url')
  const icons = manifestIcons(data.icons)
  if (!icons || icons.length === 0) return [...issues, 'manifest needs a non-empty icons array']

  const declaredSizes = new Set<string>()
  for (const icon of icons) {
    const prefix = `manifest icon ${icon.src || '(empty)'}`
    const target = resolveHref(ctx, icon.src)
    if (!target.ok) {
      issues.push(`${prefix}: ${target.reason}`)
      continue
    }
    if (!target.exists || !target.file) {
      issues.push(`${prefix}: target not found in dist (${target.sitePath})`)
      continue
    }
    const image = sniffImage(readFileSync(distPath(ctx, target.file)))
    if (!image) {
      issues.push(`${prefix}: not a recognised image`)
      continue
    }
    if (!['png', 'svg'].includes(image.format))
      issues.push(`${prefix}: expected PNG or SVG, got ${image.format}`)
    const sizes = parseSizes(icon.sizes)
    if (!sizes || sizes.length === 0) issues.push(`${prefix}: missing sizes`)
    for (const size of sizes ?? []) {
      declaredSizes.add(size)
      if (
        image.width !== null &&
        image.height !== null &&
        size !== `${image.width}x${image.height}`
      ) {
        issues.push(`${prefix}: declares ${size} but the file is ${image.width}x${image.height}`)
      }
    }
  }
  for (const required of ['192x192', '512x512']) {
    if (!declaredSizes.has(required)) issues.push(`manifest icons must include ${required}`)
  }
  return issues
}

function checkManifest(ctx: SiteContext): void {
  const page = ctx.pages.find((item) => item.route === '/') ?? ctx.pages[0]
  const link: LinkTag | undefined = page ? linksByRel(page, 'manifest')[0] : undefined
  const target = link ? link.href : (page?.route ?? '/')
  if (!link) {
    ctx.reporter.fail('favicon', {
      id: 'favicon/manifest',
      target,
      message: 'No <link rel="manifest"> found',
      expected: 'site.webmanifest with name, start_url and 192x192 + 512x512 icons',
      found: 'none',
    })
    return
  }
  const issues = manifestIssues(ctx, link.href)
  ctx.reporter.expect(
    'favicon',
    issues.length === 0,
    {
      id: 'favicon/manifest',
      target: link.href,
      message: 'Web manifest is valid with 192x192 and 512x512 icons',
    },
    {
      id: 'favicon/manifest',
      target: link.href,
      message: issues.join('; '),
      expected: 'valid web manifest with name, start_url and existing 192x192 + 512x512 icons',
      found: issues.join('; ') || 'none',
    },
  )
}

function manifestIconSrcs(ctx: SiteContext): string[] {
  const page = ctx.pages.find((item) => item.route === '/') ?? ctx.pages[0]
  const link = page ? linksByRel(page, 'manifest')[0] : undefined
  if (!link) return []
  const resolved = resolveHref(ctx, link.href)
  if (!resolved.ok || !resolved.exists || !resolved.file) return []
  try {
    const data: unknown = JSON.parse(readFileSync(distPath(ctx, resolved.file), 'utf8'))
    if (!isRecord(data)) return []
    return (manifestIcons(data.icons) ?? []).map((icon) => icon.src)
  } catch {
    return []
  }
}

function checkNotVite(ctx: SiteContext): void {
  const issues: string[] = []
  const files = [
    ...ctx.distFiles,
    ...listFiles(join(ctx.root, 'public')).map((file) => `public/${file}`),
  ]
  for (const file of files) {
    if (/(^|\/)vite\.svg$/i.test(file)) issues.push(`Vite template logo found: ${file}`)
  }
  const sourceIndex = join(ctx.root, 'index.html')
  if (existsSync(sourceIndex) && /vite\.svg/i.test(readFileSync(sourceIndex, 'utf8'))) {
    issues.push('index.html references vite.svg')
  }
  const hrefs = new Set<string>([
    ...ctx.pages.flatMap((page) => iconLinks(page).map((ref) => ref.href)),
    ...manifestIconSrcs(ctx),
  ])
  for (const href of hrefs) {
    const resolved = resolveHref(ctx, href)
    if (!resolved.ok || !resolved.file || !resolved.exists) continue
    const bytes = readFileSync(distPath(ctx, resolved.file))
    if (looksLikeViteLogo(bytes, resolved.file))
      issues.push(`icon is the Vite template logo: ${resolved.sitePath}`)
  }
  ctx.reporter.expect(
    'favicon',
    issues.length === 0,
    {
      id: 'favicon/not-vite',
      target: 'site',
      message: 'Icons are custom, not the Vite template logo',
    },
    {
      id: 'favicon/not-vite',
      target: 'site',
      message: issues.join('; '),
      expected: 'no vite.svg reference or file, no icon matching the Vite logo',
      found: issues.join('; ') || 'none',
    },
  )
}

export function checkFavicon(ctx: SiteContext): void {
  for (const page of ctx.pages) {
    checkLinks(ctx, page)
    checkFiles(ctx, page)
  }
  checkManifest(ctx)
  checkNotVite(ctx)
}
