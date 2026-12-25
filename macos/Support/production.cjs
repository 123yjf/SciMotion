'use strict'
const fs = require('node:fs'),
  path = require('node:path')
const { execFileSync } = require('node:child_process')
const { failed, fingerprint } = require('./gateway.cjs')
const { Receipts, directory } = require('./receipts.cjs')
const join = path.join
const round = (x) => Number(x.toFixed(3))
function timecodeParts(doc) {
  const total = doc.parts.reduce((v, p) => v + p.seconds, 0)
  if (!Number.isFinite(total) || total <= 0 || total > 600) throw failed('timeline')
  // The author may rely on exact scene boundaries, including the silence
  // between cues. Keep valid parts untouched instead of optimizing their length.
  if (
    doc.parts.every(
      (p) =>
        p.seconds > 0 &&
        p.seconds <= 38 &&
        p.cues.length &&
        Math.abs(p.seconds * 10 - Math.round(p.seconds * 10)) < 0.001,
    )
  )
    return doc.parts
  const all = []
  let at = 0
  for (const p of doc.parts) {
    for (const [start, end, text] of p.cues) all.push([round(at + start), round(at + end), text])
    at += p.seconds
  }
  const groups = []
  let start = 0
  for (let i = 0; i < all.length; ) {
    let end = total,
      j = all.length
    if (total - start > 38) {
      const options = []
      for (let k = i + 1; k < all.length; k++) {
        const b = Math.ceil((all[k - 1][1] - 0.00001) * 10) / 10
        if (b > all[k][0] + 0.0001 || b - start < 15 || b - start > 55 || total - b < 12) continue
        const t = Math.round((b + all[k][0]) * 5) / 10
        options.push([Math.abs(t - start - 28), k, t])
      }
      if (options.length) [, j, end] = options.sort((a, b) => a[0] - b[0])[0]
    }
    if (
      end - start > 100 ||
      !all[i] ||
      Math.abs((end - start) * 10 - Math.round((end - start) * 10)) > 0.001
    )
      throw failed('timeline')
    groups.push({
      seconds: round(end - start),
      cues: all.slice(i, j).map(([a, b, t]) => [round(a - start), round(b - start), t]),
    })
    i = j
    start = end
  }
  if (!groups.length) throw failed('timeline')
  return groups
}
function prepare(doc, mode) {
  const grouped = timecodeParts(doc)
  if (grouped !== doc.parts && doc.sceneSeconds == null)
    doc.sceneSeconds = doc.parts.map((p) => p.seconds)
  doc.parts = grouped.map((p, i) => ({ ...p, file: 'audio/voice-' + (i + 1) + '.wav' }))
  if (mode === 'full') {
    doc.music = 'audio/score.wav'
    doc.musicLUFS = -30
  } else delete doc.music
  return doc
}
function tracks(doc, mode, voice) {
  const tasks = doc.parts.map((p, index) => {
    const transcript = p.cues.map(([start, end, text]) => ({ start, end, text }))
    const script = transcript.map((t) => [t.start, t.end, t.text])
    return {
      role: 'voice',
      index,
      output: p.file,
      seconds: p.seconds,
      text: fingerprint([script, p.seconds]),
      op: 'extend_audio',
      args: {
        voice_id: voice,
        seconds: p.seconds,
        caption: {
          language: 'zh',
          description:
            '全程由同一人用标准普通话连贯讲述，音色、音高与语速自然稳定。提问和解答保持同一个声音。录音棚近讲干声，按标注时间逐句读准，停顿自然，末字完整。',
        },
        transcript,
      },
    }
  })
  if (mode === 'full') {
    const seconds = round(doc.parts.reduce((v, p) => v + p.seconds, 0))
    tasks.push({
      role: 'music',
      index: 0,
      seconds,
      op: 'generate_audio',
      output: doc.music,
      text: fingerprint(['score', seconds]),
      args: {
        seconds: Math.min(90, seconds),
        caption: {
          description:
            'Original instrumental music under a science demonstration. Warm, curious and understated, 96 BPM. Quiet plucked strings, soft felt piano and gentle shaker. Maintain a clear, even pulse and light variations all the way to the end. A tiny cadence only in the last second. No vocals, no long pauses, no early fade.',
        },
      },
    })
  }
  return tasks
}
const rate = 48000
function decode(f, bin) {
  return execFileSync(
    bin,
    [
      '-v',
      'error',
      '-nostdin',
      '-i',
      f,
      '-vn',
      '-ar',
      String(rate),
      '-ac',
      '2',
      '-f',
      's16le',
      'pipe:1',
    ],
    { maxBuffer: 36000000, stdio: ['ignore', 'pipe', 'ignore'] },
  )
}
function windows(buf) {
  const bins = [],
    n = rate * 0.05
  for (let offset = 0; offset < buf.length; offset += n * 4) {
    let ss = 0
    const end = Math.min(buf.length, offset + n * 4)
    for (let i = offset; i + 1 < end; i += 2) ss += buf.readInt16LE(i) ** 2
    bins.push(Math.sqrt(ss / ((end - offset) / 2)) / 32768)
  }
  return bins
}
function measure(samples) {
  const bins = windows(samples)
  const floor = Math.max(0.0018, Math.max(0, ...bins) * 0.012)
  const active = bins.map((x) => x >= floor)
  const first = active.indexOf(true),
    last = active.lastIndexOf(true)
  if (first < 0 || last <= first) throw failed('silent')
  return {
    bins,
    active,
    first: first * 0.05,
    end: (last + 1) * 0.05,
    tail: round((active.length - 1 - last) * 0.05),
  }
}
// Repeat complete bars in an existing instrumental with a one-second cosine
// crossfade. Keep both ends of the original, and never synthesize a replacement.
function fillMusic(buf, seconds, info) {
  const total = Math.round(seconds * rate),
    end = Math.min(buf.length / 4, Math.floor(info.end * rate))
  if (end >= total - 1.2 * rate && buf.length / 4 >= total) return buf.subarray(0, 4 * total)
  if (end < 4 * rate || info.end - info.first < 3) throw failed('silent')
  const bar = rate * 2.5,
    fade = rate
  const offset = Math.min(Math.round((info.first + 0.2) * rate), end - rate * 3)
  let stride = Math.floor((end - offset - fade) / bar) * bar
  if (stride < bar) stride = end - offset - fade
  if (stride <= fade) throw failed('silent')
  const out = Buffer.alloc(4 * total)
  buf.copy(out, 0, 0, 4 * Math.min(end, total))
  for (let edge = end; edge < total; edge += stride) {
    const start = edge - fade
    for (let i = 0; i < Math.min(fade, total - start); i++) {
      const alpha = 0.5 - 0.5 * Math.cos((i * Math.PI) / fade)
      for (const ch of [0, 2]) {
        const at = (start + i) * 4 + ch
        out.writeInt16LE(
          Math.round(out.readInt16LE(at) * (1 - alpha) + out.readInt16LE(at - stride * 4) * alpha),
          at,
        )
      }
    }
    out.copy(out, edge * 4, (edge - stride) * 4, Math.min(edge, total - stride) * 4)
  }
  return out
}
function renderTrack(track, file, target, bin) {
  const pcm = decode(file, bin),
    m = measure(pcm)
  const music = track.role === 'music'
  const repaired = music && (m.end < track.seconds - 1.2 || pcm.length / 4 < track.seconds * rate)
  const audio = music ? fillMusic(pcm, track.seconds, m) : pcm
  if (!music && Math.abs(audio.length / (4 * rate) - track.seconds) > 0.08) throw failed('timeline')
  const issues = []
  if (!music) {
    for (const row of track.args.transcript) {
      const active = m.active
        .slice(Math.floor(row.start * 20), Math.ceil(row.end * 20))
        .filter(Boolean).length
      if (active < Math.min(4, (row.end - row.start) * 6))
        issues.push(
          '第 ' + (track.index + 1) + ' 段在 ' + row.start + ' 秒附近缺少有效人声，请试听。',
        )
    }
    if (m.tail > 2 && m.end < track.args.transcript.at(-1).end - 1)
      issues.push('第 ' + (track.index + 1) + ' 段旁白提前结束，请检查末句。')
  }
  if (music && measure(audio).tail > 1.5) issues.push('配乐末尾有较长静音，请试听。')
  const tmp = target + '.' + process.pid + '.wav'
  try {
    const input = [
      '-nostdin',
      '-v',
      'error',
      '-f',
      's16le',
      '-ar',
      String(rate),
      '-ac',
      '2',
      '-i',
      'pipe:0',
    ]
    if (!music) input.push('-af', 'alimiter=limit=0.84:attack=5:release=60:latency=1:level=0')
    execFileSync(bin, [...input, '-c:a', 'pcm_s16le', tmp], {
      input: audio,
      stdio: ['pipe', 'ignore', 'ignore'],
    })
    fs.renameSync(tmp, target)
  } finally {
    fs.rmSync(tmp, { force: true })
  }
  return { quietTail: m.tail, repaired, issues }
}
function needed(doc, mode, base) {
  if (mode === 'none') return false
  const files = doc.parts.map((x) => x.file)
  if (mode === 'full') files.push(doc.music)
  return files.some(
    (f) =>
      typeof f !== 'string' ||
      !f ||
      path.isAbsolute(f) ||
      f.split(/[\\/]/).includes('..') ||
      !fs.existsSync(join(base, f)) ||
      !fs.lstatSync(join(base, f)).isFile() ||
      fs.statSync(join(base, f)).size <= 44,
  )
}
async function produce({
  api,
  folder,
  src,
  mode,
  voice,
  index,
  retake,
  restore,
  bin,
  report,
  stop,
  doc,
  store = new Receipts(api, { stop }),
}) {
  const tasks = tracks(doc, mode, voice)
  const plan = store.plan(folder, tasks, false, retake || restore ? src : null, retake ? index : -1)
  directory(join(folder, 'audio'))
  const results = Array(tasks.length)
  let submitted = 0
  async function runOne(i) {
    const task = tasks[i],
      role = task.role
    const prefix = role === 'music' ? '配乐' : '旁白 ' + (task.index + 1) + '/' + doc.parts.length
    if (!/^audio\/(voice-\d+|score)\.wav$/.test(task.output || '')) throw failed('missing')
    const progress = (txt) => report(role, prefix + ' · ' + txt)
    if (retake && i !== index) {
      progress('保留原音轨')
      return
    }
    if (retake) fs.rmSync(join(folder, task.output), { force: true })
    try {
      const wav = await store.obtain(plan[i].key, task, {
        allowNew: !restore,
        progress: (txt) => {
          if (txt === '提交一次生成请求') submitted++
          progress(txt)
        },
      })
      if (stop()) throw failed('cancelled')
      results[i] = renderTrack(task, wav, join(folder, task.output), bin)
      progress(results[i].repaired ? '已衔接原配乐，补齐片尾' : '已就绪')
    } catch (e) {
      progress(e.code === 'download' ? '已生成，待取回' : '未完成')
      throw e
    }
  }
  // Voice requests stay ordered. A failed segment cannot trigger paid retries.
  const voices = async () => {
    let downloadIssue
    for (let i = 0; i < doc.parts.length; i++) {
      try {
        await runOne(i)
      } catch (err) {
        if (err.code !== 'download') throw err
        downloadIssue = err
      }
    }
    if (downloadIssue) throw downloadIssue
  }
  const all = await Promise.allSettled([
    voices(),
    ...(mode === 'full' ? [runOne(doc.parts.length)] : []),
  ])
  const error = all.find((s) => s.status === 'rejected')
  if (error) throw error.reason
  return { submitted, tracks: results, issues: results.flatMap((x) => x?.issues || []) }
}
module.exports = {
  timecodeParts,
  prepare,
  tracks,
  measure,
  fillMusic,
  renderTrack,
  needed,
  produce,
}
