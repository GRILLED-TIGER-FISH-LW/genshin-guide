import { computed, reactive, ref, shallowRef, toRaw } from 'vue'
import { STAR_COLORS } from 'virtual:gg-image-lib'
import { useToast } from './useToast.js'
import { loadGlobalScript, loadImageDictFallback } from './useData.js'
import { isCode, isTravelerName, classifyLink, pickSlot } from '../lib/dict-core.js'
import repoImages from 'virtual:gg-repo-images'

/* =========================================================================
 * 图片字典 · 域逻辑
 * -------------------------------------------------------------------------
 * 注意：这不是「字典」本身。字典是 shared/image-dict.js，这里是
 * 编辑器页面的逻辑（载入 / 合并 / 序列化 / 颜色）。
 *
 * 【绝不能动的东西】
 *   · 导出 image-dict.js 的逐字格式（它是被两个仓库读的文件）
 *   · 星级底色 + 径向渐变：必须与 shared/image-loader.js 的
 *     applyBackground 一致
 *
 * 【地址 = config 里的规则 + 代号】
 *   config[type].prefix / ext 是主源（lunaris），config[type].alt 是备用源（Amber）
 *   名片、立绘在 config[type].card / config[type].art 里各有一组
 *   某一格想用备用源 → 那一格记 alt: true（不是把链接写死进字典）
 *     头像  { name, order, alt: true }                     → 用 config.characters.alt
 *     名片  { card: { key: "Charlotte", alt: true } }       → 用 config.characters.card.alt
 *   拼出来的地址都是同一套：prefix + 代号 + ext
 *
 * 【链接怎么落】
 *   判断一个链接属于谁，只看「路径」不比扩展名（旧数据里两种后缀都可能存在）。
 *   对得上主源规则 → 只记代号
 *   对得上备用源规则 → 只记代号 + alt: true（夏洛蒂：粘 Amber 的头像链接）
 *   两组都对不上（官网那一长串、别的站）→ 才存 url 兜底
 *   仓库内的图（…/shared/…）→ 转成站点绝对路径存 url
 *   载入老字典时会把上面这种「其实是源拼得出来的链接」自动化简代号 / 标记。
 *
 * 【三件事怎么互推】
 *   ① 中文名：查源（Amber 角色表）→ 头像代号；名片代号再按下面两条取
 *   ② 代号代换：头像代号和名片代号同名（Ambor → Ambor）—— 覆盖绝大多数，
 *      连源里没有的未实装角色也能用（URL 里带着代号就行）
 *   ③ 按英文名查源：代号代换不成立时（绮良良头像 Momoka、名片 Kirara），
 *      拿角色的 route（Kirara）去名片表对上
 *
 * 【补齐什么时候发生】（needFill）
 *   一条「有名字、有头像、就是缺名片」的行，以前没人去碰它就补不上。
 *   现在四条路都自动：
 *     · 选中这一行 → select() 里有 needFill 就补
 *     · 改了名字 / 粘了地址 → 界面在失焦或停手后调 hydrate()
 *     · 新增（名字 / 批量链接）→ 建行时就补
 *     · 同步末尾 → 源里没有的角色按「代号同名代换」再试一次
 *   补过就不再重复请求（needFill 为假就什么都不做）。
 *
 * 【「不更新」是按槽位算的】
 *   头像槽 / 名片槽：带 url 或 alt 就留你的，否则跟源走
 *   名字 / 星级 / 序号 永远跟源走 —— 只有 lock: true 是整条不动
 * ========================================================================= */

const BASE = import.meta.env.BASE_URL
/* 本地存储键名保留旧名：改它会让已存在的本地字典读不到（AGENTS 里「键名 / 表名不能改」） */
const STORAGE_KEY = 'icon_dict_editor_v4'
const LOG_KEY = 'genshin_icon_editor_sync_log_v1'
const MAX_LOG = 10
const DICT_SRC = 'shared/image-dict.js'
/* 角色序号与立绘都从图片字典现算（DICT_SRC），那两张 txt 已退休 */

const LU = 'https://api.lunaris.moe/data/assets/'
const AMBER = 'https://gi.yatta.moe/assets/UI/'

const DEFAULT_CONFIG = {
  characters: {
    prefix: `${LU}avataricon/UI_AvatarIcon_`,
    ext: '.webp',
    alt: { prefix: `${AMBER}UI_AvatarIcon_`, ext: '.png' },
    card: {
      prefix: `${LU}namecardpic/UI_NameCardPic_`,
      ext: '_P.png',
      alt: { prefix: `${AMBER}namecard/UI_NameCardPic_`, ext: '_P.png' },
    },
    /* 仓库里的图（自己传 / 自己裁的）：文件夹按「分类 + 槽位」定死，
       条目里只写文件名（`art: { file: "001.旅行者.webp" }`），不用再抄一长串路径。
       前缀是站点绝对路径，另一个仓库读同一份字典也能直接用。 */
    folder: {
      '': `${BASE}images/gi/avatar/`,
      art: `${BASE}images/gi/art/`,
    },
  },
  artifacts: {
    prefix: `${LU}artifacts/UI_RelicIcon_`,
    ext: '.webp',
    alt: { prefix: `${AMBER}reliquary/UI_RelicIcon_`, ext: '.png' },
  },
  weapons: {
    prefix: `${LU}weaponicon/UI_EquipIcon_`,
    ext: '.webp',
    alt: { prefix: `${AMBER}UI_EquipIcon_`, ext: '.png' },
    /* 立绘（武器大图）：lunaris 的 weapongacha；备用源 yatta 同一个文件名、.png。
       yatta 缺最新几把（银昼 Bow_Ullr 就没有），那些只能吃主源 */
    art: {
      prefix: `${LU}weapongacha/UI_Gacha_EquipIcon_`,
      ext: '.webp',
      alt: { prefix: `${AMBER}UI_Gacha_EquipIcon_`, ext: '.png' },
    },
  },
  monsters: {
    prefix: `${LU}monstericon/UI_MonsterIcon_`,
    ext: '.png',
    alt: { prefix: `${AMBER}monster/UI_MonsterIcon_`, ext: '.png' },
    folder: { bg: `${BASE}images/gi/backgrounds/` },
  },
  /* 周刷 Boss：头像同样走怪物图源（这两家都收着周本的图标）。
     **立绘 / 背景没有自动源** —— 图自己裁好放进 public/images/gi/weekly/ 与
     public/images/gi/backgrounds/，字典里只写文件名（`art: { file: "裂空的魔龙.webp" }`） */
  weekly: {
    prefix: `${LU}monstericon/UI_MonsterIcon_`,
    ext: '.png',
    alt: { prefix: `${AMBER}monster/UI_MonsterIcon_`, ext: '.png' },
    folder: {
      art: `${BASE}images/gi/weekly/`,
      bg: `${BASE}images/gi/backgrounds/`,
    },
  },
}

const AMBER_ENDPOINTS = {
  characters: 'https://gi.yatta.moe/api/v2/CHS/avatar',
  weapons: 'https://gi.yatta.moe/api/v2/CHS/weapon',
  artifacts: 'https://gi.yatta.moe/api/v2/CHS/reliquary',
  monsters: 'https://gi.yatta.moe/api/v2/CHS/monster',
  namecard: 'https://gi.yatta.moe/api/v2/CHS/namecard',
}

const TYPES = ['characters', 'artifacts', 'weapons', 'monsters', 'weekly']
const LABELS = {
  characters: '角色',
  artifacts: '圣遗物',
  weapons: '武器',
  monsters: '怪物',
  weekly: '周刷 Boss',
}

/* 「序号 = 位置」的分类：改数字就是插到那一位，后面的依次让位。
   武器 / 圣遗物 的序号是**编号**（也是它们的身份），不参与插入。 */
const SEQ_TYPES = ['characters', 'monsters', 'weekly']
const isSeq = (type) => SEQ_TYPES.includes(type)

/* 每个分类在详情栏里有哪几格：角色三格、武器 / 周刷两格（头像 + 立绘）、其余只有头像 */
const slotsOf = (type) => {
  if (type === 'characters') return ['', 'card', 'art']
  if (type === 'weekly') return ['', 'art', 'bg']
  if (type === 'weapons') return ['', 'art']
  if (type === 'monsters') return ['', 'bg']
  return ['']
}

/* 图源自检的三种失败态 */
const CHECK_LABEL = {
  ok: '能取到',
  http: '请求到了，图没出来（404 / 403）',
  net: '请求没发出去（DNS / 连接 / 被拦）',
  empty: '生成不出地址（代号丢了）',
}

/* 槽位：'' = 头像，'card' = 名片，'art' = 立绘，'bg' = 背景 */
const SLOTS = ['', 'card', 'art', 'bg']
const SLOT_LABELS = { '': '头像', card: '名片', art: '立绘', bg: '背景' }

/* 各分类的图标名前缀：key 只留代号，这一截进 config.prefix */
const ICON_RE = {
  characters: {
    '': /^UI_AvatarIcon_/i,
    card: /^UI_NameCard(?:Pic|Icon)_/i,
    art: /^UI_Gacha_AvatarImg_/i,
  },
  artifacts: { '': /^UI_RelicIcon_/i },
  weapons: { '': /^UI_EquipIcon_/i, art: /^UI_Gacha_EquipIcon_/i },
  monsters: { '': /^UI_MonsterIcon_/i },
  weekly: { '': /^UI_MonsterIcon_/i },
}
const ANY_ICON_RE = /^UI_[A-Za-z]+_/

/* 官方把旅行者拆成男女两张官方图，我们要的是仓库里那张自制的。 */
const OFFICIAL_TRAVELER_RE = /^UI_AvatarIcon_Player(Boy|Girl)/i
/* 奇偶是拆包里的占位角色（MannequinBoy / MannequinGirl），不进字典 */
const PLACEHOLDER_RE = /^奇偶/

/* 旅行者一家（旅行者 / 旅行者·冰 / 旅行者·风 / 旅行者·岩……）
   全部手动维护：源匹配不新增、不删除、不改任何字段。
   头像统一用仓库里的 旅行者.webp，名片 key 由各条目自己写。 */

/* =========================================================================
 * 代号：全名 / 网址 / 仓库路径 → 只剩最后那一截
 * ========================================================================= */

function codeFrom(input, type = '', slot = '') {
  let s = String(input || '').trim()
  if (!s) return ''
  s = s.split('/').pop().split('?')[0] /* 网址和仓库路径都取最后一段 */
  const hadExt = /\.[a-z0-9]+$/i.test(s)
  s = s.replace(/\.[a-z0-9]+$/i, '')

  const re = (ICON_RE[type] || {})[slot] || (ICON_RE[type] || {})[''] || ANY_ICON_RE
  let hit = false
  if (re.test(s)) {
    s = s.replace(re, '')
    hit = true
  }
  if (ANY_ICON_RE.test(s)) {
    s = s.replace(ANY_ICON_RE, '')
    hit = true
  }
  /* 认不出图标名前缀、又带着扩展名（比如官网那一长串哈希名）→ 不当代号 */
  if (!hit && hadExt) return ''
  if (slot === 'card') s = s.replace(/_P$/i, '')
  return s
}

/* 英文名：头像表是 'Amber'，名片表是 'Amber: Bunny' / 'Kirara: Neko Box' —— 取冒号前那段 */
const routeKey = (s) => String(s || '').split(':')[0].trim().toLowerCase()

/* 一条条目的识别码（= 字典的键，去重用）。四类不一样：
     · 角色        用**中文名**。头像代号本身就不准（Ambor / Noel / Feiyan），
                   对着字典认不出谁是谁；名字空着才退英文名，最后才退代号。
     · 武器 / 圣遗物 用**编号**。源里就有、全局唯一，拿它当键还能天然排序。
     · 怪物        用**代号**。怪物根本没有「编号」这回事（地方传奇连图鉴条目
                   都不收，三家园鉴站都查不到），所以 order 只是 1…N 的顺序号。 */
