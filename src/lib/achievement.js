/* =========================================================================
 * 成就制作 · 布局常量与导出
 * -------------------------------------------------------------------------
 * 纯常量 + 纯函数，界面状态全部由 Vue 持有（跟两个封面同一个分工）。
 *
 * 【坐标语义】（跟老工具 public/tools/image-tools.html 里那个 canvas 版一致）
 *   size  字号，px，按底图原尺寸算
 *   x     文字左端（字身起点），底图原尺寸的 px
 *   y     墨迹顶 —— 不是字身框顶、不是基线。见 ./ink.js
 *   换行  一个输入框里手敲回车就是多行：所有行同一个 x，第一行的墨迹顶 = y，
 *         往下一行一行排，不会把上一行顶上去。
 *
 * 【默认值】是照老工具的比例搬过来的（底图宽/高的百分比），所以换一张分辨率
 * 不同的底图也不会跑；定稿后可以改成 px，也可以留着比例。
 * ========================================================================= */

import { svgToPng, urlToDataURL } from './assets.js'

export * from './fonts.js'

export const TEXT1 = '成就达成'

/* 默认布局：底图宽/高的百分比。定稿值就是下面这几条 ——
   在 2137 × 477 的底图上正好是 第一行 95px @ (630, 70)、第二行 120px @ (630, 180)，行距 1.0。
   写成比例是为了底图换分辨率时不跑（p 是像素值，v 是底图尺寸）。 */
const p = (px, v) => px / v
const RATIOS = {
  line1: { size: p(95, 2137), x: p(630, 2137), y: p(70, 477) },
  line2: { size: p(120, 2137), x: p(630, 2137), y: p(180, 477) },
}
const COLORS = { line1: '#C19A6B', line2: '#6E6259' }

/* 行距 = 字号 × 这个值（只有手动换行时用得上） */
export const LINE_H = 1

/* 底图：仓库里的这一张（public/images/gi/achievement/bg.png） */
export const DEFAULT_BG = 'images/gi/achievement/bg.png'
/* 底图还没上传 / 读不到时先用这个尺寸占位（= 仓库里那张 bg.png 的实际尺寸） */
export const FALLBACK = { w: 2137, h: 477 }
/* 导出倍数 */
export const SCALE = 3

/* 按底图尺寸算一套默认布局（lineH 是行距倍数，跟着布局一起走） */
export function defaultLayout(w, h) {
  return {
    lineH: LINE_H,
    line1: {
      size: Math.round(w * RATIOS.line1.size),
      x: Math.round(w * RATIOS.line1.x),
      y: Math.round(h * RATIOS.line1.y),
      color: COLORS.line1,
    },
    line2: {
      size: Math.round(w * RATIOS.line2.size),
      x: Math.round(w * RATIOS.line2.x),
      y: Math.round(h * RATIOS.line2.y),
      color: COLORS.line2,
    },
  }
}

/* 一个输入框 → 若干行（回车换行；空行丢掉） */
export function splitLines(text) {
  return String(text ?? '')
    .split(/\r?\n/)
    .map((t) => t.trim())
    .filter(Boolean)
}

/* 文件名 = 成就名（多行用 _ 接起来）+ 日期戳，按全站规范 */
export function pngName(name) {
  const base = (splitLines(name).join('_') || '成就').replace(/[\\/:*?"<>|]/g, '_')
  return `${base}_${stamp()}.png`
}

export function stamp() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`
}

/* SVG → PNG。跟两个封面同一套路：
   ① 底图烘成 data URL（SVG 当图片渲染时，外部引用会拖脏 canvas、toBlob 直接抛错）
   ② 演示图（调试用）从克隆里摘掉，绝不进导出
   ③ 字体 @font-face 塞进克隆的 <defs>
   ④ 有字体时先出一张小图预热，否则第一次栅格化常常赶在字体加载完之前 */
export async function toPng(svgEl, { width, height, fontCss = '', bgHref = '' } = {}) {
  const clone = svgEl.cloneNode(true)
  clone.querySelector('[data-demo]')?.remove()

  const bg = clone.querySelector('[data-bg]')
  if (bg && bgHref) {
    const data = await urlToDataURL(bgHref)
    bg.setAttribute('href', data)
    bg.removeAttribute('xlink:href')
  }

  if (fontCss) {
    const style = document.createElementNS('http://www.w3.org/2000/svg', 'style')
    style.textContent = fontCss
    const defs = clone.querySelector('defs')
    if (defs) defs.appendChild(style)
    else clone.insertBefore(style, clone.firstChild)
  }

  if (fontCss) {
    await svgToPng(clone, 320, Math.max(1, Math.round((320 * height) / width)))
    await new Promise((r) => setTimeout(r, 150))
  }

  const blob = await svgToPng(clone, width, height)
  return { blob, font: !!fontCss }
}
