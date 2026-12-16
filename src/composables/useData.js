/* 图片字典在构建时原样打一份进主包：GitHub Pages 在国内经常拉不动，
   运行时再去请求 shared/image-dict.js 就是「载入点了没反应 / 全站无图」。
   网络拿不到时直接执行这份文本，和仓库里那份逐字一致（?raw 不转译）。 */
import dictRaw from '../../public/shared/image-dict.js?raw'
import loaderRaw from '../../public/shared/image-loader.js?raw'
import iconsRaw from '../../public/shared/ui-icons.js?raw'

const RAW_SHARED = {
  'shared/image-loader.js': { name: 'IMAGE_LIB', raw: loaderRaw },
  'shared/ui-icons.js': { name: 'ICONS', raw: iconsRaw },
}

const cache = new Map()

function withTimeout(task, ms) {
  return Promise.race([
    task,
    new Promise((_, reject) => setTimeout(() => reject(new Error('加载超时')), ms)),
  ])
}

/* 兜底：把打包进来的字典文本跑一遍，仍然写 window.IMAGE_DICT */
export function loadImageDictFallback() {
  if (!window.IMAGE_DICT) new Function(dictRaw)()
  if (!window.IMAGE_DICT) throw new Error('字典兜底失败')
  return window.IMAGE_DICT
}

/* 统一入口：先走网络（6 秒），失败就用构建时那份 */
export async function loadImageDict() {
  if (window.IMAGE_DICT) return window.IMAGE_DICT
  try {
    return await withTimeout(loadGlobalScript('shared/image-dict.js', 'IMAGE_DICT'), 6000)
  } catch (e) {
    return loadImageDictFallback()
  }
}

/* image-loader.js / ui-icons.js 同样：构建时各打一份进主包，
   网络拿不到就执行内置文本 —— 不开 VPN 也能画图、也不缺图标 */
export async function loadSharedScript(src) {
  const meta = RAW_SHARED[src]
  if (!meta) throw new Error('未知共享脚本：' + src)
  if (window[meta.name]) return window[meta.name]
  try {
    return await withTimeout(loadGlobalScript(src, meta.name), 6000)
  } catch (e) {
    if (!window[meta.name]) new Function(meta.raw)()
    if (!window[meta.name]) throw new Error('共享脚本兜底失败：' + src)
    return window[meta.name]
  }
}

/**
 * 从 public/ 加载「挂全局变量」的数据脚本，同一 src 只请求一次。
 * · 绝对 URL（http/https 开头）原样使用
 * · 相对路径拼 BASE_URL（形如 /genshin-guide/）
 * · 失败不写入缓存，允许下次重试
 */
export function loadGlobalScript(src, globalName) {
  if (window[globalName]) return Promise.resolve(window[globalName])
  if (cache.has(src)) return cache.get(src)

  const url = /^https?:\/\//i.test(src) ? src : import.meta.env.BASE_URL + src
  /* 数据 / 字典 / 共享脚本都带时间戳：仓库文件更新后刷新页面即可取最新，
     不用清浏览器缓存；已经带了 t= 的地址不重复追加 */
  const bustUrl = /[?&]t=/.test(url) ? url : `${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`

  const task = new Promise((resolve, reject) => {
    const el = document.createElement('script')
    el.src = bustUrl
    el.async = true
    el.onload = () => {
      const value = window[globalName]
      if (value === undefined) {
        cache.delete(src)
        reject(new Error(`${globalName} 未定义，检查 ${src}`))
        return
      }
      resolve(value)
    }
    el.onerror = () => {
      cache.delete(src)
      reject(new Error(`加载失败：${bustUrl}`))
    }
    document.head.appendChild(el)
  })

  cache.set(src, task)
  return task
}
