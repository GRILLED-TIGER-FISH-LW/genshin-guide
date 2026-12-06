<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, toRaw, watch } from 'vue'
import { ICONS } from 'virtual:gg-icons'
import { ArrowDown, ArrowUp, Delete, Download, Refresh, Upload } from '@element-plus/icons-vue'
import { ElMessageBox } from 'element-plus'
import DockCta from '../components/DockCta.vue'
import PreviewFrame from '../components/PreviewFrame.vue'
import { dictEntry, loadUiIcons, matchIconInfo } from '../composables/useIconLib.js'
import { useToast } from '../composables/useToast.js'
import { download, loadImageMeta, svgToPng, urlToDataURL } from '../lib/assets.js'
import * as fonts from '../lib/fonts.js'
import {
  elementColors, PANEL_PRIMARY_KEYS, PANEL_PRIMARY_LABELS, SVG_H, SVG_W,
  TEAM_MAX, WEAPON_LABELS, WEAPON_MAX, WEAPON_ORDER,
} from '../lib/guideConsts.js'
import * as guide from '../lib/guideChart.js'
import { clearDraft, fetchRepoSave, loadDraft, normalizeGuide, rematchMissing, saveDraft } from '../lib/guideStore.js'

/* 角色卡一图流 · 界面（控件全量走 Element Plus）
 * -------------------------------------------------------------------------
 * 域逻辑、出图都在 lib 里，这里只管编辑区长得怎么样：
 *   · guideChart.js —— 1280×720 的 SVG（预览与导出同一份字符串）
 *   · guideStore.js —— 草稿 / 在线存档 / 字典补素材
 *
 * 【EP 的无对应物，仍是自造】
 *   · PreviewFrame（16:9 深底容器 + 工具栏点空白淡出）
 *   · DockCta（底部悬浮主按钮，要居中 + 让开安全区）
 *   · 缩略图 <button>（显示用户自己传的图，点了换图）
 *   · 命座那颗圆（28px、数字用正文 12px；EP 没有「圆点开关」这种形态）
 *
 * 【补素材】
 *   以前只有「从字典补素材」一颗按钮会补，且是串行；现在三个入口（首屏草稿 /
 *   在线存档 / 导入配置）统一补，判定看 *Manual / *Deleted，补的过程并发 6 张。 */

const s = reactive(guide.fresh())
const toast = useToast()

const uiIcons = ref({})
/* 卡片里有几处坐标按文字宽度算（配队标题、副词条标签、散搭的标签）——
   读一次 fonts.fontRev：字体异步装好之后，这些位置会自己重算 */
/* 预览别每敲一个字符就整份重建：卡片是 3840×2160，一个字符就会让整串 SVG 重算、
   里面十几张 dataURL 全部重新解码，手机上几百毫秒的卡顿正好落在「输完名字、图刚回来」
   那一刻。改成停手 150ms 再画；导出前 flushPreview() 强制同步，不会导出旧画面。 */
const svgRaw = computed(() => (fonts.fontRev.value, guide.buildGuideSVG(s, uiIcons.value)))
const svg = ref('')
let svgTimer = 0

watch(
  svgRaw,
  (v) => {
    clearTimeout(svgTimer)
    if (!svg.value) {
      svg.value = v
      return
    }
    svgTimer = setTimeout(() => {
      svg.value = v
    }, 150)
  },
  { immediate: true },
)

async function flushPreview() {
  clearTimeout(svgTimer)
  if (svg.value !== svgRaw.value) svg.value = svgRaw.value
  await nextTick()
}
const PLACEHOLDER = guide.placeholder()

const PRIMARY_OPTIONS = PANEL_PRIMARY_KEYS.map((key) => ({ value: key, label: PANEL_PRIMARY_LABELS[key] }))

/* 元素图标是 1024 视框，直接塞进 1em 的框里 */
const elementIcon = (key) => `<svg viewBox="0 0 1024 1024" class="size-4 shrink-0 [&_path]:fill-current" aria-hidden="true">${ICONS[`element.${key}`] || ''}</svg>`

const THUMB = 'grid size-10 shrink-0 place-items-center overflow-hidden rounded-ctl border border-line bg-thumb focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent'
const THUMB_SM = 'grid size-8 shrink-0 place-items-center overflow-hidden rounded-ctl border border-line bg-thumb focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent'
const PANEL = 'grid gap-2 rounded-panel border border-line bg-surface p-2'
const CARD = 'grid gap-2 rounded-ctl border border-line-2 p-2'
const HEAD = 'flex items-center justify-between gap-2'

/* =========================================================================
 * 分区
 * ========================================================================= */
const SECTIONS = [
  { value: 'style', label: '外观' },
  { value: 'portrait', label: '立绘' },
  { value: 'weapon', label: '武器' },
  { value: 'artifact', label: '圣遗物' },
  { value: 'talent', label: '天赋' },
  { value: 'stat', label: '词条' },
  { value: 'panel', label: '面板' },
  { value: 'constellation', label: '命座' },
  { value: 'team', label: '配队' },
]
const tab = ref('style')
const contentEl = ref(null)

watch(tab, () => contentEl.value?.scrollTo({ top: 0 }))

/* 切后台再回来，移动端会把已经解码的图丢掉，预览这层（v-html 进来的 SVG）
   不会自己重取 —— 看着就是预览变空白。回前台换一次 key，让它整个重建。 */
const svgKey = ref(0)
function onVisible() {
  if (!document.hidden) svgKey.value += 1
}
onMounted(() => document.addEventListener('visibilitychange', onVisible))
onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisible))

const collapsed = reactive({})
const isCollapsed = (key) => !!collapsed[key]
const toggleCollapse = (key) => { collapsed[key] = !collapsed[key] }

/* =========================================================================
 * 字体
 * ========================================================================= */
const fontList = ref([])
const fontFile = ref('')
const fontStatus = ref('') /* '' | 'loading' | 'error' */

const fontOptions = computed(() => [
  { value: '', label: '默认系统字体' },
  ...fontList.value.map((f) => ({ value: f.file, label: f.name })),
])

const fontLabel = computed(() => {
  if (fontStatus.value === 'loading') return '正在加载…'
  if (fontStatus.value === 'error') return '字体加载失败，点一下当前字体可重试'
  return s.fontName ? `当前：${s.fontName}` : '默认系统字体'
})

