// Deliberately vulnerable input for `opengrep test`. Never imported, never run.
declare const app: any, db: any, sql: any, req: any, request: Request, url: URL
declare const exec: any, basename: any, redirect: any

export async function shell() {
  // ruleid: house-request-to-shell
  exec(`convert ${req.query.file}`)
  // ruleid: house-request-to-shell
  Bun.spawn(['sh', '-c', url.searchParams.get('cmd') as string])
  // ok: house-request-to-shell
  Bun.spawn(['convert', req.query.file])
}

export async function rawSql() {
  const body: any = await request.json()
  // ruleid: house-request-to-raw-sql
  db.query(`select * from users where id = ${body.id}`)
  // ok: house-request-to-raw-sql
  db.query('select * from users where id = ?').get(body.id)
  // ok: house-request-to-raw-sql
  ;/^[0-9]+$/.exec(body.id)
  // ok: house-request-to-raw-sql
  db.query(`select * from users where id in (${body.ids.map(() => '?').join(',')})`).all(body.ids)
  // ok: house-request-to-raw-sql
  db.query(`select * from users limit ?${body.ids.length + 1}`).all(...body.ids, 10)
}

app.get('/files/:name', ({ params }: any) => {
  // ruleid: house-request-to-file-path
  return Bun.file(`/data/${params.name}`)
})

app.post('/files', async ({ body }: any) => {
  // ok: house-request-to-file-path
  await Bun.write(`/data/${basename(body.name)}`, 'x')
})

app.get('/proxy', async ({ query }: any) => {
  // ruleid: house-request-to-fetch
  await fetch(query.url)
  // ok: house-request-to-fetch
  await fetch('https://example.com/health')
})

export function leave() {
  // ruleid: house-request-to-redirect
  redirect(req.query.next)
  // ok: house-request-to-redirect
  redirect('/home')
}
