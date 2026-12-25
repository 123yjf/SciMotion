'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { Receipts, lock, parse } = require('../../macos/Support/receipts.cjs')
const { fingerprint, failed, mediaURL } = require('../../macos/Support/gateway.cjs')
const {
  measure,
  fillMusic,
  prepare,
  tracks,
  needed,
} = require('../../macos/Support/production.cjs')
const sample = { op: 'extend_audio', args: { seconds: 20 } }
const key = fingerprint([sample.op, sample.args])
const audio = Buffer.from('RIFF0000WAVEtest')
const id = 'synthetic-clip'
const receipt = {
  content: [
    { type: 'text', text: 'Task ID: ' + id },
    ...['audio/wav', 'application/octet-stream'].map((mimeType) => ({
      mimeType,
      type: 'resource_link',
      uri: 'sediment://test',
      size: audio.length,
    })),
  ],
}
function env(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scimotion-test-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const state = { calls: [], successful: [], root, failures: 0 }
  const api = {
    owner: 'account-A',
    call: async (op, args) => {
      state.calls.push(op)
      if (op === 'get_audio_result') assert.equal(args.task_id, id)
      return state.response ? state.response(op) : receipt
    },
  }
  const transfer = async (link, dest) => {
    if (link.mimeType === 'audio/wav' && state.failures-- > 0) throw failed('transport')
    state.successful.push(link.mimeType)
    fs.writeFileSync(dest, audio)
  }
  state.store = () => new Receipts(api, { root, transfer, wait: async () => {} })
  return state
}
test('interrupted download recovers the original WAV, not a second generation', async (t) => {
  const st = env(t)
  st.failures = 1
  const f = await st.store().obtain(key, sample, { allowNew: true })
  assert.deepEqual(fs.readFileSync(f), audio)
  assert.deepEqual(st.calls, ['extend_audio', 'get_audio_result'])
  assert.deepEqual(st.successful, ['application/octet-stream', 'audio/wav'])
  await st.store().obtain(key, sample, { allowNew: true })
  assert.equal(st.calls.length, 2)
})
test('restart reuses the saved receipt after a sustained outage', async (t) => {
  const st = env(t)
  st.failures = 2
  await assert.rejects(st.store().obtain(key, sample, { allowNew: true }), { code: 'download' })
  const f = await st.store().obtain(key, sample)
  assert.equal(st.calls.filter((x) => x === 'extend_audio').length, 1)
  assert.equal(st.successful.filter((x) => x === 'application/octet-stream').length, 1)
  assert.equal(fs.statSync(path.join(path.dirname(f), 'receipt.json')).mode & 0o777, 0o600)
  fs.writeFileSync(f, 'corrupt')
  assert.deepEqual(fs.readFileSync(await st.store().obtain(key, sample)), audio)
  assert.equal(st.calls.filter((x) => x === 'extend_audio').length, 1)
})
test('no automatic resubmission if the server accepted a request but the reply was lost', async (t) => {
  const st = env(t)
  st.response = () => {
    throw Error('disconnected')
  }
  for (let i = 0; i < 2; i++)
    await assert.rejects(st.store().obtain(key, sample, { allowNew: true }), { code: 'ambiguous' })
  assert.equal(st.calls.length, 1)
})
test('simultaneous calls cannot both submit the same audio', async (t) => {
  const st = env(t)
  const results = await Promise.allSettled(
    [1, 2].map(() => st.store().obtain(key, sample, { allowNew: true })),
  )
  assert.deepEqual(results.map((x) => x.status).sort(), ['fulfilled', 'rejected'])
  assert.equal(results.find((x) => x.reason).reason.code, 'busy')
  assert.deepEqual(st.calls, ['extend_audio'])
})
test('orphaned worker lock is released without overwriting an active lock', (t) => {
  const st = env(t),
    file = path.join(st.root, 'worker.lock')
  fs.writeFileSync(file, JSON.stringify({ pid: 2147483646 }))
  const unlock = lock(file)
  assert.throws(() => lock(file), { code: 'busy' })
  unlock()
  assert.equal(fs.existsSync(file), false)
})
test('blocked and unconfirmed requests stop, even after reopening', async (t) => {
  for (const reason of ['moderation_blocked', 'unconfirmed', 'failed']) {
    const st = env(t)
    st.response = () => ({ content: [{ type: 'text', text: reason }] })
    for (let i = 0; i < 2; i++)
      await assert.rejects(st.store().obtain(key, sample, { allowNew: true }))
    assert.equal(st.calls.length, 1)
  }
})
test('pending uses only the status API and lookup errors stop polling', async (t) => {
  const st = env(t)
  st.response = (op) =>
    op === 'get_audio_result'
      ? receipt
      : { structuredContent: { status: 'pending', task_id: id, poll_after_seconds: 3 } }
  await st.store().obtain(key, sample, { allowNew: true })
  assert.deepEqual(st.calls, ['extend_audio', 'get_audio_result'])
  const bad = env(t)
  bad.response = (op) => {
    if (op === 'extend_audio') return { structuredContent: { status: 'unknown', task_id: id } }
    throw Error('offline')
  }
  await assert.rejects(bad.store().obtain(key, sample, { allowNew: true }), {
    code: 'lookupFailed',
  })
  await assert.rejects(bad.store().obtain(key, sample), { code: 'lookupFailed' })
  assert.deepEqual(bad.calls, ['extend_audio', 'get_audio_result'])
})
test('recovery refuses a new project and refuses edited text', async (t) => {
  const st = env(t),
    repo = st.store()
  await assert.rejects(repo.obtain(key, sample), { code: 'missing' })
  repo.plan('original', [{ ...sample, text: 'hello' }], false)
  assert.throws(() => repo.plan('original', [{ text: 'other' }], true), { code: 'missing' })
  assert.equal(st.calls.length, 0)
})
test('download accepts only authenticated service resources on HTTPS media hosts', () => {
  const item = {
    ...receipt.content[1],
    _meta: { 'openai/downloadUrl': 'https://example.org/mock.wav' },
  }
  assert.throws(() => mediaURL(item), { code: 'invalid' })
  assert.equal(parse(receipt).id, id)
})
test('timing is preserved when a long track is segmented and only a changed passage gets a new key', () => {
  const doc = prepare(
    {
      parts: [
        {
          seconds: 60,
          cues: [
            [0, 5, '一'],
            [25, 29, '二'],
            [31, 34, '三'],
            [51, 59, '四'],
          ],
        },
      ],
    },
    'full',
  )
  const first = tracks(doc, 'full', 'sample')
  assert.equal(doc.parts.length, 2)
  assert.equal(doc.parts[0].seconds + doc.parts[1].cues[0][0], 31)
  doc.parts[1].cues[0][2] = '更正'
  const second = tracks(doc, 'full', 'sample')
  assert.deepEqual(
    first.map((x, i) => fingerprint(x.args) === fingerprint(second[i].args)),
    [true, false, true],
  )
  assert(needed(doc, 'full', os.tmpdir()))
})
test('near-silent music is detected and only the existing recording fills the tail', () => {
  const audio = Buffer.alloc(48000 * 4 * 60)
  assert.throws(() => measure(audio), { code: 'silent' })
  audio.fill(8, 0, 48000 * 4 * 42)
  const before = measure(audio)
  const repaired = fillMusic(audio, 60, before)
  assert.equal(before.tail, 18)
  assert.equal(repaired.length, 48000 * 4 * 60)
  assert.equal(measure(repaired).tail, 0)
})

