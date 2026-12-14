import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import Components from 'unplugin-vue-components/vite'
import { ElementPlusResolver } from 'unplugin-vue-components/resolvers'

/* GitHub Pages 的项目页挂在 /genshin-guide/；换到根域名（EdgeOne 之类）时
   构建环境里设 SITE_BASE=/ 即可，代码不用动。 */
const BASE = process.env.SITE_BASE || '/genshin-guide/'

/* -------------------------------------------------------------------------
 * 插件 1：把工具页里的 ../../shared/… 重写成站点绝对路径
 * -------------------------------------------------------------------------
 * 那些相对路径是按「工具页自己的层级」写的。搬进 SPA 后页面在仓库根，
 * ../../ 会跑到域名根外面 —— 缩略图、图片字典、白名单文本会全 404。
 *
 * 工具页的脚本动辄上千行、手机上没法改，所以改在构建期重写。副作用是好的：
 * 老 iframe 页面照样能用，因为绝对路径在「SPA 根目录」和「工具页子目录」
 * 两种布局下都成立。
 *
 * shortcut: 只认「字符串 / url() 一开头就是 ../ 的 shared/」，把 ../ 写在
 *           中途的不管；等工具文件挪进 src/lib/ 之后，收紧匹配条件。
 * ---------------------------------------------------------------------- */
