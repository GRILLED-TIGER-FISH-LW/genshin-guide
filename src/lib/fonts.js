/* =========================================================================
 * 字体：清单 / 取字节 / 装进文档 / 内嵌用的 @font-face 文本
 * -------------------------------------------------------------------------
 * 合集封面与视频封面共用，所以留在共享层。
 * 路径一律走站点基址 —— SPA 里相对路径是按仓库根算的，工具页那种 ../../
 * 在这里会跑到域名根外面。
 * ========================================================================= */

import { ref } from 'vue'
import assets from 'virtual:gg-assets'
import { clearInk } from './ink.js'

export const withTs = (url) => `${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`

/* 字体动辄十几兆，URL 上挂时间戳 = 每次进页面都绕过缓存重新下。
   只有「重试」这种明确要跳缓存的时候才加（fetchFontData 的 bust 参数）。 */
const asset = (path) => `${import.meta.env.BASE_URL}${path}`

const MIME = { ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2' }

/* 清单在构建期由 vite.config.js 的 gg-asset-list 扫 public/fonts/ 生成：
   往那个目录丢一个 .ttf 就会出现在下拉里，显示名 = 文件名去后缀。 */
export async function fetchFontList() {
  return assets.fonts.map((f) => ({ name: f.name, file: f.file }))
}

/* 取字体文件 → data URL。失败抛可读的错，交给调用方提示 */
export async function fetchFontData(file, bust = false) {
  const url = asset(`fonts/${encodeURIComponent(file)}`)
  const res = await fetch(bust ? withTs(url) : url)
  if (!res.ok) throw new Error(`HTTP ${res.status} 文件未找到`)
  if ((res.headers.get('content-type') || '').includes('text/html')) {
    throw new Error('服务器返回网页而非字体（可能是 404）')
  }
  const buf = await res.arrayBuffer()
  const mime = MIME[file.split('.').pop().toLowerCase()] ?? 'font/ttf'
  return await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(new Error('数据序列化失败'))
    reader.readAsDataURL(new Blob([buf], { type: mime }))
  })
}

/* 导出的 SVG 是独立文档，摸不到页面的 document.fonts，字体必须内嵌 */
export const fontFaceCss = (name, data) =>
  `@font-face{font-family:'${name}';src:url("${data}");font-display:block}`

let installed = null

/* 装好 / 卸掉字体 = 文字度量变了。
   那些「按文字宽度算位置」的几何都写在 computed 里（胶囊标签、底部签名、一图流的配队标题…），
   而 computed 只认它读过的响应式字段 —— 把 s.fontName 设成同一个值不会触发重算，
   于是成了「重进页面时位置是偏的，动一下 / 删掉再添一个才正」。所以装 / 卸成功都自增一下，
   量过文字的 computed 里读一次 fontRev 就行（不要另建机制，这是唯一入口）。 */
export const fontRev = ref(0)

export async function installFont({ name, data } = {}) {
  dropFont()
  if (!name || !data) return false
  try {
    const face = await new FontFace(name, `url("${data}")`).load()
    document.fonts.add(face)
    installed = face
    fontRev.value += 1
    /* 墨迹缓存按 (内容, 字号, 字体) 存 —— 换了字体必须清，否则量到的是回退字体的边界 */
    clearInk()
    return true
  } catch {
    return false
  }
}

export function dropFont() {
  if (!installed) return
  try {
    document.fonts.delete(installed)
  } catch {
    /* 老浏览器没有 FontFaceSet.delete，忽略即可 */
  }
  installed = null
  fontRev.value += 1
  clearInk()
}
