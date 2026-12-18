import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { buildContext, normalizeOrigin, originFromSource } from './context'
import { checkFavicon } from './checks/favicon'
import { checkGeo } from './checks/geo'
import { checkHouse } from './checks/house'
import { checkOpengraph } from './checks/opengraph'
import { checkSeo } from './checks/seo'
import { checkWorkflows } from './checks/workflows'
import { buildReport, type Category, type SiteCheckReport } from './types'

export interface RunOptions {
  root?: string
  dist?: string
  origin?: string | null
  only?: Category[]
  now?: Date
}

export function runSiteCheck(options: RunOptions = {}): SiteCheckReport {
  const ctx = buildContext({ root: options.root, dist: options.dist, origin: options.origin })
  const distLabel = options.dist ?? 'dist'
  const now = options.now ?? new Date()
  if (!existsSync(join(ctx.dist, 'index.html'))) {
    ctx.reporter.fail('build', {
      id: 'build/dist',
      target: distLabel,
      message: `Built site not found at ${ctx.dist} (index.html missing); run bun run build first`,
      expected: 'dist/index.html produced by bun run build',
      found: 'missing',
    })
    return buildReport(ctx.reporter.checks, ctx.origin, distLabel, now.toISOString())
  }

  const wants = (category: Category) => !options.only || options.only.includes(category)
  if (wants('opengraph')) checkOpengraph(ctx)
  if (wants('favicon')) checkFavicon(ctx)
  if (wants('seo')) checkSeo(ctx)
  if (wants('geo')) checkGeo(ctx)
  if (wants('house')) checkHouse(ctx)
  if (wants('workflows')) checkWorkflows(ctx)
  return buildReport(ctx.reporter.checks, ctx.origin, distLabel, now.toISOString())
}

export function buildFailureReport(
  message: string,
  options: { root?: string; origin?: string | null; dist?: string; now?: Date } = {},
): SiteCheckReport {
  const distLabel = options.dist ?? 'dist'
  const origin = normalizeOrigin(options.origin) ?? originFromSource(options.root ?? process.cwd())
  return buildReport(
    [
      {
        id: 'build/succeeds',
        category: 'build',
        status: 'fail',
        target: 'bun run build',
        message,
        expected: 'bun run build exits 0',
        found: 'build failed',
      },
    ],
    origin,
    distLabel,
    (options.now ?? new Date()).toISOString(),
  )
}

export function formatReport(report: SiteCheckReport): string {
  const lines = [
    `Site check: ${report.summary.passed} passed, ${report.summary.failed} failed (${report.summary.total} total)`,
  ]
  if (report.failures.length > 0) {
    lines.push('', 'Failures:')
    for (const failure of report.failures) {
      lines.push(
        `  FAIL [${failure.category}] ${failure.id} (${failure.target}): ${failure.message}`,
      )
    }
  }
  return lines.join('\n')
}