function sharedPathFix() {
  const RE = /(["'`(])(?:\.\.\/)+shared\//g
  return {
    name: 'gg-shared-path-fix',
    enforce: 'pre',
    transform(code, id) {
      const f = id.replace(/\\/g, '/')
      if (!f.includes('/tools/')) return null
      if (!/\.(js|css)$/.test(f)) return null

      const out = code.replace(RE, `$1${BASE}shared/`)
      return out === code ? null : { code: out, map: null }
    },
  }
}

/* -------------------------------------------------------------------------
 * 插件 2：把本仓库自己的两个共享脚本变成构建期虚拟模块
 * -------------------------------------------------------------------------
 *   shared/ui-icons.js            → virtual:gg-icons      （图标路径）
 *   shared/image-loader.js      → virtual:gg-image-lib  （星级底色表）
 *
 * 目的：SPA 侧不再运行时加载这两个脚本、也不依赖 window 全局。
 * 数据源仍是本仓库自己的文件（不是跨仓库），只是读取时机挪到构建期。
 * 读取手法与旧工具页读共享脚本一样：把脚本跑一遍，取 window 上的结果。
 *
 * 两个必须知道的细节：
 *   · image-loader.js 在加载时就会摸 document（推自己的目录），所以要给垫片
 *   · ui-icons.js 的 element / artifact 组存的是路径数据、不是 UI 图标，
 *     这里只收「值是 <svg 开头的字符串」的条目，并顺手剥掉外层 <svg>
 * ---------------------------------------------------------------------- */
const ICONS_ID = 'virtual:gg-icons'
const ICONS_RESOLVED = '\0' + ICONS_ID
const LIB_ID = 'virtual:gg-image-lib'
const LIB_RESOLVED = '\0' + LIB_ID

/* 够 image-loader.js 在加载期跑完的最小 document 垫片 */
const DOC_STUB = {
  getElementsByTagName: () => [{ src: 'https://local/shared/image-loader.js' }],
  createElement: () => ({ getContext: () => null, style: {}, setAttribute() {} }),
  head: { appendChild() {} },
  body: { appendChild() {} },
  addEventListener() {},
  removeEventListener() {},
}

/* 把「挂全局」的共享脚本跑一遍，返回它写到 window 上的东西 */
function runSharedScript(file) {
  const win = {}
  new Function('window', 'document', readFileSync(file, 'utf8'))(win, DOC_STUB)
  return win
}

function sharedModules() {
  const path = (rel) => fileURLToPath(new URL(rel, import.meta.url))

  return {
    name: 'gg-shared-modules',

    resolveId(id) {
      if (id === ICONS_ID) return ICONS_RESOLVED
      if (id === LIB_ID) return LIB_RESOLVED
      return null
    },

    load(id) {
      if (id === ICONS_RESOLVED) {
        const file = path('public/shared/ui-icons.js')
        this.addWatchFile(file)

        const win = runSharedScript(file)
        const out = {}
        for (const [group, bag] of Object.entries(win.ICONS || {})) {
          if (!bag || typeof bag !== 'object') continue
          for (const [key, value] of Object.entries(bag)) {
            if (typeof value !== 'string' || !value.startsWith('<svg')) continue
            out[`${group}.${key}`] = value.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')
          }
        }
        return `export const ICONS = ${JSON.stringify(out)}`
      }

      if (id === LIB_RESOLVED) {
        const file = path('public/shared/image-loader.js')
        this.addWatchFile(file)

        const win = runSharedScript(file)
        const starColors = win.IMAGE_LIB?.starColors || {}
        return `export const STAR_COLORS = ${JSON.stringify(starColors)}`
      }

      return null
    },
  }
}

/* -------------------------------------------------------------------------
 * 插件 3：素材目录 → 构建期清单（virtual:gg-assets）
 * -------------------------------------------------------------------------
 *   public/images/logos/  → logos（游戏 logo 下拉）
 *   public/fonts/         → fonts（字体下拉）
 *
 * 静态站运行时拿不到目录列表（GitHub Pages 没有目录索引），以前靠手写
 * data/logos.txt 和 fonts/fonts.json —— 加一个文件忘了改清单，下拉里就没有它。
 * 改成构建期读目录：丢文件即生效，显示名 = 文件名去扩展名。
 *
 * 为什么不用 import.meta.glob：public/ 下的图 URL 必须保持原样 —— 草稿、
 * 在线存档、图片字典里存的都是站点路径，被 Vite 哈希过就全断了。
 * ---------------------------------------------------------------------- */
const ASSETS_ID = 'virtual:gg-assets'
const ASSETS_RESOLVED = '\0' + ASSETS_ID

function assetList() {
  const abs = (rel) => fileURLToPath(new URL(rel, import.meta.url))
  /* 扩展名和「去扩展名的文件名」自己切：basename / extname 是 node:path 的，
     从 node:fs import 会在加载配置时就报「does not provide an export named …」，
     整个 build 直接挂掉（2026-11-29 栽过一次）。这里只 import node:fs + node:url。 */
  const ext = (f) => {
    const i = f.lastIndexOf('.')
    return i > 0 ? f.slice(i).toLowerCase() : ''
  }
  const scan = (rel, exts) => {
    const dir = abs(rel)
    if (!existsSync(dir) || !statSync(dir).isDirectory()) return []
    return readdirSync(dir)
      .filter((f) => exts.includes(ext(f)))
      .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
      .map((f) => ({ file: f, name: f.slice(0, f.length - ext(f).length) }))
  }

  return {
    name: 'gg-asset-list',
    resolveId(id) {
      if (id === ASSETS_ID) return ASSETS_RESOLVED
      return null
    },
    load(id) {
      if (id !== ASSETS_RESOLVED) return null
      const out = {
        logos: scan('public/images/logos', ['.png', '.webp', '.jpg', '.jpeg', '.svg']),
        fonts: scan('public/fonts', ['.ttf', '.otf', '.woff', '.woff2']),
      }
      return `export default ${JSON.stringify(out)}`
    },
  }
}

/* -------------------------------------------------------------------------
 * 插件 4：仓库图片清单（virtual:gg-repo-images）
 * -------------------------------------------------------------------------
 *   public/images/gi/{avatar,art,backgrounds,weekly}/ → 文件名数组
 *
 * 字典里只存文件名，取图时用这份清单判断「这个文件到底在不在」：
 * 在 → 用仓库图；不在 → 回退到 key。老草稿里指向已删文件的 file
 * 因此不会再挡住源图。路径必须保持相对（不能哈希），和 assets 插件同理。
 * ---------------------------------------------------------------------- */
const REPO_IMAGES_ID = 'virtual:gg-repo-images'
const REPO_IMAGES_RESOLVED = '\0' + REPO_IMAGES_ID

function repoImageList() {
  const abs = (rel) => fileURLToPath(new URL(rel, import.meta.url))
  const exts = ['.png', '.webp', '.jpg', '.jpeg', '.gif', '.avif']
  const scan = (rel) => {
    const dir = abs(rel)
    if (!existsSync(dir) || !statSync(dir).isDirectory()) return []
    return readdirSync(dir)
      .filter((f) => exts.some((e) => f.toLowerCase().endsWith(e)))
      .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
  }
  return {
    name: 'gg-repo-images',
    resolveId(id) {
      if (id === REPO_IMAGES_ID) return REPO_IMAGES_RESOLVED
      return null
    },
    load(id) {
      if (id !== REPO_IMAGES_RESOLVED) return null
      const out = {
        avatar: scan('public/images/gi/avatar'),
        art: scan('public/images/gi/art'),
        backgrounds: scan('public/images/gi/backgrounds'),
        weekly: scan('public/images/gi/weekly'),
      }
      return `export default ${JSON.stringify(out)}`
    },
  }
}

export default defineConfig({
  base: BASE,
  plugins: [
    sharedPathFix(),
    sharedModules(),
    assetList(),
    repoImageList(),
    vue(),
    /* 按需引入 Element Plus：模板里用到哪个组件就只打进哪个，样式跟着进。
       全量 app.use(ElementPlus) 会把 80 多个组件和整份 CSS 全打进来（约 1.1 MB）。 */
    Components({ resolvers: [ElementPlusResolver()] }),
    tailwindcss(),
  ],
  build: {
    outDir: 'dist',
    target: 'es2020',
  },
})
