export interface RobotsRule {
  allow: boolean
  path: string
}

export interface RobotsGroup {
  agents: string[]
  rules: RobotsRule[]
}

export interface RobotsFile {
  groups: RobotsGroup[]
  sitemaps: string[]
}

export function parseRobots(text: string): RobotsFile {
  const groups: RobotsGroup[] = []
  const sitemaps: string[] = []
  let current: RobotsGroup | null = null
  let lastWasAgent = false

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim()
    const colon = line.indexOf(':')
    if (colon === -1) continue

    const field = line.slice(0, colon).trim().toLowerCase()
    const value = line.slice(colon + 1).trim()

    if (field === 'sitemap') {
      sitemaps.push(value)
      continue
    }
    if (field === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] }
        groups.push(current)
      }
      current.agents.push(value.toLowerCase())
      lastWasAgent = true
      continue
    }
    lastWasAgent = false
    if (!current) continue
    if (field === 'allow') current.rules.push({ allow: true, path: value || '/' })
    else if (field === 'disallow') current.rules.push({ allow: false, path: value })
  }

  return { groups, sitemaps }
}

function bestRule(groups: RobotsGroup[], path: string): RobotsRule | null {
  let best: RobotsRule | null = null
  for (const group of groups) {
    for (const rule of group.rules) {
      if (!rule.path || !path.startsWith(rule.path)) continue
      if (!best || rule.path.length > best.path.length) best = rule
      else if (rule.path.length === best.path.length && rule.allow) best = rule
    }
  }
  return best
}

/**
 * Specific user-agent groups win over `*`, as in the robots.txt spec. Within
 * the matching groups the longest rule wins and `Allow` breaks a tie.
 */
export function isPathAllowed(file: RobotsFile, agent: string, path = '/'): boolean {
  const name = agent.toLowerCase()
  const specific = file.groups.filter((group) => group.agents.includes(name))
  const groups =
    specific.length > 0 ? specific : file.groups.filter((group) => group.agents.includes('*'))
  const rule = bestRule(groups, path)
  return rule ? rule.allow : true
}
