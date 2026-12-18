export const CATEGORIES = [
  'build',
  'opengraph',
  'favicon',
  'seo',
  'geo',
  'house',
  'workflows',
] as const

export type Category = (typeof CATEGORIES)[number]

export interface CheckResult {
  id: string
  category: Category
  status: 'pass' | 'fail'
  target: string
  message: string
  expected?: string
  found?: string
}

export interface PassInput {
  id: string
  target: string
  message: string
}

export interface FailInput {
  id: string
  target: string
  message: string
  expected?: string
  found?: string
}

export interface SiteCheckReport {
  ok: boolean
  generatedAt: string
  origin: string | null
  dist: string
  summary: {
    total: number
    passed: number
    failed: number
  }
  checks: CheckResult[]
  failures: CheckResult[]
}

export class Reporter {
  readonly checks: CheckResult[] = []

  pass(category: Category, input: PassInput): void {
    this.checks.push({
      id: input.id,
      category,
      status: 'pass',
      target: input.target,
      message: input.message,
    })
  }

  fail(category: Category, input: FailInput): void {
    const result: CheckResult = {
      id: input.id,
      category,
      status: 'fail',
      target: input.target,
      message: input.message,
    }
    if (input.expected !== undefined) result.expected = input.expected
    if (input.found !== undefined) result.found = input.found
    this.checks.push(result)
  }

  /** Records a pass or a fail for a single condition and returns it. */
  expect(category: Category, condition: boolean, pass: PassInput, fail: FailInput): boolean {
    if (condition) this.pass(category, pass)
    else this.fail(category, fail)
    return condition
  }
}

export function buildReport(
  checks: CheckResult[],
  origin: string | null,
  dist: string,
  generatedAt = new Date().toISOString(),
): SiteCheckReport {
  const failures = checks.filter((check) => check.status === 'fail')
  return {
    ok: failures.length === 0 && checks.length > 0,
    generatedAt,
    origin,
    dist,
    summary: {
      total: checks.length,
      passed: checks.length - failures.length,
      failed: failures.length,
    },
    checks,
    failures,
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