async function onFontChange(file) {
  if (!file) {
    fonts.dropFont()
    s.fontData = ''
    s.fontName = ''
    s.fontFileName = ''
    fontStatus.value = ''
    return
  }

  const item = fontList.value.find((f) => f.file === file)
  if (!item) return

  fontStatus.value = 'loading'
  try {
    const data = await fonts.fetchFontData(file)
    if (!(await fonts.installFont({ name: item.name, data }))) throw new Error('字体解析失败')
    s.fontData = data
    s.fontName = item.name
    s.fontFileName = file
    fontStatus.value = ''
  } catch (err) {
    fonts.dropFont()
    s.fontData = ''
    s.fontName = ''
    s.fontFileName = ''
    fontStatus.value = 'error'
    toast.error(`字体加载失败：${err.message}`)
  }
}

/* 存档 / 草稿里只有字体文件名（几兆的 base64 不进存档），进页面时按名字取回来。
   取不到就退回默认字体，下拉仍停在这个文件上 —— 再点一次它就是重试。 */
async function applyFontFromState() {
  fonts.dropFont()
  const file = s.fontFileName
  if (s.fontName && s.fontData) {
    if (await fonts.installFont({ name: s.fontName, data: s.fontData })) return
    s.fontData = ''
    s.fontName = ''
  }
  if (!file) return
  if (!fontList.value.length) {
    try {
      fontList.value = await fonts.fetchFontList()
    } catch {
      /* 清单取不到就先按手头的信息试 */
    }
  }
  if (!fontList.value.some((f) => f.file === file)) return
  /* 换了值交给 watch；值没变（重复载入）就手动来一次 */
  if (fontFile.value === file) await onFontChange(file)
  else fontFile.value = file
}

/* 下拉里再点一次「当前字体」= 强制重载：watch 只认值变化，同一个值选第二次
   不会触发，字体装失败 / 缓存坏掉之后用户就没法自救。 */
function repickFont(file) {
  if (file === fontFile.value) onFontChange(file)
}

/* =========================================================================
 * 草稿
 * ========================================================================= */
const saveState = ref('')
let saveTimer = 0

function touchDraft() {
  saveState.value = '保存中…'
  clearTimeout(saveTimer)
  saveTimer = setTimeout(async () => {
    saveState.value = (await saveDraft({ ...toRaw(s), fontData: '' })) ? '已保存' : '保存失败'
  }, 600)
}

onMounted(async () => {
  try {
    uiIcons.value = await loadUiIcons()
  } catch {
    /* 没图标也能用 */
  }
  try {
    fontList.value = await fonts.fetchFontList()
  } catch {
    /* 清单读不到就没有可选字体，不影响其他 */
  }

  const draft = await loadDraft()
  if (draft) {
    Object.assign(s, normalizeGuide(draft))
    saveState.value = '正在补齐素材…'
    /* 草稿里只有文字与 dataURL，图挂了 / 换过字典都要重算一次 */
    await rematchMissing(s)
    saveState.value = '已恢复上次的草稿'
  }

  watch(s, touchDraft, { deep: true })
  watch(fontFile, onFontChange)
  await applyFontFromState()
})

/* =========================================================================
 * 存档 / 配置 / 导出
 * ========================================================================= */
const importInput = ref(null)
const previewHost = ref(null)
const exporting = ref(false)
const matching = ref(false)

/* 导出按 3 倍：1280×720 的卡片出 3840×2160，和封面工具出图同尺寸 */
const PNG_SCALE = 3

/* 载入在线存档：EP 确认框（原来是自造 Modal） */
async function askRepoSave() {
  if (!s.charName.trim()) return toast.error('请先填角色名')
  try {
    await ElMessageBox.confirm(
      `是否载入「${s.charName}」的存档？当前编辑内容会被覆盖。`,
      '载入在线存档',
      { type: 'warning', confirmButtonText: '载入', cancelButtonText: '取消' },
    )
  } catch {
    return /* 取消 */
  }
  await loadRepo()
}

async function askClear() {
  try {
    await ElMessageBox.confirm(
      '确定清空所有配置与图片吗？此操作不可撤销。',
      '清空全部数据',
      { type: 'warning', confirmButtonText: '清空', cancelButtonText: '取消', confirmButtonClass: 'el-button--danger' },
    )
  } catch {
    return /* 取消 */
  }
  await clearAll()
}

async function loadRepo() {
  saveState.value = '正在读存档…'
  const res = await fetchRepoSave(s.charName, s.theme)
  if (res.error) {
    saveState.value = ''
    return toast.error(res.error)
  }

  Object.assign(s, normalizeGuide(res.data))
  saveState.value = '正在补齐图标…'
  await rematchMissing(s)
  saveState.value = `已载入存档 ${res.file}`
  await applyFontFromState()
}

/* 「从字典补素材」：按角色名把立绘 / 元素图 / 大背景（还有 1 号位头像）重算一遍。
   和载入存档共用 rematchMissing，这里走 overwrite —— 改了角色名再按要能换过来；
   自己传过的图（*Manual）两边都会挡住。 */
async function matchStyle() {
  if (matching.value) return
  if (!s.charName.trim()) return toast.error('请先填角色名')

  matching.value = true
  try {
    await rematchMissing(s)
    toast.success('已按图片字典重新匹配素材')
  } finally {
    matching.value = false
  }
}

async function clearAll() {
  const author = s.author
  Object.assign(s, normalizeGuide({ author }))
  await clearDraft()
  fonts.dropFont()
  fontFile.value = ''
  saveState.value = '已清空'
}

