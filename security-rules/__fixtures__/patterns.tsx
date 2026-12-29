// Deliberately unsafe input for `opengrep test`. Never imported, never run.
declare const cors: any, code: string, html: string, node: HTMLElement

export function dynamic() {
  // ruleid: house-dynamic-code
  eval(code)
  // ruleid: house-dynamic-code
  new Function('a', code)
  // ok: house-dynamic-code
  eval('1 + 1')
}

// ruleid: house-tls-verification-off
export const insecure = { tls: { rejectUnauthorized: false } }
// ok: house-tls-verification-off
export const secure = { tls: { rejectUnauthorized: true } }

// ruleid: house-cors-reflected-with-credentials
cors({ origin: true, credentials: true })
// ok: house-cors-reflected-with-credentials
cors({ origin: ['https://wefaber.net'], credentials: true })

export function markup() {
  // ruleid: house-html-not-literal
  node.innerHTML = html
  // ok: house-html-not-literal
  node.innerHTML = '<p>ready</p>'
  // ruleid: house-html-not-literal
  return <div dangerouslySetInnerHTML={{ __html: html }} />
}

export function secrets() {
  // ruleid: house-weak-random-secret
  const sessionToken = Math.random().toString(36)
  // ok: house-weak-random-secret
  const jitter = Math.random() * 100
  return [sessionToken, jitter]
}