test('an acknowledged but unstarted job resumes once with the same receipt', async (t) => {
  const st = env(t),
    repo = st.store()
  let n = 0
  repo.api.call = async (op, args) => {
    assert.equal(op, 'extend_audio')
    if (n++ === 0) {
      assert(!args.retry_task_id)
      return { structuredContent: { task_id: id, status: 'unconfirmed' } }
    }
    assert.deepEqual(args, { ...sample.args, retry_task_id: id })
    return receipt
  }
  await repo.obtain(key, sample, { allowNew: true })
  await st.store().obtain(key, sample, { allowNew: true })
  assert.equal(n, 2)
})
test('a retake preserves original keys and refuses unrelated changes', (t) => {
  const repo = env(t).store()
  const original = [
    { ...sample, text: 'left' },
    { ...sample, text: 'right' },
  ]
  const plan = repo.plan('parent', original, false)
  const next = original.map((item) => ({ ...item, args: { ...item.args, voice_id: 'new-option' } }))
  next[1].text = 'revised'
  const revision = repo.plan('child', next, false, 'parent', 1)
  assert.deepEqual(revision[0], plan[0])
  assert.notEqual(revision[1].key, plan[1].key)
  assert.deepEqual(repo.plan('child', next, true), revision)
  next[0].text = 'changed too'
  assert.throws(() => repo.plan('edited', next, false, 'parent', 1), { code: 'missing' })
})
test('callouts stay clear of the moving axis, legends, other callouts and captions', () => {
  const ink = require('../scripts/ink.cjs')
  const p = ink.pen(ink.createCanvas(960, 540).getContext('2d'))
  p.c.scale(0.5, 0.5)
  for (let x = 520; x < 1120; x += 10) {
    p.beginFrame()
    const lines = [[x + 44, 200, x + 44, 890]]
    const a = p.annotate('A', x, 500, { lines, avoid: [[x - 212, 410, 150, 175]] })
    const b = p.annotate('B', x, 500, { lines })
    for (const [l, t, w, h] of [a, b]) {
      assert(l + w < x + 44 || l > x + 44)
      assert(t >= 192 && t + h <= 890)
    }
    assert(a[0] + a[2] < b[0] || b[0] + b[2] < a[0] || a[1] + a[3] < b[1] || b[1] + b[3] < a[1])
  }
  assert.equal(p.hiddenLabels(), 0)
  assert.equal(p.annotate('no space', 780, 530, { avoid: [[60, 192, 1800, 698]] }), null)
  assert.equal(p.hiddenLabels(), 1)
})
test('a missing download keeps the rest of the authorized timeline recoverable', async (t) => {
  const { produce } = require('../../macos/Support/production.cjs')
  const st = env(t),
    store = st.store()
  const doc = prepare(
    {
      parts: [
        {
          seconds: 60,
          cues: [
            [0, 5, '一'],
            [25, 29, '二'],
            [31, 34, '三'],
            [51, 59, '四'],
          ],
        },
      ],
    },
    'full',
  )
  const authorized = []
  store.obtain = async (key, track, { allowNew }) => {
    authorized.push([track.output, allowNew])
    throw failed('download')
  }
  const opts = {
    folder: st.root,
    mode: 'full',
    voice: 'sample',
    report: () => {},
    stop: () => false,
    store,
    doc,
  }
  await assert.rejects(produce(opts), { code: 'download' })
  assert.equal(authorized.length, 3)
  await assert.rejects(
    produce({ ...opts, restore: true, src: st.root, folder: path.join(st.root, 'restore') }),
    { code: 'download' },
  )
  assert.deepEqual(
    authorized.slice(3),
    authorized.slice(0, 3).map(([out]) => [out, false]),
  )
})