/* 日期戳统一 YYYYMMDD（与视频封面 / 合集封面同一个写法） */
const dayStamp = () => {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`
}

/* 导出前把图片字段清空：配置 JSON 只存文字（名字 / 数值 / 描述），
   图片是用 dataURL 塞在 state 里的，动辄几 MB；而载入后会按名字重新问字典，
   所以图不必跟着文件走。结构（字段本身）保持不变，导入时照常归一化。
   —— 与 public/saves/characters/*.json 在线存档的存法一致。 */
function textOnly(data) {
  const out = structuredClone(toRaw(data))
  out.fontData = ''

  for (const key of ['charImg', 'bgImg', 'nameBgImg']) {
    out[key] = ''
    out[`${key}Meta`] = null
  }
  out.teamCoreImg = ''

  for (const list of Object.values(out.weaponData || {})) {
    for (const w of list) w.img = ''
  }
  for (const a of out.artifactData || []) {
    a.img = ''
    a.img1 = ''
    a.img2 = ''
  }
  for (const t of out.teamData || []) {
    for (const c of t.chars || []) {
      c.img = ''
      for (const alt of c.alts || []) alt.img = ''
    }
  }
  return out
}

/* 导出名与在线存档同一套：三位编号.角色名.json（编号取图片字典的 order）。
   查不到编号的角色就只用名字 —— 不编一个假编号出来。 */
async function exportName() {
  const name = s.charName.trim() || '角色'
  const entry = await dictEntry('characters', name)
  return entry?.order ? `${String(entry.order).padStart(3, '0')}.${name}.json` : `${name}.json`
}

async function exportConfig() {
  const text = JSON.stringify(textOnly(s), null, 2)
  download(new Blob([text], { type: 'application/json' }), await exportName())
  toast.success('配置已导出（仅文字）')
}

async function importConfig(e) {
  const file = e.target.files?.[0]
  e.target.value = ''
  if (!file) return
  try {
    Object.assign(s, normalizeGuide(JSON.parse(await file.text())))
    await applyFontFromState()
    /* 配置里没有图片（导出时被清空了），导完立刻按字典补一次 */
    saveState.value = '正在补齐素材…'
    await rematchMissing(s)
    saveState.value = '已导入配置并补齐素材'
    toast.success('配置已导入')
  } catch {
    toast.error('这个文件不是本工具的配置')
  }
}

/* 导出 PNG：和视频封面同一条链 —— 先把图烘成 data URL（外站图不烘会污染 canvas，
   toBlob 直接抛错），字体内嵌，再把 SVG 当独立文档画进 canvas */
async function exportPng() {
  if (exporting.value) return
  /* 预览是防抖的，导出前先把待画的那次同步掉，否则可能导到 150ms 前的旧画面 */
  await flushPreview()
  const host = previewHost.value?.querySelector('svg')
  if (!host) return toast.error('预览还没准备好')

  exporting.value = true
  try {
    await document.fonts?.ready

    const clone = host.cloneNode(true)
    clone.setAttribute('width', SVG_W * PNG_SCALE)
    clone.setAttribute('height', SVG_H * PNG_SCALE)

    /* 导出的 SVG 是独立文档，摸不到页面的 document.fonts，字体要内嵌进去 */
    if (s.fontName && s.fontData) {
      const style = document.createElementNS('http://www.w3.org/2000/svg', 'style')
      style.textContent = fonts.fontFaceCss(s.fontName, s.fontData)
      clone.querySelector('defs')?.prepend(style)
    }

    for (const img of clone.querySelectorAll('image')) {
      const href = img.getAttribute('href')
      if (href && !/^data:/i.test(href)) img.setAttribute('href', await urlToDataURL(href))
    }

    const blob = await svgToPng(clone, SVG_W * PNG_SCALE, SVG_H * PNG_SCALE)
    if (!blob) throw new Error('画布导出失败')

    /* 导出名与配置同一套：三位编号.角色名（编号取字典 order），查不到编号就只用名字 */
    const base = (await exportName()).replace(/\.json$/, '').replace(/[\\/:*?"<>|]/g, '_')
    download(blob, `${base}_${dayStamp()}.png`)
    toast.success('图片已导出')
  } catch (err) {
    toast.error(`导出失败：${err.message}`)
  } finally {
    exporting.value = false
  }
}

/* =========================================================================
 * 大图槽
 * ========================================================================= */
const IMG_SLOTS = [
  { key: 'charImg', label: '立绘', hint: '点击图片上传' },
  { key: 'nameBgImg', label: '元素图', hint: '点击图片上传' },
  { key: 'bgImg', label: '大背景', hint: '留空为深色底' },
]

const fileInputs = {}
const pickFile = (key) => fileInputs[key]?.click()

const readAsDataURL = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(reader.result)
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(file)
})

async function fileToDataURL(e) {
  const file = e.target.files?.[0]
  e.target.value = ''
  return file ? readAsDataURL(file) : ''
}

async function onSlotFile(key, e) {
  const url = await fileToDataURL(e)
  if (!url) return
  s[key] = url
  s[key + 'Meta'] = await loadImageMeta(url)
  s[key + 'Deleted'] = false
  s[key + 'Manual'] = true
}

function clearImg(key) {
  s[key] = ''
  s[key + 'Deleted'] = true
}

/* =========================================================================
 * 武器
 * ========================================================================= */
const canMoveWeapon = (type, i, dir) => {
  const list = s.weaponData[type]
  const target = i + dir
  if (target >= 0 && target < list.length) return true
  const adj = WEAPON_ORDER[WEAPON_ORDER.indexOf(type) + dir]
  return !!adj && s.weaponData[adj].length < WEAPON_MAX
}

function addWeapon(type) {
  if (s.weaponData[type].length >= WEAPON_MAX) {
    return toast.error(`「${WEAPON_LABELS[type]}」区最多 ${WEAPON_MAX} 个`)
  }
  s.weaponData[type].push({ name: '', img: '', imgManual: false })
  collapsed[`weapon_${type}`] = false
}

const removeWeapon = (type, i) => s.weaponData[type].splice(i, 1)

function moveWeapon(type, i, dir) {
  const list = s.weaponData[type]
  const target = i + dir
  if (target >= 0 && target < list.length) {
    ;[list[i], list[target]] = [list[target], list[i]]
    return
  }

  const adj = WEAPON_ORDER[WEAPON_ORDER.indexOf(type) + dir]
  if (!adj) return
  if (s.weaponData[adj].length >= WEAPON_MAX) {
    return toast.error(`「${WEAPON_LABELS[adj]}」区已满 ${WEAPON_MAX} 个`)
  }
  const [item] = list.splice(i, 1)
  if (dir === 1) s.weaponData[adj].unshift(item)
  else s.weaponData[adj].push(item)
}

/* 匹配图标的唯一入口：查字典 → 取图 → 落地。三件事以前没做，正是「输完名字要么
   十几秒不出、要么得删一个字重输才出」的来源：
   · 失败要说话：名字不在字典 / 图没取下来，分成两种提示（原来是静默空字符串）
   · 失败不清空已有的图：打错一个字不该把原来那张弄没
   · 同一格连点只认最后一次，旧请求回来晚了不会盖掉新的 */
const matchToken = new Map()

async function runMatch(key, type, name, apply) {
  const q = String(name || '').trim()
  if (!q) return
  const token = (matchToken.get(key) || 0) + 1
  matchToken.set(key, token)

  const res = await matchIconInfo(type, q)
  if (matchToken.get(key) !== token) return

  if (res.reason === 'nomatch') {
    toast.error(`字典里没有「${q}」`)
    return
  }
  if (res.reason === 'error') {
    toast.error(`「${q}」的图标没取下来：${res.message || '网络超时'}`)
    return
  }
  if (res.url) apply(res.url)
}

const matchWeapon = (type, i) => {
  const cell = s.weaponData[type][i]
  return runMatch(`w:${type}:${i}`, 'weapons', cell.name, (url) => {
    cell.img = url
    cell.imgManual = false
  })
}

async function onWeaponFile(type, i, e) {
  const url = await fileToDataURL(e)
  if (!url) return
  const cell = s.weaponData[type][i]
  cell.img = url
  cell.imgManual = true
}

/* =========================================================================
 * 圣遗物
 * ========================================================================= */
const moveItem = (arr, i, dir) => {
  const to = i + dir
  if (to < 0 || to >= arr.length) return
  ;[arr[i], arr[to]] = [arr[to], arr[i]]
}

function addArtifact(type) {
  s.artifactData.push(type === 'double'
    ? { type, name1: '', name2: '', displayText: '', img1: '', img1Manual: false, img2: '', img2Manual: false }
    : { type, name: '', img: '', imgManual: false })
  collapsed.artifact_section = false
}

const removeArtifact = (i) => s.artifactData.splice(i, 1)
const moveArtifact = (i, dir) => moveItem(s.artifactData, i, dir)

const matchArtifact = (i) => {
  const cell = s.artifactData[i]
  return runMatch(`a:${i}`, 'artifacts', cell.name, (url) => {
    cell.img = url
    cell.imgManual = false
  })
}

const matchArtifactPart = (i, n) => {
  const cell = s.artifactData[i]
  return runMatch(`a:${i}:${n}`, 'artifacts', cell[`name${n}`], (url) => {
    cell[`img${n}`] = url
    cell[`img${n}Manual`] = false
  })
}

async function onArtifactFile(i, imgKey, e) {
  const url = await fileToDataURL(e)
  if (!url) return
  const cell = s.artifactData[i]
  cell[imgKey] = url
  cell[imgKey + 'Manual'] = true
}

/* =========================================================================
 * 配队
 * ========================================================================= */
function addTeam() {
  if (s.teamData.length >= TEAM_MAX) return toast.error(`最多 ${TEAM_MAX} 支队伍`)
  s.teamData.push(guide.makeTeam())
}

const removeTeam = (ti) => s.teamData.splice(ti, 1)
const moveTeam = (ti, dir) => moveItem(s.teamData, ti, dir)

function moveTeamChar(ti, ci, dir) {
  const to = ci + dir
  if (to < 1 || to > 3) return
  const chars = s.teamData[ti].chars
  ;[chars[ci], chars[to]] = [chars[to], chars[ci]]
}

const moveAlt = (ti, ci, ai, dir) => moveItem(s.teamData[ti].chars[ci].alts, ai, dir)

function addAlt(ti, ci) {
  const alts = s.teamData[ti].chars[ci].alts
  if (alts.length >= 4) return toast.error('备选最多 4 个')
  alts.push({ name: '', img: '', imgManual: false })
  collapsed[`team_${ti}_char_${ci}`] = false
}

const removeAlt = (ti, ci, ai) => s.teamData[ti].chars[ci].alts.splice(ai, 1)

const matchTeamChar = (ti, ci) => {
  const cell = s.teamData[ti].chars[ci]
  return runMatch(`t:${ti}:${ci}`, 'characters', cell.name, (url) => {
    cell.img = url
    cell.imgManual = false
  })
}

const matchAlt = (ti, ci, ai) => {
  const cell = s.teamData[ti].chars[ci].alts[ai]
  return runMatch(`ta:${ti}:${ci}:${ai}`, 'characters', cell.name, (url) => {
    cell.img = url
    cell.imgManual = false
  })
}

async function onTeamCharFile(ti, ci, e) {
  const url = await fileToDataURL(e)
  if (!url) return
  const cell = s.teamData[ti].chars[ci]
  cell.img = url
  cell.imgManual = true
}

async function onAltFile(ti, ci, ai, e) {
  const url = await fileToDataURL(e)
  if (!url) return
  const cell = s.teamData[ti].chars[ci].alts[ai]
  cell.img = url
  cell.imgManual = true
}

async function onTeamCoreFile(e) {
  const url = await fileToDataURL(e)
  if (!url) return
  s.teamCoreImg = url
  s.teamCoreImgManual = true
}

function clearTeamCore() {
  s.teamCoreImg = ''
  s.teamCoreImgManual = false
}
</script>

<template>
  <div class="relative grid h-full min-h-0 grid-cols-1 grid-rows-[auto_auto_minmax(0,1fr)]">
    <div class="grid grid-cols-1 border-b border-line bg-canvas p-3">
      <PreviewFrame>
        <!-- 导出时要从这层里取那份 SVG -->
        <div :key="svgKey" ref="previewHost" class="grid size-full [&>svg]:size-full" v-html="svg" />

        <template #toolbar>
          <el-button circle :loading="matching" aria-label="从字典补素材" title="从字典补素材" @click="matchStyle">
            <el-icon><Refresh /></el-icon>
          </el-button>
          <el-button circle aria-label="导入配置" title="导入配置（只读文字）" @click="importInput?.click()">
            <el-icon><Upload /></el-icon>
          </el-button>
          <el-button circle aria-label="导出配置" title="导出配置（只存文字）" @click="exportConfig">
            <el-icon><Download /></el-icon>
          </el-button>
          <el-button circle type="danger" aria-label="清空全部数据" title="清空全部数据" @click="askClear">
            <el-icon><Delete /></el-icon>
          </el-button>
          <input
            ref="importInput"
            type="file"
            accept=".json,application/json"
            class="sr-only"
            tabindex="-1"
            aria-hidden="true"
            @change="importConfig"
          />
        </template>
      </PreviewFrame>
    </div>

    <!-- 分区切换：一行，窄屏横滑，不换行 -->
    <div
      class="mx-3 my-2 overflow-x-auto rounded-panel border border-line bg-surface p-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      role="group"
      aria-label="编辑区域切换"
    >
      <el-segmented v-model="tab" :options="SECTIONS" />
    </div>

    <main ref="contentEl" class="grid min-h-0 grid-cols-1 content-start gap-3 overflow-y-auto p-3 pb-24">
      <!-- ① 外观样式 -->
      <section v-show="tab === 'style'" class="grid grid-cols-1 gap-3">
        <div :class="PANEL">
          <h2 class="text-xs font-medium text-muted">文字</h2>
          <el-form label-position="top" size="small" class="grid grid-cols-2 gap-2">
            <el-form-item label="角色名称">
              <el-input v-model="s.charName" placeholder="如：芙宁娜" />
            </el-form-item>
            <el-form-item label="适用版本">
              <el-input v-model="s.version" placeholder="如：5.4" />
            </el-form-item>
            <el-form-item label="制作日期">
              <el-date-picker
                v-model="s.date"
                type="month"
                value-format="YYYY-MM"
                format="YYYY-MM"
                placeholder="选到月"
                style="width: 100%"
              />
            </el-form-item>
            <el-form-item label="攻略作者">
              <el-input v-model="s.author" />
            </el-form-item>
          </el-form>
        </div>

        <div :class="PANEL">
          <h2 class="text-xs font-medium text-muted">元素配色</h2>
          <el-radio-group v-model="s.theme" class="grid grid-cols-4 gap-2">
            <el-radio
              v-for="[name, color, iconKey] in elementColors"
              :key="color"
              :value="color"
              class="!mr-0"
            >
              <span class="flex items-center gap-1">
                <span :style="{ color }" v-html="elementIcon(iconKey)" />
                {{ name }}
              </span>
            </el-radio>
          </el-radio-group>
        </div>

        <div :class="PANEL">
          <h2 class="text-xs font-medium text-muted">字体</h2>
          <div class="flex items-center gap-2">
            <el-text size="small" truncated class="min-w-0 flex-1 ah-text-muted">{{ fontLabel }}</el-text>
            <el-select v-model="fontFile" size="small" placeholder="选择字体" style="width: 128px">
              <el-option
                v-for="f in fontOptions"
                :key="f.value"
                :label="f.label"
                :value="f.value"
                @click="repickFont(f.value)"
              />
            </el-select>
          </div>
        </div>

        <div :class="PANEL">
          <h2 class="text-xs font-medium text-muted">在线存档</h2>
          <el-text size="small" class="text-accent-strong" aria-live="polite">{{ saveState }}</el-text>
          <div class="flex flex-wrap gap-2">
            <el-button size="small" @click="askRepoSave">
              <template #icon><el-icon><Upload /></el-icon></template>
              载入在线存档
            </el-button>
            <el-button size="small" :loading="matching" @click="matchStyle">
              <template #icon><el-icon><Refresh /></el-icon></template>
              从字典补素材
            </el-button>
          </div>
        </div>
      </section>

      <!-- ② 立绘区 -->
      <section v-show="tab === 'portrait'" class="grid grid-cols-1 gap-3">
        <div :class="PANEL">
          <h2 class="text-xs font-medium text-muted">素材</h2>

          <template v-for="slot in IMG_SLOTS" :key="slot.key">
            <div class="flex items-center gap-2">
              <button
                type="button"
                :class="THUMB"
                :aria-label="`上传${slot.label}`"
                @click="pickFile(slot.key)"
              >
                <img v-if="s[slot.key]" :src="s[slot.key]" alt="" class="size-full object-cover" />
              </button>
              <div class="min-w-0 flex-1 text-xs font-medium text-ink">{{ slot.label }}</div>
              <el-button
                v-if="s[slot.key]"
                type="danger"
                plain
                circle
                size="small"
                :aria-label="`删除${slot.label}`"
                @click="clearImg(slot.key)"
              >
                <el-icon><Delete /></el-icon>
              </el-button>
              <input
                :ref="(el) => (fileInputs[slot.key] = el)"
                type="file"
                accept="image/*"
                class="sr-only"
                tabindex="-1"
                aria-hidden="true"
                @change="onSlotFile(slot.key, $event)"
              />
            </div>

            <div v-if="slot.key === 'charImg' && s.charImg" class="flex items-center gap-2">
              <el-text size="small" class="ah-text-muted shrink-0">立绘左右偏移</el-text>
              <el-slider v-model="s.imgX" class="min-w-0 flex-1" :min="-400" :max="400" />
              <el-input-number
                v-model="s.imgX"
                :min="-400"
                :max="400"
                size="small"
                controls-position="right"
                style="width: 88px"
              />
              <el-text size="small" class="ah-text-muted shrink-0">px</el-text>
            </div>
          </template>
        </div>
      </section>

      <!-- ③ 武器区 -->
      <section v-show="tab === 'weapon'" class="grid grid-cols-1 gap-3">
        <div v-for="type in WEAPON_ORDER" :key="type" :class="PANEL">
          <div :class="HEAD">
            <h2 class="text-xs font-medium text-muted">
              {{ WEAPON_LABELS[type] }}武器（{{ s.weaponData[type].length }}/{{ WEAPON_MAX }}）
            </h2>
            <div class="flex shrink-0 gap-1">
              <el-button size="small" @click="addWeapon(type)">添加</el-button>
              <el-button
                size="small"
                :aria-expanded="!isCollapsed(`weapon_${type}`)"
                @click="toggleCollapse(`weapon_${type}`)"
              >
                {{ isCollapsed(`weapon_${type}`) ? '展开' : '收起' }}
              </el-button>
            </div>
          </div>

          <div v-show="!isCollapsed(`weapon_${type}`)" class="grid grid-cols-1 gap-2">
            <el-text v-if="!s.weaponData[type].length" size="small" class="ah-text-muted">
              暂无配置
            </el-text>

            <div v-for="(w, i) in s.weaponData[type]" :key="i" :class="CARD">
              <div :class="HEAD">
                <span class="text-xs font-medium text-ink">#{{ i + 1 }}</span>
                <div class="flex shrink-0 gap-1">
                  <el-button
                    size="small"
                    circle
                    aria-label="上移"
                    :disabled="!canMoveWeapon(type, i, -1)"
                    @click="moveWeapon(type, i, -1)"
                  >
                    <el-icon><ArrowUp /></el-icon>
                  </el-button>
                  <el-button
                    size="small"
                    circle
                    aria-label="下移"
                    :disabled="!canMoveWeapon(type, i, 1)"
                    @click="moveWeapon(type, i, 1)"
                  >
                    <el-icon><ArrowDown /></el-icon>
                  </el-button>
                  <el-button
                    size="small"
                    circle
                    type="danger"
                    plain
                    aria-label="删除武器"
                    @click="removeWeapon(type, i)"
                  >
                    <el-icon><Delete /></el-icon>
                  </el-button>
                </div>
              </div>

              <div class="flex items-center gap-2">
                <button
                  type="button"
                  :class="THUMB"
                  :aria-label="`上传第 ${i + 1} 个武器的图标`"
                  @click="pickFile(`w:${type}:${i}`)"
                >
                  <img :src="w.img || PLACEHOLDER" alt="" class="size-full object-cover" />
                </button>
                <el-input
                  v-model="w.name"
                  size="small"
                  class="min-w-0 flex-1"
                  :aria-label="`第 ${i + 1} 个武器名`"
                  placeholder="武器名"
                  @blur="matchWeapon(type, i)"
                />
              </div>

              <input
                :ref="(el) => (fileInputs[`w:${type}:${i}`] = el)"
                type="file"
                accept="image/*"
                class="sr-only"
                tabindex="-1"
                aria-hidden="true"
                @change="onWeaponFile(type, i, $event)"
              />
            </div>
          </div>
        </div>
      </section>

      <!-- ④ 圣遗物区 -->
      <section v-show="tab === 'artifact'" class="grid grid-cols-1 gap-3">
        <div :class="PANEL">
          <div :class="HEAD">
            <h2 class="text-xs font-medium text-muted">圣遗物推荐（{{ s.artifactData.length }}）</h2>
            <div class="flex shrink-0 gap-1">
              <el-button size="small" @click="addArtifact('single')">整套</el-button>
              <el-button size="small" @click="addArtifact('double')">散搭</el-button>
              <el-button
                size="small"
                :aria-expanded="!isCollapsed('artifact_section')"
                @click="toggleCollapse('artifact_section')"
              >
                {{ isCollapsed('artifact_section') ? '展开' : '收起' }}
              </el-button>
            </div>
          </div>

          <div v-show="!isCollapsed('artifact_section')" class="grid grid-cols-1 gap-2">
            <el-text v-if="!s.artifactData.length" size="small" class="ah-text-muted">暂无配置</el-text>

            <div v-for="(a, i) in s.artifactData" :key="i" :class="CARD">
              <div :class="HEAD">
                <span class="text-xs font-medium text-ink">
                  {{ a.type === 'double' ? '散搭' : '整套' }} #{{ i + 1 }}
                </span>
                <div class="flex shrink-0 gap-1">
                  <el-button size="small" circle aria-label="上移" :disabled="i === 0" @click="moveArtifact(i, -1)">
                    <el-icon><ArrowUp /></el-icon>
                  </el-button>
                  <el-button
                    size="small"
                    circle
                    aria-label="下移"
                    :disabled="i === s.artifactData.length - 1"
                    @click="moveArtifact(i, 1)"
                  >
                    <el-icon><ArrowDown /></el-icon>
                  </el-button>
                  <el-button size="small" circle type="danger" plain aria-label="删除圣遗物" @click="removeArtifact(i)">
                    <el-icon><Delete /></el-icon>
                  </el-button>
                </div>
              </div>

              <template v-if="a.type === 'double'">
                <el-input
                  v-model="a.displayText"
                  size="small"
                  aria-label="卡片显示文本"
                  placeholder="卡片显示文本（留空则显示两个名字）"
                />
                <div class="flex flex-wrap gap-2">
                  <div v-for="n in 2" :key="n" class="flex min-w-[140px] flex-1 items-center gap-2">
                    <button
                      type="button"
                      :class="THUMB"
                      :aria-label="`上传散搭第 ${n} 个圣遗物的图标`"
                      @click="pickFile(`a:${i}:${n}`)"
                    >
                      <img :src="a[`img${n}`] || PLACEHOLDER" alt="" class="size-full object-cover" />
                    </button>
                    <el-input
                      v-model="a[`name${n}`]"
                      size="small"
                      class="min-w-0 flex-1"
                      :aria-label="`散搭第 ${n} 个圣遗物名`"
                      :placeholder="`圣遗物名 ${n}`"
                      @blur="matchArtifactPart(i, n)"
                    />
                    <input
                      :ref="(el) => (fileInputs[`a:${i}:${n}`] = el)"
                      type="file"
                      accept="image/*"
                      class="sr-only"
                      tabindex="-1"
                      aria-hidden="true"
                      @change="onArtifactFile(i, `img${n}`, $event)"
                    />
                  </div>
                </div>
              </template>

              <div v-else class="flex items-center gap-2">
                <button
                  type="button"
                  :class="THUMB"
                  :aria-label="`上传第 ${i + 1} 个圣遗物的图标`"
                  @click="pickFile(`a:${i}`)"
                >
                  <img :src="a.img || PLACEHOLDER" alt="" class="size-full object-cover" />
                </button>
                <el-input
                  v-model="a.name"
                  size="small"
                  class="min-w-0 flex-1"
                  :aria-label="`第 ${i + 1} 个圣遗物名`"
                  placeholder="圣遗物名"
                  @blur="matchArtifact(i)"
                />
                <input
                  :ref="(el) => (fileInputs[`a:${i}`] = el)"
                  type="file"
                  accept="image/*"
                  class="sr-only"
                  tabindex="-1"
                  aria-hidden="true"
                  @change="onArtifactFile(i, 'img', $event)"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- ⑤ 天赋区 -->
      <section v-show="tab === 'talent'" class="grid grid-cols-1 gap-3">
        <div :class="PANEL">
          <h2 class="text-xs font-medium text-muted">天赋加点优先级</h2>
          <el-form label-position="top" size="small" class="grid grid-cols-3 gap-2">
            <el-form-item label="普通攻击">
              <el-input v-model="s.talentA" placeholder="如：10" />
            </el-form-item>
            <el-form-item label="元素战技">
              <el-input v-model="s.talentE" placeholder="如：9" />
            </el-form-item>
            <el-form-item label="元素爆发">
              <el-input v-model="s.talentQ" placeholder="如：10" />
            </el-form-item>
          </el-form>
        </div>
      </section>

      <!-- ⑥ 词条区 -->
      <section v-show="tab === 'stat'" class="grid grid-cols-1 gap-3">
        <div :class="PANEL">
          <h2 class="text-xs font-medium text-muted">主副词条推荐</h2>
          <el-form label-position="top" size="small" class="grid grid-cols-3 gap-2">
            <el-form-item label="时之沙">
              <el-input v-model="s.sandMain" placeholder="如：元素精通" />
            </el-form-item>
            <el-form-item label="空之杯">
              <el-input v-model="s.gobMain" placeholder="如：火元素伤害加成" />
            </el-form-item>
            <el-form-item label="理之冠">
              <el-input v-model="s.cirMain" placeholder="如：暴击率" />
            </el-form-item>
          </el-form>
          <el-form label-position="top" size="small">
            <el-form-item label="副词条优先顺序">
              <el-input v-model="s.subStats" placeholder="如：暴击率 > 暴击伤害 > 元素精通" />
            </el-form-item>
          </el-form>
        </div>
      </section>

      <!-- ⑦ 面板区 -->
      <section v-show="tab === 'panel'" class="grid grid-cols-1 gap-3">
        <div :class="PANEL">
          <h2 class="text-xs font-medium text-muted">主属性（三选一）</h2>
          <div class="flex min-w-0 items-center gap-2">
            <el-radio-group v-model="s.panel.primaryKey" size="small" class="shrink-0">
              <el-radio-button v-for="opt in PRIMARY_OPTIONS" :key="opt.value" :value="opt.value">
                {{ opt.label }}
              </el-radio-button>
            </el-radio-group>
            <el-input
              v-model="s.panel.primaryValue"
              size="small"
              class="min-w-0 flex-1"
              placeholder="数值"
            />
          </div>
        </div>

        <div :class="PANEL">
          <h2 class="text-xs font-medium text-muted">副属性面板</h2>
          <el-form label-position="top" size="small" class="grid grid-cols-2 gap-2">
            <el-form-item label="暴击率">
              <el-input v-model="s.panel.cr" placeholder="留空显示「任意」" />
            </el-form-item>
            <el-form-item label="暴击伤害">
              <el-input v-model="s.panel.cd" placeholder="留空显示「任意」" />
            </el-form-item>
            <el-form-item label="元素精通">
              <el-input v-model="s.panel.em" placeholder="留空显示「任意」" />
            </el-form-item>
            <el-form-item label="充能效率">
              <el-input v-model="s.panel.er" placeholder="留空显示「任意」" />
            </el-form-item>
          </el-form>
        </div>
      </section>

      <!-- ⑧ 命座区 -->
      <section v-show="tab === 'constellation'" class="grid grid-cols-1 gap-3">
        <div :class="PANEL">
          <h2 class="text-xs font-medium text-muted">核心命座</h2>
          <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div v-for="(c, i) in s.constellationData" :key="i" class="flex items-center gap-2">
              <button
                type="button"
                class="grid size-6 shrink-0 place-items-center rounded-full border text-xs font-medium transition-shadow duration-150"
                :class="c.active ? 'border-transparent text-white' : 'border-line text-muted hover:bg-hover'"
                :style="c.active ? { backgroundColor: s.theme } : {}"
                :aria-pressed="c.active"
                :aria-label="`第 ${i + 1} 命`"
                @click="c.active = !c.active"
              >
                {{ i + 1 }}
              </button>
              <el-input
                v-model="c.desc"
                size="small"
                class="min-w-0 flex-1"
                :aria-label="`第 ${i + 1} 命核心效果描述`"
                :placeholder="`${i + 1} 命核心效果描述`"
              />
            </div>
          </div>
        </div>
      </section>

      <!-- ⑨ 配队区 -->
      <section v-show="tab === 'team'" class="grid grid-cols-1 gap-3">
        <div :class="PANEL">
          <h2 class="text-xs font-medium text-muted">1 号位主角色头像</h2>
          <div class="flex items-center gap-2">
            <button type="button" :class="THUMB" aria-label="上传 1 号位头像" @click="pickFile('teamCore')">
              <img v-if="s.teamCoreImg" :src="s.teamCoreImg" alt="" class="size-full object-cover" />
            </button>
            <div class="min-w-0 flex-1 text-xs font-medium text-ink">1 号位头像</div>
            <el-button
              v-if="s.teamCoreImg"
              size="small"
              circle
              type="danger"
              plain
              aria-label="删除 1 号位头像"
              @click="clearTeamCore"
            >
              <el-icon><Delete /></el-icon>
            </el-button>
            <input
              :ref="(el) => (fileInputs.teamCore = el)"
              type="file"
              accept="image/*"
              class="sr-only"
              tabindex="-1"
              aria-hidden="true"
              @change="onTeamCoreFile"
            />
          </div>
        </div>

        <div class="flex items-center justify-between gap-2 px-1">
          <h2 class="text-xs font-medium text-muted">配队（{{ s.teamData.length }}/{{ TEAM_MAX }}）</h2>
          <el-button size="small" @click="addTeam">添加队伍</el-button>
        </div>
        <el-text v-if="!s.teamData.length" size="small" class="ah-text-muted px-1">暂未添加配队</el-text>

        <div v-for="(team, ti) in s.teamData" :key="ti" :class="PANEL">
          <div :class="HEAD">
            <span class="text-xs font-medium text-muted">队伍 {{ ti + 1 }}</span>
            <div class="flex shrink-0 gap-1">
              <el-button size="small" circle aria-label="上移" :disabled="ti === 0" @click="moveTeam(ti, -1)">
                <el-icon><ArrowUp /></el-icon>
              </el-button>
              <el-button
                size="small"
                circle
                aria-label="下移"
                :disabled="ti === s.teamData.length - 1"
                @click="moveTeam(ti, 1)"
              >
                <el-icon><ArrowDown /></el-icon>
              </el-button>
              <el-button
                size="small"
                :aria-expanded="!isCollapsed(`team_${ti}`)"
                @click="toggleCollapse(`team_${ti}`)"
              >
                {{ isCollapsed(`team_${ti}`) ? '展开' : '收起' }}
              </el-button>
              <el-button size="small" circle type="danger" plain aria-label="删除队伍" @click="removeTeam(ti)">
                <el-icon><Delete /></el-icon>
              </el-button>
            </div>
          </div>

          <div v-show="!isCollapsed(`team_${ti}`)" class="grid grid-cols-1 gap-2">
            <el-input
              v-model="team.name"
              size="small"
              aria-label="队伍名称"
              placeholder="队伍名称（如：蒸发队）"
            />

            <div v-for="ci in 3" :key="ci" :class="CARD">
              <div :class="HEAD">
                <span class="text-xs font-medium text-ink">{{ ci + 1 }} 号位主角色</span>
                <div class="flex shrink-0 gap-1">
                  <el-button size="small" circle aria-label="上移" :disabled="ci === 1" @click="moveTeamChar(ti, ci, -1)">
                    <el-icon><ArrowUp /></el-icon>
                  </el-button>
                  <el-button size="small" circle aria-label="下移" :disabled="ci === 3" @click="moveTeamChar(ti, ci, 1)">
                    <el-icon><ArrowDown /></el-icon>
                  </el-button>
                  <el-button
                    size="small"
                    :aria-expanded="!isCollapsed(`team_${ti}_char_${ci}`)"
                    @click="toggleCollapse(`team_${ti}_char_${ci}`)"
                  >
                    {{ isCollapsed(`team_${ti}_char_${ci}`) ? '展开' : '收起' }}
                  </el-button>
                </div>
              </div>

              <div v-show="!isCollapsed(`team_${ti}_char_${ci}`)" class="grid grid-cols-1 gap-2">
                <div class="flex items-center gap-2">
                  <button
                    type="button"
                    :class="THUMB"
                    :aria-label="`上传 ${ci + 1} 号位角色头像`"
                    @click="pickFile(`t:${ti}:${ci}`)"
                  >
                    <img :src="team.chars[ci].img || PLACEHOLDER" alt="" class="size-full object-cover" />
                  </button>
                  <el-input
                    v-model="team.chars[ci].name"
                    size="small"
                    class="min-w-0 flex-1"
                    :aria-label="`${ci + 1} 号位角色名`"
                    :placeholder="`${ci + 1} 号位角色名`"
                    @blur="matchTeamChar(ti, ci)"
                  />
                  <input
                    :ref="(el) => (fileInputs[`t:${ti}:${ci}`] = el)"
                    type="file"
                    accept="image/*"
                    class="sr-only"
                    tabindex="-1"
                    aria-hidden="true"
                    @change="onTeamCharFile(ti, ci, $event)"
                  />
                </div>

                <div class="grid grid-cols-1 gap-2 border-l border-line-2 pl-3">
                  <div :class="HEAD">
                    <span class="text-xs text-muted">备选角色（{{ team.chars[ci].alts.length }}/4）</span>
                    <el-button size="small" @click="addAlt(ti, ci)">添加</el-button>
                  </div>

                  <div v-for="(alt, ai) in team.chars[ci].alts" :key="ai" class="flex items-center gap-2">
                    <button
                      type="button"
                      :class="THUMB_SM"
                      :aria-label="`上传 ${ci + 1} 号位第 ${ai + 1} 个备选的头像`"
                      @click="pickFile(`ta:${ti}:${ci}:${ai}`)"
                    >
                      <img :src="alt.img || PLACEHOLDER" alt="" class="size-full object-cover" />
                    </button>
                    <el-input
                      v-model="alt.name"
                      size="small"
                      class="min-w-0 flex-1"
                      :aria-label="`${ci + 1} 号位第 ${ai + 1} 个备选角色名`"
                      placeholder="备选角色名"
                      @blur="matchAlt(ti, ci, ai)"
                    />
                    <div class="flex shrink-0 gap-1">
                      <el-button size="small" circle aria-label="上移" :disabled="ai === 0" @click="moveAlt(ti, ci, ai, -1)">
                        <el-icon><ArrowUp /></el-icon>
                      </el-button>
                      <el-button
                        size="small"
                        circle
                        aria-label="下移"
                        :disabled="ai === team.chars[ci].alts.length - 1"
                        @click="moveAlt(ti, ci, ai, 1)"
                      >
                        <el-icon><ArrowDown /></el-icon>
                      </el-button>
                      <el-button
                        size="small"
                        circle
                        type="danger"
                        plain
                        aria-label="删除备选"
                        @click="removeAlt(ti, ci, ai)"
                      >
                        <el-icon><Delete /></el-icon>
                      </el-button>
                    </div>
                    <input
                      :ref="(el) => (fileInputs[`ta:${ti}:${ci}:${ai}`] = el)"
                      type="file"
                      accept="image/*"
                      class="sr-only"
                      tabindex="-1"
                      aria-hidden="true"
                      @change="onAltFile(ti, ci, ai, $event)"
                    />
                  </div>

                  <!-- 没有备选时这里就是「暂无备选」，不给改：
                       想改内容就先「添加」一个备选，图上那行字跟着备选走 -->
                  <el-text v-if="!team.chars[ci].alts.length" size="small" class="ah-text-muted px-1">
                    暂无备选
                  </el-text>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </main>

    <DockCta :loading="exporting" @click="exportPng">导出图片</DockCta>
  </div>
</template>

<style scoped>
/* el-form-item 自己带 22px 下边距，和容器的 gap 一叠加就一大一小 */
:deep(.el-form-item) {
  margin-bottom: 0;
}
</style>
