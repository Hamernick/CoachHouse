// Reuse the explicitly approved synthetic staging sessions. No account creation.
const fs = require('node:fs/promises')
const path = require('node:path')
const assert = require('node:assert/strict')
const { chromium } = require('@playwright/test')
const { createServerClient } = require('@supabase/ssr')
const root = path.resolve(__dirname, '../../..')
const lane = path.join(root, '.tmp/p03-document-collaboration')
const host = 'zsgpmivauqfsnrqbrgqb.supabase.co'
async function openAcceptance() {
  const read = async file => JSON.parse(await fs.readFile(file, 'utf8'))
  const env = await read(path.resolve(root, '../coach-house-platform-particle-system-20261009/.tmp/ch-hosted-staging-20261103/app-env.json'))
  assert.equal(env.NEXT_PUBLIC_SUPABASE_URL, `https://${host}`)
  const actors = await read(path.join(lane, 'reused-identities-sessions-private.json'))
  const fixture = await read(path.join(lane, 'reused-fixture-private.json'))
  assert(fixture.created, 'Independently verified synthetic fixture required')
  const browser = await chromium.launch({ headless: true })
  const contexts = {}, pages = {}, blocked = []
  try {
    for (const actor of actors) {
      let cookies = []
      const client = createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
        cookies: { getAll: () => cookies, setAll: items => { cookies = items } },
        global: { fetch: (input, options) => {
          const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
          assert(url.origin === `https://${host}` && url.pathname.startsWith('/auth/v1/'))
          return fetch(input, { ...options, redirect: 'error' })
        } },
      })
      const result = await client.auth.setSession(actor.session)
      assert(!result.error && result.data.user.id === actor.id, `${actor.role} session unavailable`)
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' })
      await context.route('**/*', route => {
        const url = new URL(route.request().url())
        const local = url.origin === 'http://localhost:3153'
        const staging = url.origin === `https://${host}` && /^\/(auth|rest|storage|realtime)\/v1(?:\/|$)/.test(url.pathname)
        if (local || staging) return route.continue()
        blocked.push({ origin: url.origin, method: route.request().method() })
        return route.abort()
      })
      await context.addCookies(cookies.map(cookie => ({ name: cookie.name, value: cookie.value, url: 'http://localhost:3153', sameSite: 'Lax' })).concat([
        { name: 'coach_house_active_org', value: fixture.orgId, url: 'http://localhost:3153', sameSite: 'Lax' },
      ]))
      contexts[actor.role] = context
      pages[actor.role] = await context.newPage()
    }
    return { browser, contexts, pages, blocked, fixture, lane }
  } catch (error) {
    await browser.close()
    throw error
  }
}
module.exports = { openAcceptance }
