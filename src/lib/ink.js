/* =========================================================================
 * 墨迹度量：文字的位置一律按「墨迹」，不按字身框
 * -------------------------------------------------------------------------
 * SVG 的 dominant-baseline="middle" 取的是 x-height 的一半 —— 既不是字身中心、
 * 更不是墨迹中心。不同字体的 x 高 / 上升部 / 下降部差很多，所以一换字体（原神补全、
 * 汉仪文黑 85W）就整体偏。这里用 canvas 的 actualBoundingBox* 量这串字真实墨迹的
 * 上下左右边界，其它模块只拿它换算坐标，不再各自拍经验系数。
 *
 *   inkDy           单行：y 当**视觉中心**，反推字母基线该落在哪
 *   inkBlock        多行块共用的 asc / desc（每行各算各的，行距会被墨迹差异拉开）
 *   baselineForTop  把 y 当**墨迹顶**，反推字母基线（一行一行往下排时用）
 *
 * 按 (内容, 字号, 字体) 缓存。字体装好 / 换掉之后调一次 clearInk()，
 * 否则量到的是回退字体的边界。
 * ========================================================================= */

let ctx = null
const cache = new Map()

const M = () => {
  if (!ctx) ctx = document.createElement('canvas').getContext('2d')
  return ctx
}

export function inkBox(content, size, font) {
  const s = String(content ?? '')
  const key = `${size}|${font || ''}|${s}`
  const hit = cache.get(key)
  if (hit) return hit

  let box = { asc: 0, desc: 0, left: 0, width: 0 }
  try {
    const c = M()
    c.font = `${size}px ${font || 'system-ui, sans-serif'}`
    const m = c.measureText(s)
    const asc = m.actualBoundingBoxAscent
    const desc = m.actualBoundingBoxDescent
    const left = m.actualBoundingBoxLeft
    box = {
      asc: Number.isFinite(asc) ? asc : 0,
      desc: Number.isFinite(desc) ? desc : 0,
      left: Number.isFinite(left) ? left : 0,
      width: m.width,
    }
  } catch {
    /* 老浏览器没有 actualBoundingBox：退回 0，等于按字母基线摆 */
  }
  cache.set(key, box)
  return box
}

/* 多行块：所有行共用一份（行的墨迹差会让行距看着一行一个样） */
export function inkBlock(lines, size, font) {
  let asc = 0
  let desc = 0
  for (const l of lines) {
    const b = inkBox(l, size, font)
    if (b.asc > asc) asc = b.asc
    if (b.desc > desc) desc = b.desc
  }
  return { asc, desc }
}

/* y 当视觉中心（单行） */
export const inkDy = (content, size, font) => {
  const b = inkBox(content, size, font)
  return (b.asc - b.desc) / 2
}

/* y 当「墨迹顶」→ 字母基线 */
export const baselineForTop = (lines, size, font, top) => top + inkBlock(lines, size, font).asc

export function clearInk() {
  cache.clear()
}
