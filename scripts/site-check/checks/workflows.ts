import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { listFiles, type SiteContext } from '../context'

const SITE_GATE_USES = /uses:\s*\S*\/site\.yml@\S+/
const FOREIGN_TOOL = /\b(npm|npx|yarn|pnpm)\b/i
const REQUIRED_GATE = 'uses: wefaber/.github/.github/workflows/site.yml@main'

function workflowFiles(ctx: SiteContext): string[] {
  const dir = join(ctx.root, '.github', 'workflows')
  return listFiles(dir).filter((file) => /\.ya?ml$/.test(file))
}

function readWorkflow(ctx: SiteContext, file: string): string {
  return readFileSync(join(ctx.root, '.github', 'workflows', file), 'utf8')
}

function triggerIssues(text: string): string[] {
  const issues: string[] = []
  if (!/(^|\n)\s*pull_request\s*:/.test(text)) issues.push('must run on pull_request')
  if (!/(^|\n)\s*push\s*:/.test(text)) issues.push('must run on push')
  if (!/\bmain\b/.test(text)) issues.push('push trigger must include main')
  if (!/permissions:\s*\n\s*contents:\s*read\b/.test(text)) {
    issues.push('must declare permissions: contents: read')
  }
  return issues
}

function checkSiteGateCall(ctx: SiteContext): void {
  const callers = workflowFiles(ctx).filter((file) => SITE_GATE_USES.test(readWorkflow(ctx, file)))
  ctx.reporter.expect(
    'workflows',
    callers.length > 0,
    {
      id: 'workflows/site-gate-called',
      target: '.github/workflows',
      message: `Shared site gate is called by ${callers.join(', ')}`,
    },
    {
      id: 'workflows/site-gate-called',
      target: '.github/workflows',
      message: 'No workflow calls the shared site gate',
      expected: `a job with "${REQUIRED_GATE}"`,
      found: 'none',
    },
  )
  for (const file of callers) {
    const issues = triggerIssues(readWorkflow(ctx, file))
    ctx.reporter.expect(
      'workflows',
      issues.length === 0,
      {
        id: 'workflows/site-gate-triggers',
        target: `.github/workflows/${file}`,
        message: 'Site gate workflow runs on PRs and main with a read-only token',
      },
      {
        id: 'workflows/site-gate-triggers',
        target: `.github/workflows/${file}`,
        message: issues.join('; '),
        expected: 'pull_request + push main triggers and permissions: contents: read',
        found: issues.join('; ') || 'none',
      },
    )
  }
}

function checkBunOnly(ctx: SiteContext): void {
  const offenders: string[] = []
  for (const file of workflowFiles(ctx)) {
    const text = readWorkflow(ctx, file)
    text.split(/\r?\n/).forEach((line, index) => {
      if (line.trimStart().startsWith('#')) return
      if (FOREIGN_TOOL.test(line)) offenders.push(`${file}:${index + 1}`)
    })
  }
  ctx.reporter.expect(
    'workflows',
    offenders.length === 0,
    {
      id: 'workflows/bun-only',
      target: '.github/workflows',
      message: 'Workflows use Bun commands only',
    },
    {
      id: 'workflows/bun-only',
      target: '.github/workflows',
      message: `Workflows call npm, npx, yarn or pnpm: ${offenders.join(', ')}`,
      expected: 'Bun commands only in workflows',
      found: offenders.join(', ') || 'none',
    },
  )
}

export function checkWorkflows(ctx: SiteContext): void {
  checkSiteGateCall(ctx)
  checkBunOnly(ctx)
}
