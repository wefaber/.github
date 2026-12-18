const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
}

function codePoint(entity: string, radix: number): string | null {
  const value = Number.parseInt(entity, radix)
  if (!Number.isFinite(value) || value < 0 || value > 0x10ffff) return null
  try {
    return String.fromCodePoint(value)
  } catch {
    return null
  }
}

export function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (match, entity: string) => {
    const lower = entity.toLowerCase()
    if (lower.startsWith('#x')) return codePoint(lower.slice(2), 16) ?? match
    if (lower.startsWith('#')) return codePoint(lower.slice(1), 10) ?? match
    return NAMED_ENTITIES[lower] ?? match
  })
}

/** Drops script/style bodies and tags, then collapses whitespace. */
export function textOf(html: string): string {
  const withoutCode = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
  return decodeEntities(withoutCode.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
}

export function unquote(value: string): string {
  const trimmed = value.trim()
  if (trimmed.length < 2) return trimmed
  const first = trimmed[0]
  const last = trimmed[trimmed.length - 1]
  if ((first === '"' || first === "'") && first === last) return trimmed.slice(1, -1)
  return trimmed
}

export function stripHash(value: string): string {
  const index = value.search(/[?#]/)
  return index === -1 ? value : value.slice(0, index)
}
