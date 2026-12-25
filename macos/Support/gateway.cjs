'use strict'
// One ephemeral Codex session. No model turn is used for preflight or Sound calls.
const { spawn, execFileSync } = require('node:child_process')
const { createInterface } = require('node:readline')
const { createHash } = require('node:crypto')
const os = require('node:os')
const fs = require('node:fs')
const https = require('node:https')
const { Transform } = require('node:stream')
const { pipeline } = require('node:stream/promises')
const fingerprint = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const failed = (code) => Object.assign(Error(code), { code })
function login(bin, env) {
  try {
    execFileSync(bin, ['login', 'status'], {
      cwd: os.homedir(),
      env,
      stdio: 'ignore',
      timeout: 12000,
    })
  } catch {
    throw failed('login')
  }
}
function unpack(response) {
  if (response?.isError) throw failed('unavailable')
  if (response?.structuredContent) return response.structuredContent
  try {
    return JSON.parse(response.content.find((c) => c.type === 'text').text)
  } catch {
    throw failed('unavailable')
  }
}
class Gateway {
  constructor(bin, env) {
    this.next = 0
    this.pending = new Map()
    this.process = spawn(bin, ['app-server', '--listen', 'stdio://'], {
      cwd: os.homedir(),
      env,
      stdio: ['pipe', 'pipe', 'ignore'],
    })
    const fail = () => {
      this.closed = true
      for (const cb of this.pending.values()) cb.reject(failed('offline'))
      this.pending.clear()
    }
    this.process.once('error', fail)
    this.process.once('exit', fail)
    this.process.stdin.on('error', fail)
    createInterface({ input: this.process.stdout }).on('line', (line) => {
      let r
      try {
        r = JSON.parse(line)
      } catch {
        return
      }
      if (r.method) {
        // Never answer a permission or login request on the user's behalf.
        if (r.id != null)
          this.send({ id: r.id, error: { code: -32601, message: 'Unsupported request' } })
        return
      }
      const cb = this.pending.get(r.id)
      if (!cb) return
      this.pending.delete(r.id)
      if (r.error) cb.reject(failed('unavailable'))
      else cb.resolve(r.result)
    })
  }
  send(msg) {
    this.process.stdin.write(JSON.stringify(msg) + '\n')
  }
  rpc(method, params, timeout = 40000) {
    if (this.closed) return Promise.reject(failed('offline'))
    const id = ++this.next
    let alarm
    return new Promise((resolve, reject) => {
      alarm = setTimeout(() => {
        this.pending.delete(id)
        reject(failed('timeout'))
      }, timeout)
      this.pending.set(id, { resolve, reject })
      this.send({ method, id, params })
    }).finally(() => clearTimeout(alarm))
  }
  async start({ recovery = false } = {}) {
    await this.rpc('initialize', {
      clientInfo: { name: 'scimotion', title: 'SciMotion', version: '0.2.0' },
      capabilities: { experimentalApi: true },
    })
    this.send({ method: 'initialized' })
    const a = await this.rpc('account/read', {})
    if (!a.account || !(a.userId || a.account.email)) throw failed('login')
    this.owner = fingerprint([a.userId || a.account.email, a.account.workspaceName || ''])
    const session = await this.rpc('thread/start', {
      ephemeral: true,
      cwd: os.homedir(),
      sandbox: 'read-only',
      approvalPolicy: 'never',
    })
    this.id = session.thread.id
    const page = await this.rpc('mcpServerStatus/list', {
      threadId: this.id,
      connectorId: 'connector_openai_audiogen',
      detail: 'toolsAndAuthOnly',
      limit: 100,
    })
    this.tools = page.data.find((s) => s.name === 'codex_apps')?.tools || {}
    if (!this.has('get_audio_result')) throw failed('unavailable')
    this.voices = []
    if (recovery) return
    if (!this.has('extend_audio') || !this.has('list_voices')) throw failed('unavailable')
    let after
    do {
      const raw = unpack(
        await this.call('list_voices', {
          source: 'personal',
          limit: 10,
          ...(after ? { after } : {}),
        }),
      )
      for (const v of raw.voices || []) {
        if (!v.voice_id) continue
        const desc = String(v.description || '')
        const zh = /普通话|中文|mandarin|chinese/i.test(desc)
        if (!zh) continue
        const male = /男声|男性|男子|男士|\b(male|man)\b/i.test(desc)
        this.voices.push({
          id: v.voice_id,
          kind: male ? '男声' : /女声|女性|女士|\bfemale\b/i.test(desc) ? '女声' : '普通话',
        })
      }
      after = raw.next_after
    } while (after && this.voices.length < 100)
    this.voices.reverse().sort((a, b) => Number(b.kind === '男声') - Number(a.kind === '男声'))
  }
  has(op) {
    return !!this.tools?.['sound.' + op]
  }
  call(op, args) {
    if (
      !this.has(op) ||
      !['list_voices', 'extend_audio', 'generate_audio', 'get_audio_result'].includes(op)
    )
      throw failed('unavailable')
    return this.rpc(
      'mcpServer/tool/call',
      { threadId: this.id, server: 'codex_apps', tool: 'sound.' + op, arguments: args },
      op === 'list_voices' ? 30000 : 240000,
    )
  }
  close() {
    this.closed = true
    this.process.stdin.end()
    this.process.kill()
  }
}
// Signed URLs live only in this process. No shell commands, redirects or inherited headers.
function mediaURL(link) {
  const max = link.mimeType === 'audio/wav' ? 116000000 : 10485760
  if (
    link.type !== 'resource_link' ||
    !['audio/wav', 'application/octet-stream'].includes(link.mimeType) ||
    !link.uri?.startsWith('sediment://') ||
    !Number.isSafeInteger(link.size) ||
    link.size <= 0 ||
    link.size > max
  )
    throw failed('invalid')
  let u
  try {
    u = new URL(link._meta['openai/downloadUrl'])
  } catch {
    throw failed('invalid')
  }
  if (
    u.protocol !== 'https:' ||
    u.username ||
    u.password ||
    u.port ||
    !/^sdmnt[a-z0-9]+\.oaiusercontent\.com$/i.test(u.hostname)
  )
    throw failed('invalid')
  return u
}
async function download(link, dest) {
  const url = mediaURL(link)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 140000)
  try {
    const reply = await new Promise((resolve, reject) => {
      const r = https.get(url, { signal: controller.signal, agent: false }, resolve)
      r.on('error', reject)
    })
    if (reply.statusCode !== 200) {
      reply.destroy()
      throw failed(
        [401, 403].includes(reply.statusCode)
          ? 'denied'
          : reply.statusCode >= 300 && reply.statusCode < 400
            ? 'invalid'
            : 'transport',
      )
    }
    let count = 0
    const bounded = new Transform({
      transform(chunk, enc, done) {
        count += chunk.length
        if (count > link.size) return done(failed('invalid'))
        done(null, chunk)
      },
    })
    await pipeline(reply, bounded, fs.createWriteStream(dest, { flags: 'wx', mode: 0o600 }))
    if (count !== link.size) throw failed('transport')
  } catch (e) {
    if (['denied', 'invalid'].includes(e.code)) throw e
    if (['EPERM', 'EACCES', 'ENOSPC'].includes(e.code)) throw failed('disk')
    throw failed('transport')
  } finally {
    clearTimeout(timer)
  }
}
module.exports = { Gateway, login, fingerprint, failed, download, mediaURL }
