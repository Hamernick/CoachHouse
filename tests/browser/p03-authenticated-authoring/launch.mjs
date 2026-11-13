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

const script = fileURLToPath(import.meta.url)
const root = path.resolve(path.dirname(script), '../../..')
const stageHost = 'zsgpmivauqfsnrqbrgqb.supabase.co'
const loopback = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])
const port = 3153
function allowHost(host) {
  assert(loopback.has(host) || host === stageHost, `P03 blocked outbound host: ${host}`)
}
function allowUrl(value) {
  const url = new URL(value)
  allowHost(url.hostname)
  if (url.hostname === stageHost) {
    assert(url.protocol === 'https:' && (!url.port || url.port === '443'), 'P03 requires staging HTTPS')
    assert(/^\/(auth|rest|storage|realtime)\/v1(?:\/|$)/.test(url.pathname), 'P03 blocked staging service')
  }
}
function installGuard() {
  const fetchOriginal = globalThis.fetch
  globalThis.fetch = async (input, options = {}) => {
    allowUrl(typeof input === 'string' || input instanceof URL ? input : input.url)
    const response = await fetchOriginal(input, { ...options, redirect: 'manual' })
    assert(response.status < 300 || response.status >= 400, 'P03 blocked outbound redirect; inspect target')
    return response
  }
  for (const module of [http, https]) {
    const requestOriginal = module.request
    module.request = function (input, ...args) {
      if (typeof input === 'string' || input instanceof URL) allowUrl(input)
      else {
        const protocol = input.protocol || (module === https ? 'https:' : 'http:')
        const host = input.hostname || input.host || 'localhost'
        allowUrl(`${protocol}//${host}${input.port ? `:${input.port}` : ''}${input.path || '/'}`)
      }
      return requestOriginal.call(this, input, ...args)
    }
    module.get = function (...args) { const request = module.request(...args); request.end(); return request }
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
  installGuard()
  await assert.rejects(fetch('https://vswzhuwjtgzrkxknrmxu.supabase.co/rest/v1/organizations'))
  assert.throws(() => https.request('https://api.stripe.com/v1/customers'))
  assert.throws(() => net.connect({ host: 'api.openai.com', port: 443 }))
  console.log('P03 egress checks passed; no network requests dispatched.')
} else if (process.argv.includes('--help')) {
  console.log('Use --self-test for offline egress checks. Use --start after P10 runtime clearance. Staging only; AI/providers disabled; no Docker.')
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
  })
  const listener = spawnSync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN'])
  assert.equal(listener.status, 1, 'Port occupied or listener check failed; preserve existing process')
  const log = fs.openSync(path.join(lane, 'staging-app-private.log'), 'a', 0o600)
  const child = spawn(process.execPath, [path.join(root, 'node_modules/next/dist/bin/next'), 'dev', '--hostname', 'localhost', '--port', String(port)], { cwd: root, env, stdio: ['ignore', log, log], detached: true })
  await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject) })
  fs.writeFileSync(path.join(lane, 'staging-app-process.json'), JSON.stringify({ pid: child.pid, root, port, target: stageHost, startedAt: new Date().toISOString() }, null, 2) + '\n', { mode: 0o600 })
  child.unref()
  console.log(JSON.stringify({ pid: child.pid, url: `http://localhost:${port}`, target: stageHost, aiEnabled: false }))
}
