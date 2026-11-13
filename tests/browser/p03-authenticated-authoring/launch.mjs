// Local preview using only the approved staging project and loopback traffic.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn, spawnSync } from 'node:child_process'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import { syncBuiltinESMExports } from 'node:module'
import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash } from 'node:crypto'

const script = fileURLToPath(import.meta.url)
const root = path.resolve(path.dirname(script), '../../..')
const stageHost = 'zsgpmivauqfsnrqbrgqb.supabase.co'
const loopback = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])
const port = 3153
const publicMriReads = process.env.P08_MRI_PUBLIC_READS === '1' || process.argv.includes('--public-mri-read')
const publicHosts = new Set(['api.grants.gov', 'www.nsf.gov'])
const publicContext = new AsyncLocalStorage()
const nsfCanonical = '/funding/opportunities/mri-major-research-instrumentation-program/nsf27-500/solicitation'
let publicReadIndex = 0
function allowHost(host) {
  assert(loopback.has(host) || host === stageHost || (publicMriReads && publicContext.getStore() && publicHosts.has(host)), `P03 blocked outbound host: ${host}`)
}
function allowUrl(value, options = {}, fromFetch = false) {
  const url = new URL(value)
  if (publicHosts.has(url.hostname)) {
    assert(publicMriReads && fromFetch, 'Public source reads require explicit opt-in and guarded fetch')
    assert(url.protocol === 'https:' && (!url.port || url.port === '443') && !url.username && !url.password && !url.hash, 'Invalid public source URL')
    const headers = new Headers(options.headers)
    assert(!headers.has('authorization') && !headers.has('cookie') && options.credentials === 'omit', 'Public sources require credential-free requests')
    const method = (options.method || 'GET').toUpperCase()
    if (url.hostname === 'api.grants.gov') {
      assert(method === 'POST' && !url.search && ['/v1/api/search2', '/v1/api/fetchOpportunity'].includes(url.pathname), 'Blocked public API endpoint or method')
      assert(typeof options.body === 'string' && Buffer.byteLength(options.body) <= 512, 'Public request body exceeds bounds')
      const body = JSON.parse(options.body)
      assert(body && typeof body === 'object' && !Array.isArray(body), 'Invalid public request body')
      if (url.pathname.endsWith('/search2')) {
        assert.deepEqual(Object.keys(body).sort(), ['keyword', 'oppStatuses', 'rows', 'startRecordNum'])
        assert(body.keyword === 'Major Research Instrumentation' && body.rows === 3 && body.oppStatuses === 'forecasted|posted' && body.startRecordNum === 0, 'Only the approved public MRI search is allowed')
      } else {
        assert.deepEqual(Object.keys(body), ['opportunityId'])
        assert(Number.isSafeInteger(body.opportunityId) && body.opportunityId > 0 && body.opportunityId <= 999999999999, 'Public detail requires a numeric opportunity ID')
      }
    } else {
      const legacy = url.pathname === '/publications/pub_summ.jsp' && [...url.searchParams.keys()].length === 1 && url.searchParams.get('ods_key') === 'nsf27500'
      const canonical = !url.search && ['/ods/nsf27500', nsfCanonical].includes(url.pathname)
      assert(method === 'GET' && options.body == null && (legacy || canonical), 'Blocked NSF publication, query or method')
    }
    return url
  }
  allowHost(url.hostname)
  if (url.hostname === stageHost) {
    assert(url.protocol === 'https:' && (!url.port || url.port === '443'), 'P03 requires staging HTTPS')
    assert(/^\/(auth|rest|storage|realtime)\/v1(?:\/|$)/.test(url.pathname), 'P03 blocked staging service')
  }
  return url
}
function validateRedirect(url, response) {
  if (response.status < 300 || response.status >= 400) return
  assert(publicMriReads && url.hostname === 'www.nsf.gov', 'P03 blocked outbound redirect; inspect target')
  const location = response.headers.get('location')
  assert(location, 'NSF redirect has no location')
  const next = allowUrl(new URL(location, url), { method: 'GET', credentials: 'omit' }, true)
  assert(next.hostname === 'www.nsf.gov', 'NSF redirect must remain on the exact publication')
}
async function capturePublicResponse(url, options, response) {
  if (process.argv.includes('--self-test')) return
  const limit = url.hostname === 'api.grants.gov' ? 512 * 1024 : 1024 * 1024
  const copy = response.clone(), reader = copy.body?.getReader(), chunks = []
  let bytes = 0, complete = true
  if (reader) {
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (bytes + value.byteLength > limit) { complete = false; void reader.cancel().catch(() => {}); break }
        bytes += value.byteLength; chunks.push(Buffer.from(value))
      }
    } finally { reader.releaseLock() }
  }
  const body = Buffer.concat(chunks), checkedAt = new Date().toISOString()
  const directory = path.join(root, '.tmp/mvp-p08/authenticated-case/public-source-reads')
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 })
  const filename = `${process.pid}-${String(++publicReadIndex).padStart(3, '0')}.body`
  fs.writeFileSync(path.join(directory, filename), body, { mode: 0o600 })
  fs.appendFileSync(path.join(directory, 'receipts.jsonl'), JSON.stringify({ checkedAt, url: url.href, method: options.method || 'GET', requestBody: options.body ?? null, status: response.status, location: response.headers.get('location'), bytes, complete, sha256: createHash('sha256').update(body).digest('hex'), bodyFile: filename }) + '\n', { mode: 0o600 })
}
function installGuard(fetchOriginal = globalThis.fetch) {
  globalThis.fetch = async (input, options = {}) => {
    const requestOptions = input instanceof Request ? { method: input.method, headers: input.headers, credentials: input.credentials, ...options } : options
    const url = allowUrl(typeof input === 'string' || input instanceof URL ? input : input.url, requestOptions, true)
    const publicSource = publicHosts.has(url.hostname)
    const dispatch = async () => {
      const response = await fetchOriginal(input, { ...options, redirect: 'manual' })
      if (publicSource) await capturePublicResponse(url, requestOptions, response)
      validateRedirect(url, response)
      return response
    }
    return publicSource ? publicContext.run(true, dispatch) : dispatch()
  }
  for (const httpModule of [http, https]) {
    const requestOriginal = httpModule.request
    httpModule.request = function (input, ...args) {
      if (typeof input === 'string' || input instanceof URL) allowUrl(input)
      else {
        const protocol = input.protocol || (httpModule === https ? 'https:' : 'http:')
        const host = input.hostname || input.host || 'localhost'
        allowUrl(`${protocol}//${host}${input.port ? `:${input.port}` : ''}${input.path || '/'}`)
      }
      return requestOriginal.call(this, input, ...args)
    }
    httpModule.get = function (...args) { const request = httpModule.request(...args); request.end(); return request }
  }
  const connectOriginal = net.Socket.prototype.connect
  net.Socket.prototype.connect = function (...args) {
    const values = Array.isArray(args[0]) ? args[0] : args
    const options = values[0]
    assert(typeof options !== 'string' && !options?.path, 'P03 blocked Unix socket')
    allowHost(typeof options === 'object' ? options.host || 'localhost' : typeof values[1] === 'string' ? values[1] : 'localhost')
    return connectOriginal.apply(this, args)
  }
  syncBuiltinESMExports()
}

