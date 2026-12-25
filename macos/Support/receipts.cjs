'use strict'
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path')
const { randomUUID, createHash } = require('node:crypto')
const { setTimeout: delay } = require('node:timers/promises')
const { fingerprint, download, failed } = require('./gateway.cjs')
const join = path.join
const vault = join(os.homedir(), 'Library', 'Application Support', 'SciMotion', 'Sound')
const fileHash = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
function directory(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  if (!fs.lstatSync(dir).isDirectory()) throw failed('disk')
  fs.chmodSync(dir, 0o700)
  return dir
}
function save(file, value) {
  const tmp = file + '.' + randomUUID()
  const fd = fs.openSync(tmp, 'wx', 0o600)
  try {
    fs.writeFileSync(fd, JSON.stringify(value))
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
  fs.renameSync(tmp, file)
}
function read(file) {
  try {
    if (!fs.lstatSync(file).isFile()) throw failed('disk')
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (e) {
    if (e.code === 'ENOENT') return null
    throw failed('disk')
  }
}
// Atomic link acquires a fully initialized lock. Only its owner removes it.
function lock(file) {
  const tmp = file + '.' + randomUUID()
  save(tmp, { pid: process.pid })
  const ino = fs.statSync(tmp).ino
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        fs.linkSync(tmp, file)
        return () => {
          if (fs.existsSync(file) && fs.statSync(file).ino === ino) fs.unlinkSync(file)
        }
      } catch (e) {
        if (e.code !== 'EEXIST') throw e
        const owner = read(file)
        if (!owner || !Number.isSafeInteger(owner.pid)) throw failed('busy')
        try {
          process.kill(owner.pid, 0)
          throw failed('busy')
        } catch (err) {
          if (err.code !== 'ESRCH') throw failed('busy')
        }
        const stale = file + '.stale-' + owner.pid
        try {
          fs.linkSync(file, stale)
        } catch {
          throw failed('busy')
        }
        try {
          if (read(stale)?.pid !== owner.pid) throw failed('busy')
          fs.unlinkSync(file)
        } finally {
          fs.unlinkSync(stale)
        }
      }
    }
    throw failed('busy')
  } finally {
    fs.unlinkSync(tmp)
  }
}
function parse(reply) {
  const body = reply?.structuredContent || {}
  const message = (reply?.content || [])
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('\n')
  const raw = String(
    body.task_id ||
      message.match(/(?:task[ _-]?id["'\s]*[:=]\s*["'`]?)([a-z0-9_-]{6,})/i)?.[1] ||
      '',
  )
  const id = /^[a-zA-Z0-9_-]{6,160}$/.test(raw) ? raw : null
  const links = (reply?.content || []).filter((b) => b.type === 'resource_link')
  const status = String(body.status || '') + ' ' + message
  let phase = 'unknown'
  if (/moderation_blocked|policy_violation|\bblocked\b/i.test(status)) phase = 'blocked'
  else if (/\bunconfirmed\b/i.test(status)) phase = 'unconfirmed'
  else if (reply?.isError || /resource_exhausted|\bfailed\b|\bdenied\b/i.test(status))
    phase = 'stopped'
  else if (links.length) phase = 'ready'
  else if (/\bpending\b/i.test(status)) phase = 'pending'
  const wait = Number(
    body.retry_after_seconds ||
      body.poll_after_seconds ||
      status.match(
        /(?:wait|after|in|retry_after_seconds["':]*)\s+(\d+(?:\.\d+)?)\s*(?:seconds?|s\b)/i,
      )?.[1] ||
      20,
  )
  return { id, phase, links, wait: Math.max(2, Number.isFinite(wait) ? wait : 20) }
}
const formats = [
  ['audio/wav', 'wav'],
  ['application/octet-stream', 'dat'],
]
async function artifact(dir, ext, link, transfer) {
  const file = join(dir, 'source.' + ext)
  if (!link) throw failed('transport')
  const tmp = file + '.' + randomUUID()
  try {
    await transfer(link, tmp)
    if (!fs.lstatSync(tmp).isFile() || fs.statSync(tmp).size !== link.size)
      throw failed('transport')
    if (ext === 'wav') {
      const head = Buffer.alloc(12)
      const fd = fs.openSync(tmp, 'r')
      try {
        fs.readSync(fd, head, 0, 12, 0)
      } finally {
        fs.closeSync(fd)
      }
      if (head.toString('ascii', 0, 4) !== 'RIFF' || head.toString('ascii', 8) !== 'WAVE')
        throw failed('invalid')
    }
    fs.renameSync(tmp, file)
    return { size: link.size, sha: fileHash(file) }
  } finally {
    fs.rmSync(tmp, { force: true })
  }
}
function matches(dir, ext, expected) {
  const file = join(dir, 'source.' + ext)
  return !!(
    expected &&
    fs.existsSync(file) &&
    fs.lstatSync(file).isFile() &&
    fs.statSync(file).size === expected.size &&
    fileHash(file) === expected.sha
  )
}
class Receipts {
  constructor(api, { root = vault, transfer = download, wait = delay, stop = () => false } = {}) {
    this.api = api
    this.transfer = transfer
    this.wait = wait
    this.stop = stop
    this.root = directory(join(directory(root), fingerprint(api.owner)))
  }
  plan(file, tracks, restore, previous = null, replace = -1) {
    const dest = join(this.root, 'plan-' + fingerprint(file) + '.json')
    if (restore) {
      const prior = read(dest)
      if (
        !prior ||
        prior.length !== tracks.length ||
        prior.some((v, i) => v.text !== tracks[i].text || !/^[0-9a-f]{64}$/.test(v.key))
      )
        throw failed('missing')
      return prior
    }
    const keys = tracks.map((t) => ({ text: t.text, key: fingerprint([t.op, t.args]) }))
    if (previous) {
      const old = read(join(this.root, 'plan-' + fingerprint(previous) + '.json'))
      if (!old || old.length !== keys.length) throw failed('missing')
      for (let i = 0; i < keys.length; i++) {
        if (i === replace) continue
        if (old[i].text !== keys[i].text || !/^[0-9a-f]{64}$/.test(old[i].key))
          throw failed('missing')
        keys[i] = old[i]
      }
    }
    save(dest, keys)
    return keys
  }
  async obtain(key, track, { allowNew = false, progress = () => {} } = {}) {
    if (!/^[0-9a-f]{64}$/.test(key)) throw failed('invalid')
    const dir = directory(join(this.root, key))
    const release = lock(join(dir, 'lock'))
    try {
      const record = join(dir, 'receipt.json')
      let data = read(record)
      const check = () => {
        if (this.stop()) throw failed('cancelled')
      }
      const write = (fields) => {
        data = { ...data, ...fields }
        save(record, data)
      }
      const pathWav = join(dir, 'source.wav')
      const complete = () => formats.every(([, ext]) => matches(dir, ext, data?.[ext]))
      if (complete()) {
        progress('使用本机已验证的音轨')
        return pathWav
      }
      if (
        [
          'blocked',
          'stopped',
          'ambiguous',
          'lookupFailed',
          'denied',
          'invalid',
          'unconfirmed',
          'resuming',
        ].includes(data?.phase)
      )
        throw failed(data.phase)
      let result
      const accept = (reply, first = false) => {
        const parsed = parse(reply)
        if (data.id && parsed.id && data.id !== parsed.id) {
          write({ phase: 'ambiguous' })
          throw failed('ambiguous')
        }
        const id = data.id || parsed.id
        let phase = parsed.phase
        if (phase === 'unknown' && (!first || !id)) phase = 'ambiguous'
        write({ id, phase, after: Date.now() + (phase === 'pending' ? parsed.wait * 1000 : 0) })
        if (!['unknown', 'ready', 'pending', 'unconfirmed'].includes(phase)) throw failed(phase)
        return parsed
      }
      const lookup = async () => {
        check()
        if (!data.id) throw failed('ambiguous')
        progress('取回原任务，不重新生成')
        let reply
        try {
          reply = await this.api.call('get_audio_result', { task_id: data.id })
        } catch {
          // A transfer lost after confirmed completion remains recoverable.
          // Stop this run. A later explicit recovery may fetch the same files.
          if (['ready', 'saved', 'download'].includes(data.phase)) {
            write({ phase: 'download' })
            throw failed('download')
          }
          write({ phase: 'lookupFailed' })
          throw failed('lookupFailed')
        }
        const parsed = accept(reply)
        if (parsed.phase === 'unconfirmed') {
          write({ phase: 'stopped' })
          throw failed('stopped')
        }
        return parsed
      }
      if (!data) {
        if (!allowNew) throw failed('missing')
        if (key !== fingerprint([track.op, track.args])) throw failed('invalid')
        check()
        // This must be durable before the only potentially billable call.
        write({ phase: 'sending', started: Date.now() })
        progress('提交一次生成请求')
        let reply
        try {
          reply = await this.api.call(track.op, track.args)
        } catch {
          write({ phase: 'ambiguous' })
          throw failed('ambiguous')
        }
        result = accept(reply, true)
        if (data.phase === 'unconfirmed') {
          // Only the service's explicit acknowledgement that the job has not
          // started permits one resume, bound to its existing identifier.
          if (!data.id || Date.now() - data.started >= 600000) {
            write({ phase: 'stopped' })
            throw failed('stopped')
          }
          write({ phase: 'resuming' })
          try {
            reply = await this.api.call(track.op, { ...track.args, retry_task_id: data.id })
          } catch {
            write({ phase: 'ambiguous' })
            throw failed('ambiguous')
          }
          result = accept(reply)
          if (result.phase === 'unconfirmed') {
            write({ phase: 'stopped' })
            throw failed('stopped')
          }
        }
      } else if (!data.id || data.phase === 'sending') throw failed('ambiguous')
      const startedPolling = Date.now()
      const untilReady = async () => {
        while (!result || result.phase !== 'ready') {
          check()
          if (data.phase === 'pending') {
            const ms = Math.max(0, data.after - Date.now())
            if (Date.now() + ms - startedPolling > 960000) throw failed('pending')
            progress('正在生成，已保存任务凭据')
            await this.wait(ms)
          }
          result = await lookup()
        }
      }
      await untilReady()
      for (let pass = 0; pass < 2; pass++) {
        progress(pass ? '补取缺失文件' : '已生成，正在下载')
        let incomplete = false
        for (const [type, ext] of formats) {
          check()
          if (matches(dir, ext, data[ext])) continue
          try {
            const link = result.links.find((l) => l.mimeType === type)
            const info = await artifact(dir, ext, link, this.transfer)
            write({ [ext]: info })
          } catch (e) {
            if (['denied', 'invalid'].includes(e.code)) {
              write({ phase: e.code })
              throw e
            }
            if (e.code !== 'transport') throw failed('disk')
            incomplete = true
          }
        }
        if (!incomplete && complete()) {
          write({ phase: 'saved' })
          progress('音轨已验证')
          return pathWav
        }
        write({ phase: 'download' })
        if (pass || !data.id) throw failed('download')
        progress('下载中断，稍后自动取回')
        await this.wait(2400)
        result = await lookup()
        await untilReady()
      }
      throw failed('download')
    } finally {
      release()
    }
  }
}
module.exports = { Receipts, parse, lock, save, read, directory, vault }