const identOf = (type, row) => {
  if (type === 'characters') return row.name || row.en || row.key || ''
  if (type === 'monsters' || type === 'weekly') return row.key || ''
  return String(row.order || row.key || '')
}

/* 仓库内路径（shared/… / ../shared/… / /genshin-guide/shared/…）→ 站点绝对路径。
   http 开头的不动。 */
function repoUrl(input) {
  const s = String(input || '').trim()
  if (!s || /^https?:\/\//i.test(s)) return ''
  const i = ['shared/', 'images/', 'fonts/', 'data/', 'saves/'].map((k) => s.indexOf(k)).filter((n) => n >= 0).sort((a, b) => a - b)[0] ?? -1
  return i < 0 ? '' : BASE + s.slice(i)
}

/* 两个地址是不是同一张图：只看路径，不比扩展名。
   lunaris 同一张图 .png / .webp 都可能给出（旧数据里存的是 .png），
   不比扩展名才能把它们认成「主源地址」而不是「手填的链接」。 */
function sameAsset(a, b) {
  const cut = (s) =>
    String(s || '')
      .split('?')[0]
      .replace(/\.[a-z0-9]+$/i, '')
  return !!a && !!b && cut(a) === cut(b)
}

/* =========================================================================
 * 颜色：与 shared/image-loader.js 里的 darken() 逐式相同
 * ========================================================================= */

function hexToHsl(hex) {
  const num = parseInt(String(hex).replace('#', ''), 16)
  const r = ((num >> 16) & 0xff) / 255
  const g = ((num >> 8) & 0xff) / 255
  const b = (num & 0xff) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  let h = 0
  let s = 0
  const l = (max + min) / 2
  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0)
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h /= 6
  }
  return [h * 360, s * 100, l * 100]
}

