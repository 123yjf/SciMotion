// A complete data-driven example. Replace this program for another mechanism.
exports.verify = ({ jobs }) => {
  if (jobs.length !== 2 || jobs.some(([name, n]) => !name || !(n > 0)))
    throw Error('本场景比较两项正时长任务')
  return '串行 ' + (jobs[0][1] + jobs[1][1]) + '，并行 ' + Math.max(...jobs.map((j) => j[1]))
}
exports.prepare = async ({
  ep,
  total,
  grad,
  alpha,
  line,
  step,
  dot,
  tag,
  label,
  rect,
  arrow,
  lerp,
}) => {
  const [a, b] = ep.jobs.map((j) => j[1]),
    sum = a + b,
    span = Math.max(a, b),
    dx = 1240 / sum,
    base = 420
  return (t, chapter, cover) => {
    const now = cover ? total : t,
      blend = step(
        now,
        ep.chapters[1]?.[0] ?? total * 0.4,
        (ep.chapters[1]?.[0] ?? total * 0.4) + 2,
      )
    rect(0, 0, 1920, 1080, 0, grad(0, 0, 1850, 920, '#fffdf4', '#f6eee1'))
    if (cover) label(ep.title, 960, 155, 80, '#102d40', 800, 'center', 1700)
    for (let k = 0; k <= 4; k++) {
      const x = base + (dx * sum * k) / 4
      line(
        [
          [x, 297],
          [x, 750],
        ],
        '#c0cfcb',
        3,
      )
      label(Number(((k * sum) / 4).toFixed(2)), x, 258, 48, '#405b67')
    }
    label(ep.unit, 1775, 257, 37, '#405b67')
    for (const [i, [name, n]] of ep.jobs.entries()) {
      const left = base + (i === 1 ? (1 - blend) * a * dx : 0),
        y = 401 + 218 * i
      const color = i === 0 ? '#137a77' : '#d4582c',
        k = step(now, 0.23 + 2.65 * i, 2.9 + 2.65 * i)
      label(name, base - 65, y, 60, '#163447', 700, 'right', 307)
      rect(left, y - 71, dx * n, 142, 26, color + '20', color, 4)
      if (k > 0) rect(left, y - 71, dx * n * k, 142, 26, color)
      alpha(k, () =>
        label(
          n + ' ' + ep.unit,
          left + (dx * n) / 2,
          y,
          49,
          '#ffffff',
          700,
          'center',
          dx * n * 0.89,
        ),
      )
    }
    const end = base + dx * lerp(sum, span, blend)
    alpha(step(now, 5.44, 6.26), () => {
      line(
        [
          [end, 303],
          [end, 785],
        ],
        '#17364a',
        6,
      )
      dot(end, 782, 10, '#17364a')
      tag(
        blend < 0.6 ? '共 ' + sum + ' ' + ep.unit : '共 ' + span + ' ' + ep.unit,
        end,
        854,
        46,
        '#fff',
        '#17364a',
      )
    })
    alpha(step(now, 12.35, 13.52), () => {
      arrow([1660, 588], [end + 21, 588], '#c5552d', 7, 29)
      label(
        '省 ' + Number((sum - span).toFixed(3)) + ' ' + ep.unit,
        (end + 1660) / 2,
        513,
        47,
        '#b84a26',
        700,
        'center',
        dx * (sum - span) * 0.9,
      )
    })
    return { noTitle: cover }
  }
}