test('a second outage while refreshing a confirmed file never creates a new job', async (t) => {
  const st = env(t)
  st.failures = 1
  st.response = (op) => {
    if (op === 'get_audio_result') throw Error('network offline')
    return receipt
  }
  await assert.rejects(st.store().obtain(key, sample, { allowNew: true }), { code: 'download' })
  st.response = () => receipt
  assert.deepEqual(fs.readFileSync(await st.store().obtain(key, sample)), audio)
  assert.deepEqual(st.calls, ['extend_audio', 'get_audio_result', 'get_audio_result'])
})
test('two authored 30 s parts retain their exact cues, attributes and boundaries', () => {
  const part = {
    seconds: 30,
    cues: [
      [0, 4, '问'],
      [24, 26.6, '想'],
      [26.7, 29.6, '答'],
    ],
    marker: 8,
  }
  const input = [part, part]
  const result = prepare({ parts: structuredClone(input) }, 'full')
  assert.deepEqual(
    result.parts.map(({ file, ...rest }) => rest),
    input,
  )
  assert.equal(result.sceneSeconds, undefined)
})
test('long audio is split independently of scene validation and frame preparation', (t) => {
  const { execFileSync } = require('node:child_process')
  const dir = env(t).root
  const p = {
    seconds: 60,
    cues: [
      [0, 5, '一'],
      [25, 29, '二'],
      [31, 34, '三'],
      [51, 59, '四'],
    ],
  }
  const ep = prepare({ title: '测试', fps: 30, parts: [p], chapters: [[0, '测试']] }, 'voice')
  assert.equal(ep.parts.length, 2)
  const dest = path.join(dir, 'episode.json')
  fs.writeFileSync(dest, JSON.stringify(ep))
  fs.writeFileSync(
    path.join(dir, 'scene.cjs'),
    "const verify=ep=>require('node:assert/strict').deepEqual(ep.parts," +
      JSON.stringify([p]) +
      ');exports.verify=verify;exports.prepare=async a=>{verify(a.ep);return ()=>({})}',
  )
  const run = (op) =>
    execFileSync(
      process.execPath,
      [
        path.join(__dirname, '../scripts/studio.cjs'),
        op,
        dir,
        ...(op === 'check' ? ['--silent'] : ['30', '480']),
      ],
      { stdio: 'pipe' },
    )
  run('check')
  run('still')
  ep.sceneSeconds = [26, 34]
  fs.writeFileSync(dest, JSON.stringify(ep))
  assert.throws(() => run('check'))
})