function hslToHex(h, s, l) {
  s /= 100
  l /= 100
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l - c / 2
  let r = 0
  let g = 0
  let b = 0
  if (h < 60) {
    r = c
    g = x
  } else if (h < 120) {
    r = x
    g = c
  } else if (h < 180) {
    g = c
    b = x
  } else if (h < 240) {
    g = x
    b = c
  } else if (h < 300) {
    r = x
    b = c
  } else {
    r = c
    b = x
  }
  const toHex = (v) =>
    Math.max(0, Math.min(255, Math.round((v + m) * 255)))
      .toString(16)
      .padStart(2, '0')
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`
}

function darkenHex(hex, percent) {
  if (!hex || typeof hex !== 'string' || hex.length !== 7) return '#333333'
  const [h, s, l] = hexToHsl(hex)
  if (!Number.isFinite(h) || !Number.isFinite(s) || !Number.isFinite(l)) return '#333333'
  return hslToHex(h, s, Math.max(0, l * (1 - percent)))
}

/* =========================================================================
 * 序列化：导出 image-dict.js 的逐字格式
 * ========================================================================= */

function escJs(s) {
  return String(s ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r?\n/g, ' ')
}

/* 多行字段专用（目前只有主标题 title）：换行要留下来。
   escJs 是给单行字段写的 —— 它把换行拍平成空格，字典是「一条一行」的源码，
   真换行会把文件写坏，所以这里转义成 \n 两个字面量，读回来仍是真换行。 */
function escJsLines(s) {
  return String(s ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '')
    .replace(/\n/g, '\\n')
}

const kvSrc = (o) => `prefix: "${escJs(o.prefix)}", ext: "${escJs(o.ext || '')}"`
const litSrc = (o) => `{ ${kvSrc(o)} }`

function litConfig(cfg) {
  const parts = [kvSrc(cfg)]
  if (cfg.alt) parts.push(`alt: ${litSrc(cfg.alt)}`)
  if (cfg.card) parts.push(`card: { ${kvSrc(cfg.card)}, alt: ${litSrc(cfg.card.alt)} }`)
  if (cfg.art) parts.push(`art: { ${kvSrc(cfg.art)}, alt: ${litSrc(cfg.art.alt)} }`)
  /* 文件夹要一起导出：另一个仓库读这份字典时也靠它拼仓库图 */
  if (cfg.folder) {
    const f = Object.entries(cfg.folder)
      /* ⚠️ 空键（头像那一格）必须写成 ""，不能裸着 —— `/^[a-z]*$/` 会把空串也判成
         「可以用裸键」，导出成 `folder: { : "…" }`，整份字典就 parse 不动了（栽过一次） */
      /* 文件夹存「相对站点根」（images/gi/art/）：字典因此和域名 / 子路径无关，
         GitHub Pages 的 /genshin-guide/ 与 EdgeOne 的 / 都能用，读的一方用 BASE 拼 */
      .map(([k, v]) => {
        const raw = String(v)
        const rel = raw.startsWith(BASE) ? raw.slice(BASE.length) : raw
        return `${/^[a-z]+$/.test(k) ? k : `"${escJs(k)}"`}: "${escJs(rel)}"`
      })
      .join(', ')
    parts.push(`folder: { ${f} }`)
  }
  return `{ ${parts.join(', ')} }`
}

const litSlot = (o) => {
  const p = []
  if (o.key) p.push(`key: "${escJs(o.key)}"`)
  if (o.file) p.push(`file: "${escJs(o.file)}"`)
  if (o.url) p.push(`url: "${escJs(o.url)}"`)
  if (o.alt) p.push('alt: true')
  return `{ ${p.join(', ')} }`
}

function litRow(row, dictKey = '') {
  const p = [`name: "${escJs(row.name)}"`]
  /* 识别码不是代号时（三个分类用 ID），把图标代号写进条目里 —— 拼图还要用它 */
  if (row.key && row.key !== dictKey) p.push(`key: "${escJs(row.key)}"`)
  if (row.star != null) p.push(`star: ${row.star}`)
  p.push(`order: ${row.order || 0}`)
  if (row.sub) p.push(`sub: "${escJs(row.sub)}"`)
  if (row.title) p.push(`title: "${escJsLines(row.title)}"`)
  if (row.en) p.push(`en: "${escJs(row.en)}"`)
  if (row.url) p.push(`url: "${escJs(row.url)}"`)
  /* 头像那格用仓库图时（旅行者）条目里只存文件名 file —— 以前漏了它，
     结果一保存头像就丢，页面上那两行变成无图 */
  if (row.file) p.push(`file: "${escJs(row.file)}"`)
  if (row.alt) p.push('alt: true')
  if (row.lock) p.push('lock: true')
  if (row.nameLock) p.push('nameLock: true')
  if (row.card) p.push(`card: ${litSlot(row.card)}`)
  if (row.art) p.push(`art: ${litSlot(row.art)}`)
  if (row.bg) p.push(`bg: ${litSlot(row.bg)}`)
  return `{ ${p.join(', ')} }`
}

function serializeDict(config, data) {
  const lines = ['window.IMAGE_DICT = {', '  config: {']

  TYPES.forEach((type, ti) => {
    const cfg = config[type] || DEFAULT_CONFIG[type]
    const tail = ti < TYPES.length - 1 ? ',' : ''
    lines.push(`    ${type}: ${litConfig(cfg)}${tail}`)
  })
  lines.push('  },')

  TYPES.forEach((type, ti) => {
    lines.push('', `  /* ============ ${LABELS[type]} ============ */`, `  ${type}: {`)

    const list = data[type]
      .filter((it) => identOf(type, it))
      .sort((a, b) => (a.order || 0) - (b.order || 0))

    if (!list.length) lines.push('    // 暂无条目')

    list.forEach((item, i) => {
      const tail = i < list.length - 1 ? ',' : ''
      /* 字典键 = 识别码：角色是中文名；武器 / 圣遗物 / 怪物是 ID（同一张图可能有好几条） */
      const dictKey = identOf(type, item)
      lines.push(`    "${escJs(dictKey)}": ${litRow(item, dictKey)}${tail}`)
    })

    lines.push(`  }${ti < TYPES.length - 1 ? ',' : ''}`)
  })

  lines.push('};', '')
  return lines.join('\n')
}

/* 深拷贝一行，字段一个不漏 —— 合并逻辑里所有「保留旧行」都走它。 */
function cloneRow(row) {
  const out = { key: row.key, name: row.name || '', order: row.order || 0 }
  if (row.star != null) out.star = row.star
  if (row.url) out.url = row.url
  if (row.alt) out.alt = true
  if (row.lock) out.lock = true
  if (row.nameLock) out.nameLock = true
  if (row.file) out.file = row.file
  if (row.sub) out.sub = row.sub
  if (row.title) out.title = row.title
  if (row.en) out.en = row.en
  if (row.card) out.card = { ...row.card }
  if (row.art) out.art = { ...row.art }
  if (row.bg) out.bg = { ...row.bg }
  return out
}

/* 仓库图落在哪个文件夹：分类 + 槽位说了算（条目只存文件名） */
function slotFolder(type, slot = '') {
  const cfg = DEFAULT_CONFIG[type]
  return (cfg && cfg.folder && cfg.folder[slot]) || ''
}
/* 文件名 → 完整地址；没配文件夹（比如武器立绘）就拼不出来 */
const joinFile = (type, slot, file) => (file ? slotFolder(type, slot) + file : '')

/* 构建期扫出来的仓库图清单：只有清单里真有的文件才算「有图」 */
const REPO_FILES = Object.fromEntries(
  Object.entries(repoImages || {}).map(([k, v]) => [k, new Set(v || [])]),
)
const FOLDER_NAME_RE = /images\/gi\/(avatar|art|backgrounds|weekly)\/$/

function folderOf(type, slot) {
  const m = String(slotFolder(type, slot)).match(FOLDER_NAME_RE)
  return m ? m[1] : ''
}

function fileOk(type, slot, file) {
  const folder = folderOf(type, slot)
  return !!folder && !!file && REPO_FILES[folder]?.has(file)
}

/* 链接里的文件夹 → 这个分类的槽位（找不到就 null） */
function slotForFolder(type, folder) {
  for (const s of ['', 'card', 'art', 'bg']) {
    if (folderOf(type, s) === folder) return s
  }
  return null
}

/* 迁移 / 校验用：仓库图目标槽位的中文名 */
const SLOT_NAMES = { '': '头像', card: '名片', art: '立绘', bg: '背景' }

function readSlot(o) {
  if (!o || typeof o !== 'object') return null
  const s = { key: o.key || '', url: o.url || '' }
  if (o.file) s.file = String(o.file)
  if (o.alt) s.alt = true
  return s.key || s.url || s.file ? s : null
}

/* 老数据归一：全名 key → 代号；local:true → 站点绝对路径。
   「其实是源拼得出来的链接」那部分交给 tidyRow（要用到 config，得在实例里做） */
/* 武器的立绘代号 = 头像代号（源里本来就是同一个代码）。
   老字典没有 art 这一格，载入时补上；新增 / 同步 / 改头像代号也走这里。
   oldKey 是改之前的头像代号：立绘记的也是旧代号才跟着换，
   手填过 url / file 或故意写了另一个 key 的，不动。 */
function ensureArt(type, row, oldKey = '') {
  if (type !== 'weapons' || !row.key) return false
  const art = row.art
  if (art && (art.url || art.file)) return false
  if (!art) {
    row.art = { key: row.key, url: '' }
    if (row.alt) row.art.alt = true
    return true
  }
  /* 有 key 且和旧头像代号对不上 → 视为手改，别覆盖 */
  if (art.key && oldKey && art.key !== oldKey) return false
  if (art.key !== row.key) {
    art.key = row.key
    return true
  }
  return false
}

function migrateRow(row, type) {
  if (row.local) {
    /* 老格式：key 就是文件名（仓库里的图放 public/images/gi/avatar/） */
    if (!row.url) row.url = `${BASE}images/gi/avatar/${row.key}`
    delete row.local
  } else if (row.url && !/^https?:\/\//i.test(row.url)) {
    const r = repoUrl(row.url)
    if (r) row.url = r
  }
  row.key = codeFrom(row.key, type)

  /* 仓库里的图：地址正好落在本分类这一格的文件夹里 → 只留文件名 */
  const dir0 = slotFolder(type, '')
  if (dir0 && row.url && row.url.startsWith(dir0)) {
    row.file = row.url.slice(dir0.length)
    row.url = ''
  }

  SLOTS.forEach((s) => {
    if (!s || !row[s]) return
    const o = row[s]
    if (o.local) {
      if (o.url && !/^https?:\/\//i.test(o.url)) o.url = repoUrl(o.url) || o.url
      delete o.local
    }
    const dir = slotFolder(type, s)
    if (dir && o.url && o.url.startsWith(dir)) {
      o.file = o.url.slice(dir.length)
      o.url = ''
    }
    o.key = codeFrom(o.key, type, s)
    if (!o.key && !o.url && !o.file) delete row[s]
  })

  ensureArt(type, row)
  return row
}

function dictToRows(dict, type) {
  const obj = dict[type] || {}
  const keyed = type === 'weapons' || type === 'artifacts'
  const rows = Object.keys(obj).map((k) => {
    const item = obj[k] || {}
    /* 代号一律存在条目里的 key（老字典没这个字段 → 退回用键当代号）。
       角色的键是中文名，不能当代号；只有武器 / 圣遗物的键是编号，可以拿键推 order。 */
    const key = item.key || (isCode(k) ? k : '')
    const order = item.order || (keyed ? parseInt(k, 10) || 0 : 0)
    const row = { key, name: item.name || '', order }
    if (item.en) row.en = item.en
    if (item.star != null) row.star = item.star
    if (item.local) row.local = true
    if (item.url) row.url = item.url
    if (item.alt) row.alt = true
    if (item.lock) row.lock = true
    if (item.nameLock) row.nameLock = true
    if (item.file) row.file = item.file
    if (item.sub) row.sub = item.sub
    if (item.title) row.title = item.title
    const card = readSlot(item.card)
    const art = readSlot(item.art)
    const bg = readSlot(item.bg)
    if (card) row.card = card
    if (art) row.art = art
    if (bg) row.bg = bg
    return migrateRow(row, type)
  })

  /* 怪物：编号就是位置 —— 读进来按原编号排一遍再重编 1…N，顺序和以前一致；
     老字典（键是 8 位编号、order 也是编号）也在这里一次迁掉。 */
  if (type === 'monsters' || type === 'weekly') {
    /* 这两类的序号就是位置：读进来先按原序号排一遍，再重编 1…N。
       角色不这么干 —— 两个旅行者故意共用序号 1，重编会把它们拆开 */
    rows.sort((a, b) => (a.order || 0) - (b.order || 0) || String(a.key).localeCompare(String(b.key)))
    rows.forEach((r, i) => {
      r.order = i + 1
    })
  }
  return rows
}

function readLog() {
  try {
    const arr = JSON.parse(localStorage.getItem(LOG_KEY) || '[]')
    return Array.isArray(arr) ? arr : []
  } catch {
    return []
  }
}

/* ========================================================================= */

export function useImageDict() {
  const toast = useToast()

  const loading = ref(true)
  const busy = ref('')
  /* 图源自检：结果（结构见 runCheck）与「正在检测」标记 */
  const check = ref(null)
  const checking = ref(false)
  const tab = ref('characters')
  const search = ref('')
  const dirty = ref(false)
  const activeRef = shallowRef(null)
  const filter = ref('all')

  const config = reactive(structuredClone(DEFAULT_CONFIG))
  const data = reactive({ characters: [], artifacts: [], weapons: [], monsters: [], weekly: [] })
  const log = ref(readLog())

  const orderToName = {}
  const nameToOrder = {}
  /* 中文名 → 头像代号：老草稿里 file 指向的本地图早就不在了，
     只要名字还在字典里，就还能靠这张表把源图找回来 */
  const nameToKey = {}
  /* 代号 / 小写代号 / id / 'n:中文名' / 'r:英文名' / 'c:名片代号' → API 原始条目 */
  const amberIndex = {}
  /* { byRoute, byCode } —— 名片表索引，只收 bond 类 */
  let cardMap = null
  /* 立绘列表（由图片字典现算，见 fetchPortraits） */
  let portraitList = null

  /* ---------------- 存储 ---------------- */

  function writeLocal() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ data, dirty: dirty.value }))
    } catch {
      /* 无痕模式写不进去，忽略 */
    }
  }

  function markDirty() {
    dirty.value = true
    writeLocal()
  }

  function readLocal() {
    let parsed = null
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (!raw) return
      parsed = JSON.parse(raw)
    } catch {
      return
    }
    if (!parsed || typeof parsed !== 'object') return

    dirty.value = parsed.dirty !== false

    if (parsed.data && typeof parsed.data === 'object') {
      TYPES.forEach((t) => {
        data[t] = Array.isArray(parsed.data[t])
          ? parsed.data[t].map((row) => tidyRow(migrateRow(row, t), t))
          : []
      })
    }
  }

  function saveLog() {
    try {
      localStorage.setItem(LOG_KEY, JSON.stringify(log.value))
    } catch {
      /* 日志只是便利功能 */
    }
  }

  /* ---------------- 资源 ---------------- */

  /* 序号表改从图片字典现算：字典里「旅行者·冰」这类分元素条目是独立一条，
     序号 1 还是只认第一个登记的那个，跟 txt 那版行为一致 */
  async function loadCharOrder() {
    try {
      if (!window.IMAGE_DICT) await fetchDict()
      const dict = window.IMAGE_DICT?.characters || {}

      for (const k of Object.keys(orderToName)) delete orderToName[k]
      for (const k of Object.keys(nameToOrder)) delete nameToOrder[k]
      for (const k of Object.keys(nameToKey)) delete nameToKey[k]

      for (const [key, item] of Object.entries(dict)) {
        const name = item.name || key
        const order = parseInt(item.order, 10)
        if (!order || !name) continue
        nameToOrder[name] = order
        if (isCode(item.key)) nameToKey[name] = item.key
        if (!orderToName[order]) orderToName[order] = name
      }
    } catch (e) {
      toast.error('角色序号加载失败：' + e.message)
    }
  }

  /* 立绘清单改成从图片字典现算：字典的 art.url 就是要用的地址，
     条目自己没记代号时按地址反推一个（codeFrom），与 txt 那版一致。 */
  async function fetchPortraits() {
    if (portraitList) return portraitList
    if (!window.IMAGE_DICT) await fetchDict()

    const list = []
    for (const [key, item] of Object.entries(window.IMAGE_DICT?.characters || {})) {
      const addr = item.art?.url
      if (!addr) continue
      list.push({
        order: parseInt(item.order, 10) || 0,
        name: item.name || key,
        art: { key: item.art?.key || codeFrom(addr, 'characters', 'art'), url: addr },
      })
    }

    portraitList = list
    return list
  }

  async function fetchDict() {
    delete window.IMAGE_DICT
    try {
      /* 载入要新鲜度，所以带时间戳；网络 6 秒不回就退回打包时那份 */
      return await Promise.race([
        loadGlobalScript(`${DICT_SRC}?t=${Date.now()}`, 'IMAGE_DICT'),
        new Promise((_, reject) => setTimeout(() => reject(new Error('加载超时')), 6000)),
      ])
    } catch (e) {
      return loadImageDictFallback()
    }
  }

  async function loadDict() {
    busy.value = '正在从仓库载入…'
    try {
      const dict = (await fetchDict()) || {}
      /* config 只导出不读 —— 地址规则由 DEFAULT_CONFIG 说了算，
         免得载入一份老 prefix 的字典后地址全拼错 */
      TYPES.forEach((t) => {
        data[t] = dictToRows(dict, t).map((row) => tidyRow(row, t))
      })
      dirty.value = false
      writeLocal()
      toast.success('已从仓库载入')
    } catch (e) {
      toast.error('载入失败：' + e.message)
    } finally {
      busy.value = ''
    }
  }

  /* ---------------- 派生 ---------------- */

  const sorted = computed(() =>
    data[tab.value].slice().sort((a, b) => (a.order || 99999999) - (b.order || 99999999)),
  )

  /* 编号框宽度跟着当前分类的最大位数走（角色 3 位、武器 / 圣遗物 5 位、怪物 1–2 位）：
     视图那边按这个位数算像素宽度，不再一律写死 112px。 */
  const orderDigits = computed(() => {
    let max = 2
    for (const r of data[tab.value] || []) {
      const n = String(r.order || 0).length
      if (n > max) max = n
    }
    return max
  })

  const keyword = computed(() => search.value.trim().toLowerCase())

  /* 只存文件名（file）也算「有图」，但文件必须在仓库清单里 */
  const missingCard = (row) =>
    pickSlot(row?.card, (f) => fileOk('characters', 'card', f)).kind === 'empty'
  const missingArt = (row) =>
    pickSlot(row?.art, (f) => fileOk('characters', 'art', f)).kind === 'empty'

  /* 这一条还有没有该补的东西。名片最常见 ——
     以前只有「名字框失焦」那一条路会去补它，所以缺名片的行得人工踢一脚 */
  const needFill = (row) =>
    !!row && ((!row.key && !row.file) || !row.name || row.star == null || missingCard(row))

  const FILTERS = [
    { value: 'all', label: '全部' },
    { value: 'noCard', label: '缺名片' },
    { value: 'noArt', label: '缺立绘' },
  ]

  const filtered = computed(() => {
    let list = sorted.value
    if (tab.value === 'characters') {
      if (filter.value === 'noCard') list = list.filter(missingCard)
      else if (filter.value === 'noArt') list = list.filter(missingArt)
    }
    if (!keyword.value) return list
    return list.filter(
      (row) =>
        (row.name || '').toLowerCase().includes(keyword.value) ||
        (row.key || '').toLowerCase().includes(keyword.value),
    )
  })

  /* 选中按「行对象引用」存，不按识别码。
     角色识别码 = 中文名、武器 / 圣遗物 = 编号，都是可编辑字段；
     如果按识别码找，名字删一个字 / 编号一改，activeRow 立刻变 null，
     详情栏的 v-if 一关，手机端就像「弹回列表」。
     这里只保存对象引用，activeKey 退化成展示用的派生值。 */
  const activeRow = computed(() => {
    const row = activeRef.value
    return row && data[tab.value].includes(row) ? row : null
  })

  const activeKey = computed(() =>
    activeRow.value ? identOf(tab.value, activeRow.value) : '',
  )

  /* 从响应式数组里取回代理对象：addItem 之类的局部变量可能是原始对象，
     直接塞进 activeRef 会让后续改名不触发视图更新。 */
  function setActive(row) {
    if (!row) {
      activeRef.value = null
      return
    }
    const list = data[tab.value]
    const i = list.findIndex((r) => r === row || toRaw(r) === toRaw(row))
    activeRef.value = i >= 0 ? list[i] : null
  }

  function clearActive() {
    activeRef.value = null
  }

  const counts = computed(() => ({
    all: sorted.value.length,
    noCard: sorted.value.filter(missingCard).length,
    noArt: sorted.value.filter(missingArt).length,
  }))

  const infoText = computed(() => {
    if (busy.value) return busy.value
    if (keyword.value) return `已筛选 ${filtered.value.length} / 共 ${sorted.value.length} 条`
    return `共 ${sorted.value.length} 条 · 自动保存`
  })

  /* ---------------- 地址规则 ---------------- */

  function slotCfg(type, slot) {
    const cfg = config[type] || {}
    if (!slot) return { src: { prefix: cfg.prefix, ext: cfg.ext }, alt: cfg.alt }
    if (slot === 'card') return { src: cfg.card, alt: cfg.card?.alt }
    /* 立绘：配了规则就能拼（武器有），没配就只能手填（角色 / 周刷） */
    if (slot === 'art') return { src: cfg.art || null, alt: cfg.art?.alt }
    /* 背景：两家园鉴站都没有副本 / 场景图，一律手填（仓库里的图），没有源可拼 */
    return { src: null, alt: null }
  }

  /* 这一格该用哪组规则：带 alt 标记就用备用源 */
  function srcOf(type, slot, useAlt) {
    const c = slotCfg(type, slot)
    return useAlt && c.alt?.prefix ? c.alt : c.src
  }

  const joinSrc = (src, key) => (src?.prefix && key ? src.prefix + key + (src.ext || '') : '')
  const stdUrl = (type, slot, code, useAlt) => joinSrc(srcOf(type, slot, useAlt), code)

  /* 这一格有没有备用源可切 */
  const hasAlt = (type, slot) => !!slotCfg(type, slot).alt?.prefix

  /* 槽位现在用不用备用源（详情界面那个勾） */
  const slotAlt = (row, slot) => !!row && (slot ? !!row[slot]?.alt : !!row.alt)

  /* 一个地址属于谁：'main' 主源拼得出来的 · 'alt' 备用源拼得出来的 · 'url' 都不是 */
  function urlKind(type, slot, url, code) {
    const c = code || codeFrom(url, type, slot)
    if (!c) return 'url'
    if (sameAsset(url, stdUrl(type, slot, c, false))) return 'main'
    if (hasAlt(type, slot) && sameAsset(url, stdUrl(type, slot, c, true))) return 'alt'
    return 'url'
  }

  function slotSrc(type, row, slot = '') {
    if (!row) return { src: '', alt: '' }

    if (!slot) {
      const p = pickSlot(row, (f) => fileOk(type, '', f))
      if (p.kind === 'file') return { src: joinFile(type, '', p.file), alt: '' }
      if (p.kind === 'url') return { src: p.url, alt: '' }

      /* 没有仓库图才按代号拼源。角色的字典键是中文名，不是代号；
         真没有 key 时按中文名从字典里反查一个 */
      const code = p.kind === 'key' ? p.key : isCode(row.key) ? row.key : nameToKey[row.name] || ''
      if (!code) return { src: '', alt: '' }
      const useAlt = hasAlt(type, '') && !!row.alt
      return {
        src: joinSrc(srcOf(type, '', useAlt), code),
        alt: joinSrc(srcOf(type, '', !useAlt), code),
      }
    }

    const o = row[slot]
    if (!o) return { src: '', alt: '' }
    const p = pickSlot(o, (f) => fileOk(type, slot, f))
    if (p.kind === 'file') return { src: joinFile(type, slot, p.file), alt: '' }
    if (p.kind === 'url') return { src: p.url, alt: '' } /* 兜底链接 */
    if (p.kind !== 'key') return { src: '', alt: '' }
    const useAlt = hasAlt(type, slot) && !!o.alt
    return {
      src: joinSrc(srcOf(type, slot, useAlt), p.key),
      alt: joinSrc(srcOf(type, slot, !useAlt), p.key),
    }
  }

  /* 把「其实就是源拼得出来的那条链接」化简：主源的 → 干脆不存；
     备用源的 → 换成 alt 标记。存死链接只留给源拼不出来的（仓库图、官网那串）。 */
  function tidySrc(o, type, slot) {
    /* 仓库图必须在清单里；不在就当它不存在，让下面的 key 接手 ——
       老草稿里指向已删文件的 file 不会再挡住源图 */
    if (o.file && !fileOk(type, slot, o.file)) delete o.file

    if (o.url) {
      const cls = classifyLink(o.url, { type, slot, codeFrom, slotForFolder, fileOk })
      if (cls.kind === 'key') {
        o.key = cls.key
        o.url = ''
        delete o.file
        if (cls.alt) o.alt = true
        else delete o.alt
      } else if (cls.kind === 'file' && cls.slot === slot) {
        o.file = cls.file
        o.url = ''
        o.key = ''
        delete o.alt
      }
      /* 链接指向另一个槽位：留给 applyUrl 的自动归位；认不出来就原样保留 */
    }

    /* 中文名 / 空串不是代号 */
    if (o.key && !isCode(o.key)) delete o.key
  }

  function tidyRow(row, type) {
    tidySrc(row, type, '')
    SLOTS.forEach((s) => {
      if (s && row[s]) tidySrc(row[s], type, s)
    })
    return row
  }

  /* 猜出来的地址能不能真加载。跨域也能拿到 onload/onerror，不需要 CORS。 */
  function probe(url) {
    return new Promise((done) => {
      if (!url) {
        done(false)
        return
      }
      const img = new Image()
      img.onload = () => done(true)
      img.onerror = () => done(false)
      img.src = url
    })
  }

  /* 名片代号能不能用（主源、备用源各试一次） */
  async function cardOk(code) {
    if (!code) return false
    const c = slotCfg('characters', 'card')
    return (await probe(joinSrc(c.src, code))) || (await probe(joinSrc(c.alt, code)))
  }

  /* ---------------- 图源自检 ---------------- */
  /* 「字典里全是无图」有三种完全不同的原因，光看页面分不出来：
       ① 数据坏：代号（key）丢了 → 地址根本生成不出来，模板的 v-if 连 <img> 都不建，
                 缩略图是整块空白，页面上**不会**出现「无图」两个字
       ② 地址错：代号写成了中文 / 源里没这个代号 → 请求发出去了，服务器回 404
       ③ 取不到：这台设备到不了图源（DNS / 代理 / 拦截插件）→ 请求根本没发出去
     自检对三件事各打一枪：三个源的样张、生成不出地址的格子（纯本地算，不联网）、
     当前页签抽几条真地址。图加载失败时 JS 拿不到状态码，所以失败后再补一次
     no-cors 的 fetch：有响应 = 服务器到了（图不存在），直接抛错 = 根本没到。 */

  /* 一个地址能不能用：'ok' 图出来了 · 'http' 服务器到了但图没出来 · 'net' 请求没发出去 */
  function probeImg(url) {
    return new Promise((done) => {
      if (!url) {
        done('empty')
        return
      }
      let settled = false
      const finish = (v) => {
        if (settled) return
        settled = true
        done(v)
      }
      const timer = setTimeout(() => finish('net'), 8000)
      /* 统一转成绝对 URL：中文文件名 / 相对路径不会在 fetch 里直接抛错。
         探测地址带时间戳绕过浏览器缓存：图源缓存期很长，VPN / 代理返回的
         拦截页会被存下来，复用缓存会把「能取到」误判成「取不到」。 */
      const abs = new URL(url, location.href)
      abs.searchParams.set('t', String(Date.now()))
      const probeAbs = abs.href
      const img = new Image()
      img.onload = () => {
        clearTimeout(timer)
        finish('ok')
      }
      img.onerror = async () => {
        clearTimeout(timer)
        try {
          await fetch(probeAbs, { mode: 'no-cors', cache: 'no-store' })
          finish('http')
        } catch {
          finish('net')
        }
      }
      img.src = probeAbs
    })
  }

  /* 立绘没有源规则（官网直链存在条目里），样张就用字典里现成的那一条；
     字典还没载入时退回班尼特那张 */
  function artSample() {
    const row = (data.characters || []).find((r) => /^https?:\/\//i.test(r.art?.url || ''))
    return row
      ? row.art.url
      : 'https://webstatic.hoyoverse.com/upload/uploadstatic/contentweb/20200312/2020031220001589124.png'
  }

  function verdictOf(sources, noSrc, sample, noData, localOk = true) {
    if (!localOk) {
      return '连本站自己的图标都取不到：这台设备整体没网 / 代理没开，先恢复网络再跑自检。'
    }
    const okCount = sources.filter((s) => s.state === 'ok').length
    const all = (v) => sources.every((s) => s.state === v)
    if (all('net')) {
      return '三个图源一个都没到：这台设备连不上它们（DNS / 代理 / 拦截插件），跟字典无关。'
    }
    if (all('http')) {
      return '三个图源都有响应，但样张一张都取不到（404 / 403）：图源改了地址规则，或者有东西在改写图片请求（代理 / 拦截插件）。'
    }
    if (noData) {
      return '本地一条数据都没有：先点「载入」从仓库载入再跑自检（上面三行样张仍能看出这台设备取不取得到图源）。'
    }
    if (!okCount) {
      return '图源有响应但一张图都没给：中间有东西在拦（代理 / 拦截插件 / 认证页），换个网络或开无痕再试。'
    }
    const bad = sample.filter((r) => r.state !== 'ok').length
    if (!bad && !noSrc.length) {
      return '图源通、地址也能加载：这台设备取图没有问题。页面里还是无图，就开无痕窗口再试（多半是扩展拦了第三方图片）。'
    }
    if (!bad) {
      return `图源通、地址也能加载；另有 ${noSrc.length} 格地址是空的（见下，多半是还没实装、没有立绘的角色）。`
    }
    if (noSrc.length) {
      return `有 ${noSrc.length} 格生成不出地址，抽样的 ${bad} 条也加载不了：先点「载入」从仓库重载，再跑一次自检。`
    }
    return '地址发得出去、图却没出来：这些代号在源里没有对应的图（代号写错或源里没收录）。'
  }

  async function runCheck() {
    if (checking.value) return
    checking.value = true
    check.value = null
    try {
      const canaries = [
        { name: '主源 lunaris · 头像', url: joinSrc(DEFAULT_CONFIG.characters, 'Ambor') },
        { name: '备用源 yatta · 头像', url: joinSrc(DEFAULT_CONFIG.characters.alt, 'Ambor') },
        { name: '立绘 · 官网直链', url: artSample() },
      ]
      const sources = await Promise.all(
        canaries.map(async (c) => ({ ...c, state: await probeImg(c.url) })),
      )

      /* ① 数据：地址都生成不出来的格子（纯本地算） */
      const noSrc = []
      TYPES.forEach((t) => {
        data[t].forEach((row) => {
          ;slotsOf(t).forEach((s) => {
            if (!slotSrc(t, row, s).src) {
              noSrc.push({ type: t, name: row.name || row.key || '(未命名)', slot: s })
            }
          })
        })
      })

      /* ② 抽样：当前页签前 4 条（角色连立绘一起），看这台设备上能不能真加载 */
      const targets = []
      data[tab.value].slice(0, 4).forEach((row) => {
        ;slotsOf(tab.value).forEach((s) => {
          targets.push({
            name: row.name || row.key || '(未命名)',
            slot: s,
            url: slotSrc(tab.value, row, s).src,
          })
        })
      })
      const sample = await Promise.all(
        targets.map(async (t) => ({ ...t, state: await probeImg(t.url) })),
      )

      /* 同源样张：区分「整台设备没网」和「只有图源域名被拦」 */
      const localOk = (await probeImg(`${BASE}icons/icon-512.png`)) === 'ok'

      check.value = {
        at: Date.now(),
        sources,
        noSrc,
        sample,
        localOk,
        verdict: verdictOf(sources, noSrc, sample, TYPES.every((t) => !data[t].length), localOk),
      }
    } finally {
      checking.value = false
    }
  }

  /* ---------------- 缩略图底色 ---------------- */

  function starStyle(row) {
    if (row.star == null) return {}
    const base = STAR_COLORS[row.star] || '#939393'
    return { '--star-color': base, '--star-edge': darkenHex(base, 0.5) }
  }

  /* ---------------- 行的读写 ---------------- */

  /* 有序列表（按序号排好的副本） */
  function seqList(type) {
    return data[type].slice().sort((a, b) => (a.order || 0) - (b.order || 0))
  }

  /* 新增时默认排到最末尾 */
  function nextOrder(type) {
    return data[type].reduce((max, r) => Math.max(max, r.order || 0), 0) + 1
  }

  /* 插到第 position 位，然后整列重编 1…N（怪物 / 周刷：它们没有并列序号） */
  function placeSeq(type, row, position) {
    const rest = seqList(type).filter((r) => r !== row)
    const at = Math.min(Math.max(1, position || 1), rest.length + 1) - 1
    rest.splice(at, 0, row)
    rest.forEach((r, i) => {
      r.order = i + 1
    })
    markDirty()
  }

  /* 插到第 position 位，但**不重编**，只把中间那段挪一格。
     角色用它：两个旅行者故意共用序号 1，重编会把它们拆成 1 / 2。 */
  function shiftSeq(type, row, position) {
    const p = Math.max(1, position || 1)
    const cur = row.order || 0
    if (!cur) {
      data[type].forEach((r) => {
        if (r !== row && (r.order || 0) >= p) r.order = (r.order || 0) + 1
      })
    } else if (p < cur) {
      data[type].forEach((r) => {
        if (r !== row && (r.order || 0) >= p && (r.order || 0) < cur) r.order += 1
      })
    } else if (p > cur) {
      data[type].forEach((r) => {
        if (r !== row && (r.order || 0) > cur && (r.order || 0) <= p) r.order -= 1
      })
    }
    row.order = p
    markDirty()
  }

  function setOrder(row, value) {
    const v = String(value ?? '').trim()
    const next = v === '' ? 0 : parseInt(v, 10) || 0

    if (isSeq(tab.value)) {
      /* 序号 = 位置：改数字 = 插到那一位，后面的依次让位。
         角色用「挪一格」版（不重编），怪物 / 周刷用「重编 1…N」版 */
      if (tab.value === 'characters') shiftSeq(tab.value, row, next)
      else placeSeq(tab.value, row, next)
    } else {
      /* 武器 / 圣遗物：序号就是编号，直接写 */
      row.order = next
    }

    markDirty()
  }

  /* 改名字时沿用旧规则：另一条已经有这个名字就用它的序号，
     否则查字典序号表；都没有就保持当前序号。 */
  function findOrderByName(name, exclude) {
    if (!name) return 0
    const hit = data.characters.find((r) => r !== exclude && r.name === name && r.order)
    return hit ? hit.order : nameToOrder[name] || 0
  }

  function setName(row, value) {
    row.name = String(value ?? '').trim()
    if (tab.value === 'characters') {
      const next = row.name ? findOrderByName(row.name, row) || row.order || 0 : 0
      if (next !== row.order) row.order = next
    }
    markDirty()
  }

  /* 怪物专用：地方传奇在大世界和深渊里名字不一样，源只给深渊那个。
     打勾 = 以我手填的名字为准：同步不再改这个名字，图 / 星级 / 序号照旧跟源走。 */
  /* 整条冻结：同步不再碰这一行（名字、图、星级、序号都不动） */
  function setLock(row, value) {
    row.lock = !!value
    markDirty()
  }

  function setNameLock(row, value) {
    row.nameLock = !!value
    markDirty()
  }

  /* 副名称：怪物专用，Boss 封面的第二行。源里没有这一列（yatta 的 specialName
     会混进深渊变体人名），所以只认手填；清空就从条目里删掉，导出时也就不写。 */
  function setSub(row, value) {
    const v = String(value ?? '').trim()
    if (v) row.sub = v
    else delete row.sub
    markDirty()
  }

  /* 主标题：周刷 Boss 封面的大标题（两行，用回车分）。源里没有、只认手填；
     清空就从条目里删掉，导出时也就不写，封面会退回模式默认的那句。 */
  function setTitle(row, value) {
    const v = String(value ?? '').replace(/\r/g, '').trim()
    if (v) row.title = v
    else delete row.title
    markDirty()
  }

  /* 怪物的编号是**位置**（第几行）：改一个数字，后面的依次让位 ——
     50 行里把新加的第 51 行改成 20，原来的 20 变 21、21 变 22……整列永远是 1…N 连续。
     所以「上移 / 下移」= 把编号 ±1，走的是同一套插入逻辑。 */
  function canMove(row, delta) {
    const list = seqList(tab.value)
    const i = list.indexOf(row)
    const j = i + delta
    return i >= 0 && j >= 0 && j < list.length
  }

  /* 上移 / 下移 = 把序号挪一位，走同一套插入逻辑 */
  function moveRow(row, delta) {
    if (!canMove(row, delta)) return
    const target = seqList(tab.value).indexOf(row) + delta + 1
    if (tab.value === 'characters') shiftSeq(tab.value, row, target)
    else placeSeq(tab.value, row, target)
  }

  function setStar(row, value) {
    row.star = Number(value)
    markDirty()
  }

  function removeRow(row) {
    const idx = data[tab.value].indexOf(row)
    if (idx >= 0) data[tab.value].splice(idx, 1)
    /* 怪物 / 周刷：删完重编 1…N；角色不重编（会拆散共用序号 1 的两个旅行者） */
    if (tab.value === 'monsters' || tab.value === 'weekly') {
      seqList(tab.value).forEach((r, i) => {
        r.order = i + 1
      })
    }
    if (activeRef.value && toRaw(activeRef.value) === toRaw(row)) clearActive()
    markDirty()
    toast.success('已删除')
  }

  function clearTab() {
    /* 只清源来的：手填的（标记了 local）原样留着 */
    data[tab.value] = data[tab.value].filter((r) => r.local)
    clearActive()
    markDirty()
    toast.success(`已清空「${LABELS[tab.value]}」的源条目，手填 ${data[tab.value].length} 条保留`)
  }

  /* 选中一条就顺手补它缺的（名片最常见），补过就不再请求。
     以前这一步只在「名字框失焦」时发生，缺名片的行没人碰就一直缺着。 */
  function select(row) {
    setActive(row)
    if (row && tab.value === 'characters' && needFill(row)) {
      hydrate(row, row.key ? 'avatar' : 'name')
    }
  }

  /* 选中按对象引用存，改完名字 / 编号只要还是同一行，详情栏就不会关。
     保留这个函数是给界面「改完顺手补」的调用点一个统一入口。 */
  function reselect(row) {
    if (row) setActive(row)
  }

  /* ---------------- 槽位 ---------------- */

  function ensureSlot(row, slot) {
    if (!row[slot]) row[slot] = { key: '', url: '' }
    return row[slot]
  }

  /* 头像代号换了：名片如果原来只是「跟头像同名」（Ambor → Ambor），
     一起换；不同名（绮良良 Momoka / Kirara）或手填了 url / file 的不动。 */
  function syncCardKey(row, oldKey) {
    const card = row.card
    if (!card || card.url || card.file || !card.key) return false
    if (!oldKey || card.key !== oldKey) return false
    card.key = row.key
    return true
  }

  /* 落一个地址：
     1. 仓库路径（…/shared/…）→ 站点绝对路径，存 url
     2. 对得上主源规则 → 只记代号
     3. 对得上备用源规则 → 只记代号 + alt: true
     4. 两组都对不上 → 存 url 兜底 */
  function applyUrl(row, slot, raw) {
    const url = String(raw || '').trim()
    if (!url) return ''

    const type = tab.value
    const cls = classifyLink(url, { type, slot, codeFrom, slotForFolder, fileOk })
    if (cls.kind === 'none') {
      toast.error('认不出这个链接：仓库图请粘 images/gi/… 的完整地址，源图请粘带 UI_… 代号的地址')
      return ''
    }
    if (cls.kind === 'invalid') {
      toast.error(cls.reason)
      return ''
    }

    /* 仓库图：只存文件名，文件夹由链接里的路径决定 ——
       粘错槽位会自动归位，不再把整串链接写进字典 */
    if (cls.kind === 'file') {
      const target = cls.slot
      const o = target ? ensureSlot(row, target) : row
      o.file = cls.file
      o.url = ''
      o.key = ''
      delete o.alt
      if (target && target !== slot) {
        toast.success(`这是${SLOT_NAMES[target] || target}文件夹的图，已放到「${SLOT_NAMES[target] || target}」`)
      }
      markDirty()
      return ''
    }

    /* 既不是源也不是仓库：只留这一条死链 */
    if (cls.kind === 'url') {
      const o = slot ? ensureSlot(row, slot) : row
      o.url = url
      o.key = ''
      delete o.file
      delete o.alt
      markDirty()
      return ''
    }

    /* 源代号：数据里只存代号，地址靠 config 拼 */
    const code = cls.key
    const put = (o) => {
      o.key = code
      o.url = ''
      delete o.file
      if (cls.alt) o.alt = true
      else delete o.alt
    }

    if (slot) {
      const o = ensureSlot(row, slot)
      put(o)
      markDirty()
      return code
    }

    /* 头像：代号就是这一行的身份 —— 以你粘的为准 */
    const oldKey = row.key
    /* 角色：头像代号不能重复；三个分类：身份是 ID，同一张图可以被好几条共用 */
    if (type === 'characters' && code && data[type].some((r) => r !== row && r.key === code)) {
      toast.error('这个代号已经被另一条占用了')
      return ''
    }
    row.key = code
    put(row)
    /* 武器立绘跟头像同一个代号；角色名片同名时一起换 */
    ensureArt(type, row, oldKey)
    if (type === 'characters') syncCardKey(row, oldKey)
    markDirty()
    return code
  }

  function clearSlot(row, slot) {
    if (slot) delete row[slot]
    else {
      row.url = ''
      delete row.file
      delete row.alt
    }
    markDirty()
  }

  function setSlotAlt(row, slot, value) {
    if (slot) {
      const o = ensureSlot(row, slot)
      if (value) o.alt = true
      else delete o.alt
    } else if (value) row.alt = true
    else delete row.alt
    markDirty()
  }

  /* ---------------- 源优先级：lunaris（默认） > Amber（备用） ---------------- */

  /* 四个分类在 lunaris 的清单文件名 */
  const LU_LISTS = {
    characters: 'charlist',
    weapons: 'weaponlist',
    artifacts: 'artifactlist',
    monsters: 'monsterlist',
  }

  /* lunaris 只给 qualityType，Amber 给 rank —— 换算成同一档 */
  /* lunaris 只给 qualityType，Amber 给 rank —— 换算成同一档。
     ⚠ QUALITY_GREEN 同时盖住 1 星和 2 星（无锋剑 11101 与 银剑 11201 都是这一档），
        所以武器一律改用 id 里的星数（weaponStar），这张表只给其余分类用。 */
  const QUALITY_RANK = {
    QUALITY_ORANGE: 5,
    QUALITY_ORANGE_SP: 5,
    QUALITY_PURPLE: 4,
    QUALITY_BLUE: 3,
    QUALITY_GREEN: 1, /* 这一档有歧义（1★/2★ 都落在这里），武器不用它；别的分类暂时用不到 */
    QUALITY_GRAY: 1,
  }

  /* Genshin 武器 id = 1 + 武器类型 + 星数 + 序号：
     11101 无锋剑(1★) / 11201 银剑(2★) / 11419 「一心传」名刀(4★) / 11517 银昼(5★)。
     260 把武器逐条与 Amber 的 rank 对过：共同 id 253/253 一致，只有 lunaris 有的 7 把也自洽。 */
  const weaponStar = (id) => {
    const s = String(id)
    return s.length === 5 && s[0] === '1' ? Number(s[2]) || null : null
  }

  /* 各分类的图标字段名（角色的 CardImg 是 UI_Gacha_AvatarIcon_，要换成头像那套前缀） */
  const LU_ICON = {
    characters: (c) => String(c.CardImg || '').replace(/^UI_Gacha_AvatarIcon_/, 'UI_AvatarIcon_'),
    weapons: (c) => String(c.weaponIcon || ''),
    artifacts: (c) => String(c.setIcon || ''),
    monsters: (c) => String(c.icon || ''),
  }

  /* 版本号必须现读：lunaris 的清单路径带版本（现在 7.2.51），写死就永远停在旧版 */
  let lunarisVer = ''
  async function lunarisVersion() {
    if (lunarisVer) return lunarisVer
    const res = await fetch('https://api.lunaris.moe/data/version.json', { cache: 'no-store' })
    lunarisVer = (await res.json()).version
    return lunarisVer
  }

  /* lunaris 清单 → 与 Amber 同形状的条目（多一个 source 标记，供备用源判定用） */
  async function fetchLunarisList(type) {
    const res = await fetch(
      `https://api.lunaris.moe/data/${await lunarisVersion()}/${LU_LISTS[type]}.json`,
      { cache: 'no-store' },
    )
    if (!res.ok) throw new Error('HTTP ' + res.status)
    const list = await res.json()
    const out = {}
    Object.keys(list).forEach((id) => {
      const c = list[id] || {}
      const icon = LU_ICON[type](c)
      if (!icon) return
      out[id] = {
        id: Number(String(id).split('_')[0]) || 0,
        name: c.chsName,
        icon,
        rank: (type === 'weapons' ? weaponStar(id) : null) || QUALITY_RANK[c.qualityType] || null,
        route: c.enName || '',
        source: 'lunaris',
      }
    })
    return out
  }

  /* 取条目：lunaris 有就用 lunaris（含未实装），它没有的才落 Amber。
     两边 id 与图标代号逐条核对过，完全一致，所以覆盖不会产生重复行。 */
  async function fetchIndex(type) {
    const [lu, am] = await Promise.all([
      fetchLunarisList(type).catch(() => null),
      fetchAmber(type).catch(() => null),
    ])
    const merged = Object.assign({}, am || {})
    /* 星级以 Amber 的自报 rank 为准（它是精确星数；lunaris 的 qualityType 在低星档有歧义），
       Amber 没有这条时才用 lunaris 推出来的 rank */
    if (lu) {
      Object.keys(lu).forEach((id) => {
        const prev = merged[id]
        merged[id] = prev && prev.rank != null ? { ...lu[id], rank: prev.rank } : lu[id]
      })
    }
    if (!Object.keys(merged).length) throw new Error('两个源都没拿到' + LABELS[type])
    return merged
  }

  /* ---------------- Amber（备用源） ---------------- */

  async function fetchAmber(type) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 20000)
    try {
      const res = await fetch(AMBER_ENDPOINTS[type], { signal: controller.signal, cache: 'no-store' })
      if (!res.ok) throw new Error('HTTP ' + res.status)
      const json = await res.json()
      return (json.data && json.data.items) || json.data || json
    } finally {
      clearTimeout(timer)
    }
  }

  /* 名片表 → 英文名索引 + 代号索引，只收 type === 'bond'
     （纪行 / 活动 / 成就名片不属于任何角色） */
  async function fetchCardMap() {
    if (cardMap) return cardMap
    const items = await fetchAmber('namecard')
    const map = { byRoute: {}, byCode: {} }

    Object.keys(items).forEach((k) => {
      const it = items[k]
      if (!it || it.type !== 'bond' || !it.icon || !it.name) return
      const code = codeFrom(it.icon, 'characters', 'card')
      if (!code) return

      const route = routeKey(it.route)
      if (route && !map.byRoute[route]) map.byRoute[route] = code
      if (!map.byCode[code]) {
        map.byCode[code] = { code, route, who: String(it.name).split('·')[0].trim() }
      }
    })

    cardMap = map
    return map
  }

  /* 角色条目 → 名片代号：
     ① 源直接给的（详情接口 nameCard）② 按英文名 route 对上 ③ 同名代换 */
  function cardCodeFor(item, cards = null) {
    if (item.nameCard?.icon) return codeFrom(item.nameCard.icon, 'characters', 'card')
    const hit = cards?.byRoute[routeKey(item.route)]
    if (hit) return hit
    return codeFrom(item.icon, 'characters', 'card')
  }

  /* API 条目 → 字段。**不带任何排除规则**，手动粘贴也用它。 */
  function deriveFields(type, item, cards = null) {
    if (type === 'characters') {
      const out = { name: item.name, en: item.route || '', star: item.rank || 5, order: nameToOrder[item.name] || 0 }
      const card = item.cardCode || cardCodeFor(item, cards)
      if (card) out.card = { key: card, url: '' }
      return out
    }
    if (type === 'weapons') {
      return { name: item.name, star: item.rank || 5, order: item.id || 0 }
    }
    if (type === 'artifacts') {
      /* lunaris 的圣遗物不给 levelList，只给 qualityType —— 落到 rank */
      const star =
        Array.isArray(item.levelList) && item.levelList.length
          ? Math.max.apply(null, item.levelList)
          : item.rank || 5
      return { name: item.name, star, order: item.id || 0 }
    }
    return { name: item.name, star: null, order: item.id || 0 }
  }

  function transformAmber(type, items, cards = null) {
    const kept = {}
    const skipped = new Set()

    /* 怪物 2 区（正经 id）的名字集合，给下面认重复用 */
    const baseNames = new Set(
      type === 'monsters'
        ? Object.keys(items)
            .filter((id) => id.startsWith('2'))
            .map((id) => items[id]?.name)
            .filter(Boolean)
        : [],
    )

    Object.keys(items).forEach((id) => {
      const item = items[id]
      if (!item || !item.icon || !item.name) return
      const code = codeFrom(item.icon, type)
      if (!code) return

      if (type === 'characters') {
        /* 只排除官方旅行者（字典里是两条自制条目）和拆包占位角色；
           其余全部收下 —— 新角色直接新增，旧角色在合并阶段再确认差异 */
        if (isTravelerName(item.name) || OFFICIAL_TRAVELER_RE.test(item.icon) || PLACEHOLDER_RE.test(item.name)) {
          skipped.add(code)
          return
        }
      } else if (type === 'weapons') {
        const order = item.id || 0
        if (order < 10000 || order >= 100000) {
          skipped.add(code)
          return
        }
      } else if (type === 'monsters') {
        const mid = String(item.id || '')
        if (mid.startsWith('28')) {
          skipped.add(code)
          return
        }
        /* 3 / 8 区是 lunaris 给同一只怪另开的重复 id（还有 (test)WQ-BOSS- 这种测试条目）：
           名字在 2 区已经有的就跳过，按 **id** 记进排除表（不记代号 ——
           同一个代号常被好几条共用，记代号会把正经条目一起清掉）。
           第 2 遍合并时，本地那些 3 / 8 序号的旧行就是靠这个被清掉的。 */
        if (/^[38]/.test(mid) && baseNames.has(item.name)) {
          skipped.add(mid)
          return
        }
      }

      /* 识别码：角色是头像代号（合并时再换成中文名）；武器 / 圣遗物 / 怪物是 **ID** ——
         同一张图被好几条共用（怪物 842 条 → 384 个代号，168 个被共用），
         按代号归并会把它们合成一条，所以按 ID 存、各列一行。 */
      const keepKey = type === 'characters' ? code : String(item.id || code)

      /* source 带上：只有备用源有的条目，建行时要把图切到备用源 */
      /* 非角色的字典键是 ID，图标代号必须存进条目里 —— 不然载入 / 同步后
         row.key 是空的，头像拼不出来、代号也显示空白 */
      kept[keepKey] = { ...deriveFields(type, item, cards), key: code, source: item.source }
    })

    return { kept, skipped }
  }

  /* 一张扁平索引：代号 / 小写代号 / id / 中文名 都能查到条目。
     角色额外登记英文名和名片代号，供「粘名片 URL」反查。 */
  async function ensureAmberIndex(type) {
    if (amberIndex[type]) return amberIndex[type]

    const [items, cards] = await Promise.all([
      fetchIndex(type),
      type === 'characters' ? fetchCardMap().catch(() => null) : Promise.resolve(null),
    ])

    /* 同一个代号可能对应好几条（一张图被好几条共用）→ 另外存一份多值表，新增时挑用 */
    const map = { byCode: {} }
    Object.keys(items).forEach((k) => {
      const raw = items[k]
      if (!raw || !raw.icon || !raw.name) return
      const code = codeFrom(raw.icon, type)
      if (!code) return
      /* 名片代号一次算好挂上去，后面 hydrate / addByName 直接用 */
      const item = cards ? { ...raw, cardCode: cardCodeFor(raw, cards) } : raw

      /* 同一个代号可能对应好几条 → 全存一份，新增时挑用。
         map[code] 保持「末位赢」= 默认主源 lunaris（它的条目排在后面）。 */
      if (!map.byCode[code]) map.byCode[code] = []
      map.byCode[code].push(item)
      map[code] = item
      if (!map[code.toLowerCase()]) map[code.toLowerCase()] = item
      if (raw.id != null && !map[String(raw.id)]) map[String(raw.id)] = item
      if (!map['n:' + raw.name]) map['n:' + raw.name] = item

      if (type === 'characters') {
        const rt = routeKey(raw.route)
        if (rt && !map['r:' + rt]) map['r:' + rt] = item
        const cc = item.cardCode
        if (cc && !map['c:' + cc]) map['c:' + cc] = item
        /* 名片代号 == 头像代号的情况也登记一份（公子 Tartaglia / 一斗 Itto） */
        if (!map['c:' + code]) map['c:' + code] = item
      }
    })

    amberIndex[type] = map
    return map
  }

  /* 源里按中文名找条目（各分类都适用，「n:」是索引里的中文名键） */
  async function itemByName(name) {
    const n = String(name || '').trim()
    if (!n) return null
    const map = await ensureAmberIndex(tab.value)
    return map['n:' + n] || map['n:' + n.split('·')[0]] || null
  }

  /* 反查：这一条对应源里的哪个条目。from = 'name' | 'avatar' | 'card' */
  async function itemFrom(row, from) {
    if (from === 'name') return itemByName(row.name)

    if (from === 'card') {
      const c = codeFrom(row.card?.key || row.card?.url || '', 'characters', 'card')
      if (!c) return null
      const map = await ensureAmberIndex('characters')
      if (map['c:' + c]) return map['c:' + c]
      if (map[c]) return map[c]
      const cards = await fetchCardMap().catch(() => null)
      const hit = cards?.byCode[c]
      if (!hit) return null
      return map['r:' + hit.route] || map['n:' + hit.who] || null
    }

    if (!row.key) return null
    const map = await ensureAmberIndex('characters')
    return map[row.key] || map[String(row.key).toLowerCase()] || null
  }

  /* 补齐这一条：名字、头像代号、星级、名片代号。
     只有空着的才补 —— 你填过的绝不覆盖。 */
  async function hydrate(row, from) {
    let item = null
    try {
      item = await itemFrom(row, from)
    } catch {
      item = null
    }
    if (!item && !row.key) return false

    let changed = false
    if (!row.name && item?.name) {
      row.name = item.name
      changed = true
    }
    if (!row.key && item) {
      row.key = codeFrom(item.icon, 'characters')
      changed = true
    }
    if (row.star == null && item?.rank) {
      row.star = item.rank
      changed = true
    }

    /* 这条只有备用源（Amber）有 → 图也走备用源，否则拼出来的是主源的 404 */
    if (item?.source === 'amber' && !row.alt && !row.url) {
      row.alt = true
      changed = true
    }

    /* 名片：源里给了就用源的；源里没有这个角色（未实装）就同名代换，
       代换出来的地址要真能加载才算数 */
    if (missingCard(row) && row.key) {
      const code = item?.cardCode || ((await cardOk(row.key)) ? row.key : '')
      if (code) {
        row.card = { key: code, url: '' }
        changed = true
      }
    }

    if (changed) markDirty()
    return changed
  }

  /* ---------------- 新增（名字 / 链接 一个入口） ---------------- */

  /* ---------------- 新增：ID / 代号 / 链接 / 中文名 一个入口 ---------------- */

  /* 「新增」时同代号命中多条的候选列表（界面来挑） */
  const addCandidates = ref([])

  /* ID 是唯一值 → 直接定位一条 */
  async function itemById(id) {
    const map = await ensureAmberIndex(tab.value)
    return map[String(id)] || null
  }

  /* 代号 → 可能命中多条（同一张图被好几条共用），返回全部候选 */
  async function itemsByKey(key) {
    const map = await ensureAmberIndex(tab.value)
    const list = map.byCode?.[key] || []
    return list.length ? list : map[key] ? [map[key]] : []
  }

  /* 解析「新增」输入：ID / 代号 / 带代号的链接 / 中文名 → 候选条目。
     ID 唯一命中；代号或链接先取代号、可能命中多条（交给界面挑）；最后兜底按中文名。 */
  async function resolveAdd(text) {
    const s = String(text || '').trim()
    if (!s) return []
    /* ID：纯数字且长度 ≥ 5（怪物 8 位、武器 / 圣遗物 5 位）；代号都带字母或下划线，不会撞 */
    if (/^\d{5,}$/.test(s)) {
      const hit = await itemById(s)
      if (hit) return [hit]
    }
    const key = codeFrom(s, tab.value)
    if (key) {
      const hits = await itemsByKey(key)
      if (hits.length) return hits
    }
    const hit = await itemByName(s)
    return hit ? [hit] : []
  }

  /* 用一条源条目建一行（addByName / 挑候选 共用） */
  function addItem(item, fallbackName = '') {
    const type = tab.value
    const f = deriveFields(type, item)
    const row = {
      key: codeFrom(item.icon, type),
      name: f.name || fallbackName || '',
      order: f.order || 0,
      star: f.star,
    }
    if (f.en) row.en = f.en
    /* 源里这条只有备用源有 → 图也走备用源 */
    if (item.source === 'amber') row.alt = true
    if (f.card) row.card = { ...f.card }
    /* 新角色排到末尾：序号是手排的，不能让源里的 0 把它顶到最前面 */
    if (type === 'characters' && !row.order) row.order = nextOrder(type)
    ensureArt(type, row)
    data[type].push(row)
    markDirty()
    /* 新建的这行直接选中：详情栏打开，之后填序号不会再弹回去 */
    setActive(row)
    return row
  }

  /* 同代号命中多条时挑一条建行 */
  function pickAddCandidate(item) {
    const row = addItem(item)
    addCandidates.value = []
    toast.success(`已加入「${row.name}」`)
    return row
  }

  /* 按中文名从源里捞一条出来（四个分类都能用） */
  async function addByName(name) {
    const type = tab.value
    const n = String(name || '').trim()
    if (!n) {
      toast.error('先填名字')
      return false
    }
    if (data[type].some((r) => r.name === n)) {
      toast.error(`「${n}」已经在列表里了`)
      return false
    }

    let item = null
    try {
      item = await itemByName(n)
    } catch (e) {
      toast.error('取源失败：' + e.message)
      return false
    }
    if (!item) {
      toast.error(`源里没有「${n}」——可以粘它的图标链接`)
      return false
    }
    if (type === 'characters' && OFFICIAL_TRAVELER_RE.test(item.icon)) {
      toast.error('旅行者是特殊条目（字典里已经占位），不用新增')
      return false
    }

    const row = addItem(item, n)
    toast.success(`已加入「${row.name}」`)
    return true
  }

  /* 一个输入框干四件事：
     单行 → 解析：ID / 代号 / 链接 / 中文名 都能认；能定到唯一一条就建行，
           定不到唯一一条（同一张图被好几条共用）就把候选交给界面挑。
     多行 → 走批量解析（粘链接那套，本来就会自己查源补名字 / 序号）。 */
  async function addFromInput(text) {
    const lines = String(text || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)

    if (!lines.length) {
      toast.error('先填点什么')
      return false
    }

    const one = lines.length === 1 ? lines[0] : ''
    if (one) {
      /* 怪物不做源匹配：源只负责给图。按链接 / 代号建一行，名字手填、编号自动
         排到末尾（顺序号）。名字只有「含中文」的输入才认 —— 源里的正式名和游戏
         里常不一样。身份就是代号，所以同一只怪不要建两行。 */
      if (tab.value === 'monsters' || tab.value === 'weekly') {
        const key = codeFrom(one, tab.value)
        if (!key) {
          toast.error('没认出代号：粘这只怪的图标链接，或直接填代号（如 Slime_Moon_01）')
          return false
        }
        const same = data[tab.value].find((r) => r.key === key)
        if (same) {
          setActive(same)
          toast.error(`「${same.name || key}」已经在列表里了`)
          return false
        }
        const isUrl = /^https?:/i.test(one)
        const name = !isUrl && /[^\x00-\x7F]/.test(one) ? one : ''
        const row = { key, name, order: nextOrder(tab.value), star: null, local: true }
        data[tab.value].push(row)
        markDirty()
        setActive(row)
        return true
      }
      const cands = await resolveAdd(one)
      if (!cands.length) {
        /* 源里没有这条：链接 / 代号读出来的 key 直接建一行，
           剩下的（名字、序号、星级）留手填；标 local 让「清空」认得它 */
        const key = codeFrom(one, tab.value)
        if (!key) {
          toast.error('没认出来：可以是 ID（如 26310601）、代号（如 Chimera_OwlPangolin_02）、图标链接，或中文名')
          return false
        }
        const isUrl = /^https?:/i.test(one)
        const row = {
          key,
          name: isUrl ? '' : one,
          order: tab.value === 'characters' ? nextOrder(tab.value) : 0,
          star: null,
          local: true,
        }
        ensureArt(tab.value, row)
        data[tab.value].push(row)
        markDirty()
        setActive(row)
        /* 角色：源里没有也可能是源表还没收录，选中后立刻按代号补一次名片 */
        if (tab.value === 'characters') await hydrate(row, 'avatar')
        return true
      }
      if (cands.length === 1) {
        addItem(cands[0], one)
        return true
      }
      /* 同一张图被好几条共用 → 交给界面挑 */
      addCandidates.value = cands
      return false
    }

    await parsePastedUrls(lines.join('\n'))
    return true
  }

  /* ---------------- 粘贴链接（批量） ---------------- */

  async function parsePastedUrls(text) {
    const type = tab.value
    const urls = String(text || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && (/^https?:\/\//i.test(l) || !!repoUrl(l) || !!codeFrom(l, type)))

    if (!urls.length) {
      toast.error('没认出链接或代号')
      return
    }

    const list = data[type]
    const byKey = {}
    list.forEach((row) => {
      if (row.key) byKey[row.key] = row
    })

    const created = []
    urls.forEach((url) => {
      const repo = repoUrl(url)
      const code = repo ? '' : codeFrom(url, type)
      if (!code && !repo) return
      const key = code || repo.split('/').pop()

      const existing = byKey[key]
      if (existing) {
        applyUrl(existing, '', url)
        return
      }
      const row = {
        key,
        name: '',
        order: type === 'characters' ? nextOrder(type) : 0,
        star: type === 'monsters' ? null : 5,
      }
      /* 有代号就只存代号（出图默认主源，勾了「备用源」才走 yatta）；没代号才留 URL */
      if (!code) row.url = repo || url
      ensureArt(type, row)
      list.push(row)
      byKey[key] = row
      created.push(row)
    })

    markDirty()

    if (created.length) {
      busy.value = '正在查询补全…'
      let map = {}
      try {
        map = await ensureAmberIndex(type)
      } catch {
        /* 查不到就保持空名字，不阻断流程 */
      }

      let changed = false
      for (const row of created) {
        const item = map[row.key] || map[String(row.key).toLowerCase()]
        if (item) {
          const f = deriveFields(type, item)
          if (f.name && f.name !== row.name) {
            row.name = f.name
            changed = true
          }
          if (f.star != null && f.star !== row.star) {
            row.star = f.star
            changed = true
          }
          if (f.order && f.order !== row.order) {
            row.order = f.order
            changed = true
          }
          if (f.card && !row.card) {
            row.card = { ...f.card }
            changed = true
          }
        }
        /* 源里没有这个角色（未实装）：名片代号同名代换，验得出来就填 */
        if (type === 'characters' && missingCard(row) && row.key) {
          if (await cardOk(row.key)) {
            row.card = { key: row.key, url: '' }
            changed = true
          }
        }
      }

      if (changed) markDirty()
      busy.value = ''
    }

    toast.success('解析完成')
  }

  /* ---------------- 同步（合并规则 v13） ---------------- */

  /* 返回 { entry, conflicts }：
     conflicts = 源里的代号与你手填的代号不一致的项，**先按你的保留**，
     交给界面弹窗让你逐条选。 */
  async function syncFromAmber() {
    const before = JSON.parse(JSON.stringify(data))
    const conflicts = []

    /* 角色要额外的名片表：头像列表接口不带 nameCard */
    let cards = null
    busy.value = '正在拉取名片表…'
    try {
      cards = await fetchCardMap()
    } catch {
      cards = null
    }

    const amber = {}
    const excluded = {}
    for (const type of TYPES) {
      /* 怪物不做源匹配：不拉源、不合并；图只用源地址按代号拼（lunaris 主 / yatta 备）。
         本地怪物行（含手填的）会在下面的合并里被原样保留。 */
      if (type === 'monsters' || type === 'weekly') {
        amber[type] = {}
        excluded[type] = new Set()
        continue
      }
      busy.value = '正在拉取' + LABELS[type] + '…'
      try {
        const picked = transformAmber(
          type,
          await fetchIndex(type),
          type === 'characters' ? cards : null,
        )
        amber[type] = picked.kept
        excluded[type] = picked.skipped
      } catch (e) {
        busy.value = ''
        toast.error(`同步失败：${LABELS[type]} - ${e.message}`)
        return null
      }
    }

    busy.value = '正在合并数据…'

    /* 同步可能把当前选中的行换掉（data 整个重建），先记住旧识别码，末尾再选回来 */
    const keepIdent = activeKey.value

    TYPES.forEach((type) => {
      const merged = {}
      const byIdent = {}
      const byName = {}
      const byKey = {}
      const byEn = {}
      ;(data[type] || []).forEach((row) => {
        if (!row.key && !row.order) return
        byIdent[identOf(type, row)] = row
        if (row.name && !byName[row.name]) byName[row.name] = row
        if (row.key && !byKey[row.key]) byKey[row.key] = row
        if (type === 'characters' && row.en) byEn[row.en] = row
      })

      /* 新角色排到末尾，不插入、不重编已有手排顺序 */
      let nextCharOrder = 1 + (data[type] || []).reduce((max, r) => Math.max(max, r.order || 0), 0)

      /* 1. 每个源条目：先按识别码找本地行（角色 = 昵称可能改过，再按头像代号找），
            找不到再按名字找。找到就合并 —— 手填的槽位留着，其余按下面规则走 */
      Object.keys(amber[type] || {}).forEach((idKey) => {
        const item = amber[type][idKey]
        /* 旅行者一家手动维护：源里出现同名条目也一律跳过 */
        if (type === 'characters' && isTravelerName(item.name)) return
        const prev =
          byIdent[idKey] ||
          (item.name ? byName[item.name] : null) ||
          (type === 'characters' ? byKey[idKey] || byEn[item.en] : null)

        if (!prev) {
          /* 新行：source 是源标记，不进字典；只有 Amber 有的条目图走备用源 */
          const row = { ...item }
          delete row.source
          if (item.source === 'amber') row.alt = true
          /* 角色新行直接排到最末尾；武器 / 圣遗物用源里的编号 */
          if (type === 'characters') row.order = nextCharOrder++
          ensureArt(type, row)
          merged[identOf(type, row)] = row
          return
        }
        if (prev.lock) {
          merged[identOf(type, prev)] = cloneRow(prev) /* lock：整条都不碰 */
          return
        }

        const next = cloneRow(prev)
        /* 这条只有备用源有，而本地这行还没定图 → 图走备用源 */
        if (item.source === 'amber' && !prev.url && !prev.alt) next.alt = true

        const pushDiff = (field, mine, theirs) => {
          conflicts.push({
            type,
            rowIdent: identOf(type, prev),
            rowKey: prev.key || '',
            name: prev.name || item.name || '',
            field,
            mine: mine ?? '',
            theirs: theirs ?? '',
          })
        }

        if (type === 'characters') {
          /* 名字：空着就补；和源不一样先留你的，弹窗确认 */
          if (!next.name && item.name) next.name = item.name
          else if (item.name && next.name !== item.name) pushDiff('name', next.name, item.name)

          /* 头像代号：空着就补；不一样先留你的，弹窗确认 */
          if (!next.key && item.key) next.key = item.key
          else if (item.key && next.key !== item.key) pushDiff('key', next.key, item.key)

          /* 名片：手填 url / file / 手动切备用源的一律不动；
             空着补源；代号不一样先留你的，弹窗确认 */
          const cardManual = !!(next.card && (next.card.url || next.card.file || next.card.alt))
          if (cardManual) {
            /* keep */
          } else if (!next.card) {
            if (item.card) next.card = { ...item.card }
          } else if (!next.card.key) {
            if (item.card) next.card = { ...item.card }
          } else if (item.card?.key && next.card.key !== item.card.key) {
            pushDiff('card', next.card.key, item.card.key)
          }

          /* 星级：空着补源；不一样也先确认 */
          if (next.star == null && item.star != null) next.star = item.star
          else if (item.star != null && next.star !== item.star) pushDiff('star', next.star, item.star)

          /* 序号永远不动：角色顺序是手排的 */
          if (item.en) next.en = item.en
        } else {
          if (item.name) next.name = item.name
          if (item.en) next.en = item.en
          if (item.star != null) next.star = item.star
          if (item.order) next.order = item.order
          /* 武器 / 圣遗物：key 只是拼图代号，源是唯一真源；立绘跟着走 */
          if (item.key) next.key = item.key
          ensureArt(type, next, prev.key)
        }

        merged[identOf(type, next)] = next
      })

      /* 2. 源里没提到的本地行：原样留着（下架了，或者你手工加的）。
            硬排除的例外 —— 连本地旧条目一起清掉 */
      Object.keys(byIdent).forEach((k) => {
        if (merged[k]) return
        const local = byIdent[k]
        /* 旅行者一家：手动维护，永远保留、永远不改 */
        if (type === 'characters' && isTravelerName(local.name)) {
          merged[k] = cloneRow(local)
          return
        }
        /* excluded 里存的是图标代号（比如 '28' 开头的动物），识别码是 ID → 两个都查 */
        if (excluded[type].has(k) || excluded[type].has(local.key)) return
        merged[k] = cloneRow(local)
      })

      /* 键是识别码（角色 = 中文名、武器 / 圣遗物 = 编号、怪物 = 代号），
         key 始终是图标代号（拼图用）—— 谁也不能拿 k 覆盖它 */
      data[type] = Object.keys(merged).map((k) => cloneRow(merged[k]))
    })

    /* 行对象在合并时被换成新副本了：按旧识别码把选中找回来 */
    if (keepIdent) {
      setActive(data[tab.value].find((r) => identOf(tab.value, r) === keepIdent) || null)
    }

    /* ---- 源里没有的角色（未实装）：同步补不到名片，这里按「代号同名代换」再试一次 ---- */
    const holes = data.characters.filter((r) => r.key && missingCard(r))
    if (holes.length) {
      busy.value = `正在补名片（${holes.length} 条）…`
      for (const row of holes) {
        if (await cardOk(row.key)) {
          row.card = { key: row.key, url: '' }
          markDirty()
        }
      }
    }

    /* ---- 立绘：从图片字典灌进来 ----
       「有差异就更新」：字典是立绘的唯一来源，要改某张图就改字典。
       按名字对；名字对不上、而这个序号只有一个角色时才退到按序号对。 */
    busy.value = '正在导入立绘对照…'
    let portraitNote = ''
    try {
      const list = await fetchPortraits()
      if (list.length) {
        const byName = {}
        const byOrder = {}
        data.characters.forEach((row) => {
          if (row.name && !byName[row.name]) byName[row.name] = row
          if (row.order) (byOrder[row.order] = byOrder[row.order] || []).push(row)
        })

        let applied = 0
        const missed = []

        list.forEach((p) => {
          let row = byName[p.name]
          if (!row) {
            const same = byOrder[p.order]
            if (same && same.length === 1) row = same[0]
          }
          if (!row) {
            missed.push(p.name)
            return
          }

          const cur = row.art
          if (cur && (cur.key || '') === p.art.key && (cur.url || '') === p.art.url) return

          row.art = { ...p.art }
          applied++
        })

        const still = data.characters.filter((r) => missingArt(r)).length
        const head = missed.slice(0, 4).join('、')
        portraitNote =
          `立绘：写入 ${applied} 项` +
          (missed.length ? ` · 没对上 ${missed.length}（${head}${missed.length > 4 ? '…' : ''}）` : '') +
          (still ? ` · 仍缺 ${still} 项` : '')
      }
    } catch (e) {
      portraitNote = '立绘对照没读到：' + e.message
    }

    markDirty()
    busy.value = ''
    if (portraitNote) toast.success(portraitNote)

    const entry = { at: Date.now(), first: !before.characters.length, kinds: diffTypes(before, data) }
    log.value = [entry, ...log.value].slice(0, MAX_LOG)
    saveLog()
    return { entry, conflicts }
  }

  /* 把弹窗里选中的项落到数据上。
     同一行的 name / key / card / star 可能一起改：先按旧识别码分组找到行，
     再一次性落，避免改了 name 之后后面按旧识别码找不到。 */
  function applyConflicts(items) {
    let done = 0
    const groups = new Map()
    items.forEach((c) => {
      const id = `${c.type}|${c.rowIdent}`
      if (!groups.has(id)) {
        groups.set(id, { type: c.type, ident: c.rowIdent, rowKey: c.rowKey, items: [] })
      }
      groups.get(id).items.push(c)
    })

    groups.forEach((g) => {
      const list = data[g.type] || []
      const row =
        list.find((r) => identOf(g.type, r) === g.ident) ||
        list.find((r) => r.key && r.key === g.rowKey)
      if (!row) return

      g.items.forEach((c) => {
        if (c.field === 'name') {
          if (!c.theirs) return
          if (list.some((r) => r !== row && r.name === c.theirs)) return
          row.name = c.theirs
        } else if (c.field === 'key') {
          if (list.some((r) => r !== row && r.key === c.theirs)) return
          const oldKey = row.key
          row.key = c.theirs
          if (g.type === 'characters') syncCardKey(row, oldKey)
          ensureArt(g.type, row, oldKey)
        } else if (c.field === 'card') {
          row.card = { ...(row.card || {}), key: c.theirs, url: '' }
          delete row.card.file
        } else if (c.field === 'star') {
          row.star = Number(c.theirs) || row.star
        }
        done++
      })
    })
    if (done) markDirty()
    toast.success(done ? `已更新 ${done} 项` : '没有改动')
  }

  function diffTypes(beforeData, afterData) {
    const cut = (arr, n) => (arr.length > n ? arr.slice(0, n) : arr)
    const MAX = 30

    const out = {}
    TYPES.forEach((type) => {
      const before = beforeData[type] || []
      const after = afterData[type] || []
      const left = before.slice()
      const added = []
      const renamed = []

      after.forEach((row) => {
        const id = identOf(type, row)
        let i = left.findIndex((r) => identOf(type, r) === id)
        /* 角色改名：识别码就是名字，按头像代号再认一次；
           其余分类名字变了识别码不变，不会走到这里。
           只在剩余行里唯一命中才认，避免武器同图标代号（11419/11421）认错。 */
        if (i < 0 && row.key) {
          const hits = left.map((r, n) => (r.key === row.key ? n : -1)).filter((n) => n >= 0)
          if (hits.length === 1) i = hits[0]
        }

        if (i < 0) {
          added.push({ key: row.key, name: row.name || '' })
          return
        }
        const old = left.splice(i, 1)[0]
        if ((old.name || '') !== (row.name || '')) {
          renamed.push({ key: row.key, from: old.name || '', to: row.name || '' })
        }
      })

      const gone = left.map((r) => ({ key: r.key, name: r.name || '' }))

      out[type] = {
        from: before.length,
        to: after.length,
        added: cut(added, MAX),
        addedMore: Math.max(0, added.length - MAX),
        renamed: cut(renamed, MAX),
        renamedMore: Math.max(0, renamed.length - MAX),
        gone: cut(gone, MAX),
        goneMore: Math.max(0, gone.length - MAX),
      }
    })
    return out
  }

  /* ---------------- 导出 ---------------- */

  function exportDict() {
    /* 空字典导出 = 全站没图：这条路上已经摔过两次（一次是空键写坏语法，一次是
       编辑器还没载入就点导出，写出 40 行的空字典），先在门口拦住。 */
    const total = TYPES.reduce((n, t) => n + data[t].length, 0)
    if (!total) {
      toast.error('一条都没有，先点「载入」把仓库里的字典拿回来 —— 别导出空文件')
      return
    }
    /* 没有识别码的行 serializeDict 会整条丢掉（filter(identOf)），
       以前不吭声，导出的文件比改之前少几条也没人知道。 */
    const lost = []
    TYPES.forEach((t) => {
      data[t].forEach((row) => {
        if (!identOf(t, row)) lost.push(`${LABELS[t]}「${row.name || '没名字'}」`)
      })
    })
    if (lost.length) {
      const head = lost.slice(0, 3).join('、')
      toast.error(
        `${head}${lost.length > 3 ? ` 等 ${lost.length} 条` : ''}没有识别码，导出会丢掉，先补名字 / 代号`,
      )
      return
    }

    const text = serializeDict(config, data)
    const blob = new Blob([text], { type: 'text/javascript;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'image-dict.js'
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 30000)

    dirty.value = false
    writeLocal()
    toast.success(`已导出 image-dict.js · ${total} 条`)
  }

  /* ---------------- 启动 ---------------- */

  async function init() {
    loading.value = true
    await loadCharOrder()
    readLocal()
    /* 本地没有草稿（第一次打开 / 换了设备 / 清了站点数据）→ 直接从仓库载入。
       以前这里什么都不做：页面打开就是「全部 0 · 当前分类还没有条目」，
       看着像字典坏了；这时候点「导出」还会写出一份空字典，存进仓库全站没图。
       有草稿就照旧以草稿为准，不覆盖正在改的东西。 */
    if (!TYPES.some((t) => data[t].length)) await loadDict()
    loading.value = false
  }

  return {
    /* 状态 */
    loading,
    busy,
    tab,
    search,
    dirty,
    filter,
    data,
    log,
    check,
    checking,
    /* 派生 */
    filtered,
    sorted,
    infoText,
    counts,
    activeRow,
    activeKey,
    clearActive,
    missingCard,
    missingArt,
    needFill,
    /* 行操作 */
    slotSrc,
    starStyle,
    setOrder,
    setName,
    setNameLock,
    setLock,
    setStar,
    setSub,
    setTitle,
    moveRow,
    canMove,
    isSeq,
    slotsOf,
    orderDigits,
    resolveAdd,
    addItem,
    addCandidates,
    pickAddCandidate,
    removeRow,
    clearTab,
    select,
    reselect,
    /* 槽位与反查 */
    applyUrl,
    clearSlot,
    hydrate,
    hasAlt,
    slotAlt,
    setSlotAlt,
    /* 新增 */
    addFromInput,
    addByName,
    /* 业务 */
    init,
    loadDict,
    runCheck,
    syncFromAmber,
    applyConflicts,
    exportDict,
    /* 常量 */
    TYPES,
    identOf,
    LABELS,
    SLOTS,
    SLOT_LABELS,
    CHECK_LABEL,
    FILTERS,
  }
}
