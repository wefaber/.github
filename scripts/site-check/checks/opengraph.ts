import { existsSync, readFileSync, statSync } from 'node:fs'
import { distPath, resolveHref, type SiteContext } from '../context'
import { isErrorPage, metaValue, type ParsedPage } from '../html'
import { sniffImage } from '../images'

const REQUIRED_TAGS = [
  'og:title',
  'og:description',
  'og:type',
  'og:url',
  'og:site_name',
  'og:image',
  'og:image:alt',
]

const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const MIN_WIDTH = 1200
const MIN_HEIGHT = 630
const FORMATS = new Set(['png', 'jpeg', 'webp'])

function checkTags(ctx: SiteContext, page: ParsedPage): void {
  const missing = REQUIRED_TAGS.filter((tag) => !metaValue(page, tag))
  ctx.reporter.expect(
    'opengraph',
    missing.length === 0,
    { id: 'opengraph/tags', target: page.route, message: 'Open Graph tags are present' },
    {
      id: 'opengraph/tags',
      target: page.route,
      message: `Missing Open Graph tags: ${missing.join(', ')}`,
      expected: REQUIRED_TAGS.join(', '),
      found: missing.join(', ') || 'none',
    },
  )
}

function imageIssues(ctx: SiteContext, page: ParsedPage, value: string): string[] {
  const resolved = resolveHref(ctx, value)
  if (!resolved.ok) return [resolved.reason ?? 'invalid og:image URL']
  if (!resolved.exists || !resolved.file)
    return [`og:image target not found in dist: ${resolved.sitePath}`]

  const file = distPath(ctx, resolved.file)
  if (!existsSync(file)) return [`og:image target not found in dist: ${resolved.sitePath}`]
  const issues: string[] = []
  if (statSync(file).size > MAX_IMAGE_BYTES) issues.push('og:image is larger than 5 MB')

  const image = sniffImage(readFileSync(file))
  if (!image) return [...issues, `og:image is not a recognised image: ${resolved.sitePath}`]
  if (!FORMATS.has(image.format))
    issues.push(`og:image must be PNG, JPEG or WebP, got ${image.format}`)

  const declaredType = metaValue(page, 'og:image:type')
  if (declaredType && declaredType !== image.mime) {
    issues.push(`og:image:type says ${declaredType} but the file is ${image.mime}`)
  }
  const declaredWidth = Number(metaValue(page, 'og:image:width'))
  const declaredHeight = Number(metaValue(page, 'og:image:height'))
  if (image.width === null || image.height === null) {
    issues.push('og:image dimensions could not be read')
  } else {
    if (declaredWidth !== image.width) {
      issues.push(
        `og:image:width is ${declaredWidth || 'missing'} but the file is ${image.width}px`,
      )
    }
    if (declaredHeight !== image.height) {
      issues.push(
        `og:image:height is ${declaredHeight || 'missing'} but the file is ${image.height}px`,
      )
    }
    if (image.width < MIN_WIDTH || image.height < MIN_HEIGHT) {
      issues.push(
        `og:image is ${image.width}x${image.height}, expected at least ${MIN_WIDTH}x${MIN_HEIGHT}`,
      )
    }
    const ratio = image.width / image.height
    if (ratio < 1.8 || ratio > 2.0)
      issues.push(`og:image ratio is ${ratio.toFixed(2)}:1, expected about 1.91:1`)
  }
  return issues
}

function checkImage(ctx: SiteContext, page: ParsedPage): void {
  const value = metaValue(page, 'og:image')
  if (!value) {
    ctx.reporter.fail('opengraph', {
      id: 'opengraph/image',
      target: page.route,
      message: 'og:image is missing',
      expected: 'absolute https URL of a PNG/JPEG/WebP card of at least 1200x630',
      found: 'none',
    })
    return
  }
  const issues = imageIssues(ctx, page, value)
  ctx.reporter.expect(
    'opengraph',
    issues.length === 0,
    { id: 'opengraph/image', target: page.route, message: `og:image ${value} is valid` },
    {
      id: 'opengraph/image',
      target: page.route,
      message: issues.join('; '),
      expected: `https card served from dist, at least ${MIN_WIDTH}x${MIN_HEIGHT}, ratio 1.91:1`,
      found: value,
    },
  )
}

function twitterIssues(ctx: SiteContext, page: ParsedPage): string[] {
  const issues: string[] = []
  if (metaValue(page, 'twitter:card') !== 'summary_large_image') {
    issues.push('twitter:card must be summary_large_image')
  }
  for (const tag of ['twitter:title', 'twitter:description', 'twitter:image']) {
    if (!metaValue(page, tag)) issues.push(`${tag} is missing`)
  }
  const image = metaValue(page, 'twitter:image')
  if (image) {
    const resolved = resolveHref(ctx, image)
    if (!resolved.ok) issues.push(`twitter:image: ${resolved.reason}`)
    else if (!resolved.exists)
      issues.push(`twitter:image target not found in dist: ${resolved.sitePath}`)
  }
  return issues
}

function checkTwitter(ctx: SiteContext, page: ParsedPage): void {
  const issues = twitterIssues(ctx, page)
  ctx.reporter.expect(
    'opengraph',
    issues.length === 0,
    { id: 'opengraph/twitter', target: page.route, message: 'Twitter card tags are present' },
    {
      id: 'opengraph/twitter',
      target: page.route,
      message: issues.join('; '),
      expected: 'twitter:card=summary_large_image, title, description, image served from dist',
      found: issues.join('; '),
    },
  )
}

function checkArticle(ctx: SiteContext, page: ParsedPage): void {
  if (metaValue(page, 'og:type') !== 'article') return
  const published = metaValue(page, 'article:published_time')
  const valid = Boolean(published) && !Number.isNaN(Date.parse(published ?? ''))
  ctx.reporter.expect(
    'opengraph',
    valid,
    { id: 'opengraph/article', target: page.route, message: 'Article metadata is present' },
    {
      id: 'opengraph/article',
      target: page.route,
      message: 'article:published_time is missing or not a date',
      expected: 'article:published_time (ISO date) on og:type=article pages',
      found: published ?? 'none',
    },
  )
}

export function checkOpengraph(ctx: SiteContext): void {
  for (const page of ctx.pages) {
    if (isErrorPage(page)) continue
    checkTags(ctx, page)
    checkImage(ctx, page)
    checkTwitter(ctx, page)
    checkArticle(ctx, page)
  }
}