if (process.env.P03_STAGING_CHILD === '1') {
  installGuard()
} else if (process.argv.includes('--self-test')) {
  allowUrl(`https://${stageHost}/rest/v1/organizations`)
  allowUrl('http://localhost:3153/workspace')
  assert.throws(() => allowUrl(`https://${stageHost}/functions/v1/send`))
  let dispatched = 0
  let reply = () => new Response('offline', { status: 200 })
  installGuard(async (_input, options) => { assert.equal(options.redirect, 'manual'); dispatched++; return reply() })
  await assert.rejects(fetch('https://vswzhuwjtgzrkxknrmxu.supabase.co/rest/v1/organizations'))
  assert.throws(() => https.request('https://api.stripe.com/v1/customers'))
  assert.throws(() => net.connect({ host: 'api.openai.com', port: 443 }))
  assert.throws(() => net.connect({ host: 'www.nsf.gov', port: 443 }))
  assert.throws(() => https.request(`https://www.nsf.gov${nsfCanonical}`))
  const search = 'https://api.grants.gov/v1/api/search2'
  const detail = 'https://api.grants.gov/v1/api/fetchOpportunity'
  const get = { method: 'GET', credentials: 'omit' }
  const post = { method: 'POST', credentials: 'omit', body: JSON.stringify({ rows: 3, keyword: 'Major Research Instrumentation', oppStatuses: 'forecasted|posted', startRecordNum: 0 }) }
  const numeric = { method: 'POST', credentials: 'omit', body: JSON.stringify({ opportunityId: 364243 }) }
  const nsf = `https://www.nsf.gov${nsfCanonical}`
  for (const [url, options] of [
    [search, get], [detail, get], [nsf, post], [search + '?extra=1', post], [detail + '/other', numeric],
    ['https://www.nsf.gov/other', get], ['https://www.nsf.gov/ods/nsf23589', get],
    ['https://www.nsf.gov/publications/pub_summ.jsp?ods_key=nsf27500&extra=1', get],
    ['https://www.nsf.gov.evil.test/ods/nsf27500', get], ['http://www.nsf.gov/ods/nsf27500', get],
    ['https://user:secret@www.nsf.gov/ods/nsf27500', get], ['https://www.nsf.gov:8443/ods/nsf27500', get],
    [nsf, { ...get, credentials: 'include' }], [nsf, { ...get, headers: { Cookie: 'secret' } }],
    [nsf, { ...get, headers: { Authorization: 'secret' } }], [search, { ...post, body: JSON.stringify({ private: 'denied' }) }],
    [detail, { ...numeric, body: JSON.stringify({ opportunityId: '364243' }) }], [detail, { ...numeric, body: 'x'.repeat(513) }],
    [search, { ...post, body: JSON.stringify({ rows: 4, keyword: 'Major Research Instrumentation', oppStatuses: 'forecasted|posted', startRecordNum: 0 }) }],
  ]) await assert.rejects(fetch(url, options))
  assert.equal(dispatched, 0, 'Rejected requests must never reach dispatch')
  if (publicMriReads) {
    for (const [url, options] of [[search, post], [detail, numeric], ['https://www.nsf.gov/publications/pub_summ.jsp?ods_key=nsf27500', get], ['https://www.nsf.gov/ods/nsf27500', get], [nsf, get]]) await fetch(url, options)
    assert.equal(dispatched, 5)
    for (const location of ['https://api.openai.com/denied', '/ods/nsf23589', '/other', 'https://user:secret@www.nsf.gov/ods/nsf27500']) {
      reply = () => new Response(null, { status: 302, headers: { location } })
      await assert.rejects(fetch(nsf, get))
    }
    reply = () => new Response(null, { status: 302, headers: { location: '/ods/nsf27500' } })
    const before = dispatched
    assert.equal((await fetch(nsf, get)).status, 302)
    assert.equal(dispatched, before + 1, 'Approved redirects stay manual')
    await assert.rejects(fetch(search, post), 'API redirects must remain blocked')
    await assert.rejects(fetch(`https://${stageHost}/rest/v1/organizations`), 'Staging redirects must remain blocked')
  } else {
    await assert.rejects(fetch(search, post)); await assert.rejects(fetch(nsf, get))
    assert.equal(dispatched, 0, 'Default mode must not dispatch public reads')
  }
  assert.throws(() => net.connect({ host: 'www.nsf.gov', port: 443 }))
  console.log(JSON.stringify({ checks: 'P03 egress checks passed', publicMriReads, offlineDispatches: dispatched, networkDispatched: false }))
} else if (process.argv.includes('--help')) {
  console.log('Use --self-test for offline egress checks (also --public-mri-read to test opt-in). Use --start after P10 clearance; add --public-mri-read only for approved MRI source reads. Staging only; AI/providers disabled; no Docker.')
} else {
  assert(process.argv.includes('--start'), 'Explicit --start required')
  assert(Number(process.versions.node.split('.')[0]) === 22, 'Node 22 required')
  assert(!fs.readdirSync(root).some(name => /^\.env(?:\.|$)/.test(name)), 'Environment files could inject unapproved providers')
  const lane = path.join(root, '.tmp/p03-document-collaboration')
  const proof = JSON.parse(fs.readFileSync(path.join(lane, 'verification.json'), 'utf8')).stagingAcceptancePreparation
  assert(proof.existingSyntheticIdentityReuse?.loginUsable, 'Verified synthetic login required')
  const old = path.resolve(root, '../coach-house-platform-particle-system-20261009/.tmp/ch-hosted-staging-20261103')
  const values = JSON.parse(fs.readFileSync(path.join(old, 'app-env.json'), 'utf8'))
  assert.equal(values.NEXT_PUBLIC_SUPABASE_URL, `https://${stageHost}`)
  const env = Object.fromEntries(['HOME', 'TMPDIR', 'LANG', 'USER', 'PATH'].filter(key => process.env[key]).map(key => [key, process.env[key]]))
  for (const [key, role] of [['NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon'], ['SUPABASE_SERVICE_ROLE_KEY', 'service_role']]) {
    const claims = JSON.parse(Buffer.from(values[key].split('.')[1], 'base64url').toString())
    assert.equal(claims.ref, 'zsgpmivauqfsnrqbrgqb'); assert.equal(claims.role, role)
    env[key] = values[key]
  }
  Object.assign(env, {
    NEXT_PUBLIC_SUPABASE_URL: values.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SITE_URL: `http://localhost:${port}`,
    NODE_ENV: 'development', NEXT_TELEMETRY_DISABLED: '1', WORKSPACE_AI_ENABLED: 'false',
    P03_STAGING_CHILD: '1', NODE_OPTIONS: `--import=${script} --max-http-header-size=65536`,
    P08_MRI_PUBLIC_READS: publicMriReads ? '1' : '0',
  })
  const listener = spawnSync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN'])
  assert.equal(listener.status, 1, 'Port occupied or listener check failed; preserve existing process')
  const log = fs.openSync(path.join(lane, 'staging-app-private.log'), 'a', 0o600)
  const child = spawn(process.execPath, [path.join(root, 'node_modules/next/dist/bin/next'), 'dev', '--hostname', 'localhost', '--port', String(port)], { cwd: root, env, stdio: ['ignore', log, log], detached: true })
  await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject) })
  fs.writeFileSync(path.join(lane, 'staging-app-process.json'), JSON.stringify({ pid: child.pid, root, port, target: stageHost, startedAt: new Date().toISOString() }, null, 2) + '\n', { mode: 0o600 })
  child.unref()
  console.log(JSON.stringify({ pid: child.pid, url: `http://localhost:${port}`, target: stageHost, aiEnabled: false, publicMriReads }))
}
