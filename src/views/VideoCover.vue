<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import {
  Aim,
  ArrowDown,
  ArrowUp,
  Delete,
  Download,
  EditPen,
  Plus,
  Upload,
} from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import PreviewFrame from '../components/PreviewFrame.vue'
import SliderRow from '../components/SliderRow.vue'
import * as fonts from '../lib/fonts.js'
import * as cover from '../lib/videoCover.js'

const { W, H, LOGO } = cover

/* 整份状态就一个对象：存档、导入导出、旧配置兼容都靠它字段名与旧版一致 */
const s = reactive(cover.fresh())
const dicts = reactive({ orders: {}, art: {}, namecards: {}, logos: [] })

const svgEl = ref(null)
const bgImg = ref(null)

/* 过渡模糊条 = 「背景 + 中层以下所有图」按真实几何合成后再模糊压暗，不是单张背景图：
   这样无论背景和右侧图是不是同一张、立绘透不透明，过渡带都是同一画面从虚到实 */
const strip = ref('')
let stripTimer = 0
let stripSeq = 0

function scheduleStrip() {
  clearTimeout(stripTimer)
  stripTimer = setTimeout(() => {
    buildStrip()
  }, 80)
}

async function buildStrip() {
  const seq = ++stripSeq
  const bg = bgImg.value
  const layers = lower.value
  if (!bg && !layers.length) {
    strip.value = ''
    return
  }

  const imgs = await Promise.all(
    layers.map(async (f) => ({ ...f, img: await cover.loadImageCached(f.url) })),
  )
  if (seq !== stripSeq) return

  const drawn = imgs
    .filter((f) => f.img)
    .map((f) => {
      const fg = cover.featherFor(f.geo)
      return {
        img: f.img,
        x: f.geo.x,
        y: f.geo.y,
        w: f.geo.w,
        h: f.geo.h,
        radius: f.radius,
        feather: fg ? { left: fg.left } : null,
      }
    })

  let url = cover.blurScene({ bg, layers: drawn }, s.midBlur, s.midBrightness)
  /* 合成失败（跨域污染等）时退回「只有背景」的老办法，保证不空白 */
  if (!url && bg) url = cover.blurScene({ bg, layers: [] }, s.midBlur, s.midBrightness)
  if (seq !== stripSeq) return
  strip.value = url
}

/* 导出前把还没算完的过渡条补上，免得拿旧图 */
async function ensureStrip() {
  clearTimeout(stripTimer)
  await buildStrip()
}

/* 换背景图 / 换配置都要重新读一次图，几何全靠它的原始宽高 */
async function reloadBg() {
  cover.resetBlurCache()
  bgImg.value = s.bg ? await cover.loadImage(s.bg) : null
  scheduleStrip()
}

/* ------------------------------------------------------------------ 几何 */

const viewBox = `0 0 ${W} ${H}`
const font = computed(() => cover.fontFamily(s.fontName))
/* 胶囊标签、底部签名是按「文字宽度」定位置的，量出来的宽度取决于当时装的是哪套字体。
   字体是异步装好的，所以这两个 computed 读一次 fonts.fontRev —— 装好就重算。 */
const cap = computed(() => (fonts.fontRev.value, cover.capsule(s)))
const capText = computed(() => cover.capsuleText(s))
const guides = computed(() => cover.guideLines(s))
const sig = computed(() => (fonts.fontRev.value, cover.signature(s)))

const placed = computed(() =>
  cover.collectFloats(s).map((o) => {
    const geo = cover.floatGeom(o)
    return { ...o, geo, radius: cover.floatRadius(o, geo) }
  }),
)
const lower = computed(() => placed.value.filter((f) => f.underMiddle))
const upper = computed(() => placed.value.filter((f) => !f.underMiddle))

/* 立绘左边缘与背景1 的过渡：所有中层以下图层统一羽化左缘 */
const featherLayers = computed(() =>
  lower.value
    .map((f) => {
      const fg = cover.featherFor(f.geo)
      return fg ? { id: f.id, ...fg } : null
    })
    .filter(Boolean),
)
const featherMaskById = computed(() =>
  Object.fromEntries(featherLayers.value.map((g) => [g.id, `url(#fmasks-${g.id})`])),
)

/* 场景（背景 / 下层图 / 位置尺寸）或模糊亮度变了就重算过渡条，80ms 防抖 */
watch(
  () => [
    bgImg.value,
    lower.value.map((f) => `${f.id}|${f.url}|${f.geo.x}|${f.geo.y}|${f.geo.w}|${f.geo.h}|${f.radius}`).join('||'),
    s.midBlur,
    s.midBrightness,
  ],
  scheduleStrip,
)

const mainPlaced = computed(() =>
  cover.mainLines(s).map((text, i) => ({ text, y: s.mainY + i * s.mainLineGap })),
)

/* 安全区右边缘到 subX 还有多宽（副标题是左对齐，只有右边界会越线）。
   末尾那 12px 是留给阴影的 —— 阴影是同一串字往右偏 12px 画的，别让它先出线。 */
const subSafeMax = computed(() =>
  Math.max(200, W - (Number(s.safeBoundX) || 0) - (Number(s.subX) || 0) - 12),
)

/* 副标题超线就缩字号（整数字号），一行各算各的 */
const subPlaced = computed(() => {
  fonts.fontRev.value /* 字体装好 / 换掉之后要重量一次 */
  const arr = cover.subLines(s)
  return arr.map((line, i) => ({
    ...line,
    size: cover.fitSubSize(line.text, line.size, subSafeMax.value, font.value),
    y: cover.subY(s, arr.length, i),
  }))
})

/* ------------------------------------------------------------------ 模式 */

const pendingMode = ref('')
const modeLabels = cover.MODE_SUB_LABELS

const mode = computed({
  get: () => s.guideType,
  set: (value) => {
    if (value === s.guideType) return
    pendingMode.value = value
    askSwitchMode()
  },
})

/* 切换模式会重置主标题 / 副标题 / 胶囊文字，先问一句再动 */
function askSwitchMode() {
  const lost = cover.lostOnSwitch(s)
  const tail = lost.length ? ` 同时会清空：${lost.join('、')}。` : ''
  ElMessageBox.confirm(
    `切换到「${cover.MODE_LABEL[pendingMode.value] ?? pendingMode.value}」后，主标题、副标题、胶囊标签会按新模式重置。${tail}`,
    '切换攻略模式',
    { type: 'warning', confirmButtonText: '切换', cancelButtonText: '取消' },
  )
    .then(confirmMode)
    .catch(() => {
      pendingMode.value = ''
    })
}

async function confirmMode() {
  if (!pendingMode.value) return
  cover.applyMode(s, pendingMode.value)
  pendingMode.value = ''
  await reloadBg()
}

/* 副标题两行的标签随模式变；角色模式下第一行是自动编号，只读 */
const sub1Label = computed(() => (modeLabels[s.guideType] ?? modeLabels.custom).sub1)
const sub2Label = computed(() => (modeLabels[s.guideType] ?? modeLabels.custom).sub2)
const sub1Readonly = computed(() => s.guideType === 'character')
/* 第二行：Boss / 周刷是自动带出的副名称，只读；角色（填名字）与自定义可写 */
const sub2Readonly = computed(() => s.guideType === 'boss' || s.guideType === 'weekly')

/* ------------------------------------------------------------------ 背景图 */

const bgLabel = computed(() => (s.bg ? '已载入背景图（点左侧小图更换）' : '点左侧小图上传背景图'))

async function pickBg(e) {
  const file = e.target.files?.[0]
  e.target.value = ''
  if (!file) return
  try {
    s.bg = await readAsDataURL(file)
  } catch (err) {
    ElMessage.error(err.message)
    return
  }
  await reloadBg()
}

function readAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(new Error('读取文件失败'))
    reader.readAsDataURL(file)
  })
}

/* ------------------------------------------------------------------ 名字匹配 */

/* 角色模式：第二行填角色名 → 自动补编号、立绘、名片图 */
async function matchCharacter() {
  const name = s.sub2.trim()
  s.sub2 = name

  if (!name) {
    s.sub1 = ''
    s.characterArt = null
    s.bg = ''
    await reloadBg()
    return
  }

  s.sub1 = cover.characterNo(dicts, name)

  const art = cover.artOf(dicts, name)
  if (art) {
    const img = await cover.loadImage(art)
    s.characterArt = img ? { url: art, w: img.width, h: img.height } : null
    if (!img) ElMessage.error(`立绘加载失败：${art}`)
  } else {
    s.characterArt = null
  }

  s.bg = cover.namecardOf(dicts, name)
  await reloadBg()
}

/* Boss 模式：第一行填 Boss 名 → 自动补怪物图标、背景图、副名称（第二行）。
   第二行是只读的，所以每次都直接覆盖 —— 没有「手改过就不动」那回事，
   第一行一变，第二行（周刷 Boss 还有主标题）全部跟着换。 */
async function matchBoss() {
  const name = s.sub1.trim()
  s.sub1 = name

  if (!name) {
    s.bossAvatar = null
    s.sub2 = ''
    s.bg = ''
    await reloadBg()
    return
  }

  /* 背景图：字典「怪物」条目里的 bg 槽（地方传奇那张场景图） */
  s.bg = cover.monsterBgOf(dicts, name)
  await reloadBg()

  try {
    const found = await cover.findMonster(name)
    if (!found.url) {
      s.bossAvatar = null
      s.sub2 = found.sub || ''
      ElMessage.error(`未找到「${name}」的怪物图标`)
      return
    }
    const img = await cover.loadImage(found.url)
    if (!img) throw new Error('图标解码失败')
    s.bossAvatar = { url: found.url, w: img.width, h: img.height }
    /* 第二行 = 字典里的副名称，每次都覆盖（只读，不存在谁改过的问题） */
    s.sub2 = found.sub || ''
  } catch (err) {
    s.bossAvatar = null
    ElMessage.error(`图标加载失败：${err.message}`)
  }
}

/* 周刷 Boss 模式：第一行填 Boss 名 → 自动补立绘 + 背景 + 副名称（第二行）。
   主标题与第二行都只读、且每次都覆盖 —— 第一行一变就全部跟着换。 */
async function matchWeekly() {
  const name = s.sub1.trim()
  s.sub1 = name

  if (!name) {
    s.characterArt = null
    s.bg = ''
    s.mainText = ''
    s.sub2 = ''
    await reloadBg()
    return
  }

  const art = cover.weeklyArtOf(dicts, name)
  if (art) {
    const img = await cover.loadImage(art)
    s.characterArt = img ? { url: art, w: img.width, h: img.height } : null
    if (!img) ElMessage.error(`立绘加载失败：${art}`)
  } else {
    s.characterArt = null
    ElMessage.warning(`「${name}」还没有立绘（图片字典 → 周刷 Boss → 立绘）`)
  }

  s.bg = cover.weeklyBgOf(dicts, name)
  await reloadBg()

  /* 主标题与第二行都取自字典，且每次都覆盖；字典没填就空着 */
  s.mainText = cover.weeklyTitleOf(dicts, name)
  s.sub2 = await cover.weeklySub(name)
}

/* 副标题第一行失焦：Boss 模式与周刷 Boss 模式都要去匹配 */
function onSub1Blur() {
  if (s.guideType === 'boss') return matchBoss()
  if (s.guideType === 'weekly') return matchWeekly()
  return undefined
}

/* ------------------------------------------------------------------ 浮动素材 */

const floatInput = ref(null)
const replacingId = ref('')

/* 背景图：热区只有左边那颗缩略图（以前整行包在 <label> 里，点文字也会弹选图） */
const bgInput = ref(null)

function addFloat() {
  replacingId.value = ''
  floatInput.value?.click()
}

function replaceFloat(id) {
  replacingId.value = id
  floatInput.value?.click()
}

async function onFloatFile(e) {
  const file = e.target.files?.[0]
  e.target.value = ''
  if (!file) return

  let url
  let img
  try {
    url = await readAsDataURL(file)
    img = await cover.loadImage(url)
    if (!img) throw new Error('图片无法解析')
  } catch (err) {
    ElMessage.error(err.message)
    return
  }

  const id = replacingId.value
  const target = id && s.floatImg.find((o) => o.id === id)
  if (target) {
    target.url = url
    target.w = img.width
    target.h = img.height
  } else {
    s.floatImg.push({
      id: 'f_' + Date.now(),
      url,
      w: img.width,
      h: img.height,
      x: W * 0.75,
      scale: 1,
      rounded: 0,
      underMiddle: true,
    })
  }
  replacingId.value = ''
}

function moveFloat(i, dir) {
  const j = i + dir
  if (j < 0 || j >= s.floatImg.length) return
  const arr = s.floatImg
  ;[arr[i], arr[j]] = [arr[j], arr[i]]
}

/* ------------------------------------------------------------------ 字体 */

const fontList = ref([])
const fontFile = ref('')
const loaded = ref('')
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

async function loadFont(file) {
  if (file === loaded.value) return

  if (!file) {
    fonts.dropFont()
    loaded.value = ''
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
    /* 必须记下「是哪个文件」：几兆的 base64 不进草稿，下次进页面就靠这个字段取回来 */
    s.fontFileName = file
    loaded.value = file
    fontStatus.value = ''
  } catch (err) {
    fonts.dropFont()
    loaded.value = ''
    s.fontData = ''
    s.fontName = ''
    s.fontFileName = ''
    fontStatus.value = 'error'
    ElMessage.error(`字体 [${item.name}] 加载失败：${err.message}`)
  }
}

watch(fontFile, loadFont)

/* 下拉里再点一次「当前字体」= 强制重载（watch 只认值变化，同值不触发） */
function repickFont(file) {
  if (file !== fontFile.value) return
  loaded.value = ''
  loadFont(file)
}

/* ------------------------------------------------------------------ 字体重取 */

/* 草稿只留「选了哪个字体」（几兆的 base64 不进草稿）：
   优先按 fontFileName 找；老草稿只记了名字就按名字找 —— 名字与文件名都以 fonts.json 为准 */
async function ensureFont() {
  if (s.fontName && s.fontData) return true

  try {
    if (!fontList.value.length) fontList.value = await fonts.fetchFontList()
  } catch {
    /* 清单取不到就先按手头的信息试，实在没有就由调用方提示 */
  }

  const item = fontList.value.find((f) => f.file === s.fontFileName)
    || fontList.value.find((f) => f.name === s.fontName)
  if (!item) return false

  fontStatus.value = 'loading'
  try {
    const data = await fonts.fetchFontData(item.file)
    if (!(await fonts.installFont({ name: item.name, data }))) throw new Error('字体解析失败')

    s.fontFileName = item.file
    s.fontName = item.name
    s.fontData = data
    loaded.value = item.file
    fontFile.value = item.file
    fontStatus.value = ''
    return true
  } catch (err) {
    fonts.dropFont()
    s.fontData = ''
    s.fontName = ''
    fontStatus.value = 'error'
    ElMessage.error(`字体「${item.name}」没能加载：${err.message}，导出会用默认字体`)
    return false
  }
}

/* ------------------------------------------------------------------ Logo */

const logoFile = computed({
  get: () => cover.logoFileOf(s.capLogo),
  set: (file) => {
    s.capLogo = file ? cover.logoUrl(file) : ''
  },
})

const logoOptions = computed(() => dicts.logos.map((l) => ({ value: l.file, label: l.name })))

/* 草稿里的 Logo 可能是工具页时代的旧路径（shared/assets/video-cover/…），
   按文件名对回当前目录；对不上就用清单里第一个（默认原神） */
function healLogo() {
  const files = dicts.logos.map((l) => l.file)
  if (!files.length) return
  const file = String(s.capLogo || '').split('/').pop()
  s.capLogo = cover.logoUrl(files.includes(file) ? file : files[0])
}

/* ------------------------------------------------------------------ 导出 / 配置 */

const exporting = ref(false)
const importInput = ref(null)

async function exportPng() {
  if (!svgEl.value || exporting.value) return
  exporting.value = true

  try {
    await ensureStrip()
    await nextTick()
    const svg = svgEl.value
    await document.fonts?.ready
    /* 字体字节不进草稿，进页面时可能没取成功 —— 导出前再确认一次，
       拿不到就明说，别静默给一张默认字体的图 */
    if ((s.fontName || s.fontFileName) && !s.fontData) await ensureFont()

    /* 字体跟着 SVG 一起进导出图：CSS 在 bakeSvg 里用 createElementNS 内嵌 */
    const fontCss = s.fontName && s.fontData ? fonts.fontFaceCss(s.fontName, s.fontData) : ''
    if (!fontCss && (s.fontName || s.fontFileName)) {
      ElMessage.error('字体没能加载，这次导出用的是默认字体')
    }

    const { blob, lost, font } = await cover.svgToPng(svg, fontCss)
    if (!blob) throw new Error('画布导出失败')
    cover.download(blob, cover.pngName(s))
    if (lost) ElMessage.error(`有 ${lost} 张图没能烘进导出图（网络 / 跨域拿不到），导出图里会缺这几张`)
    else if (font) ElMessage.success(`导出成功（已嵌入字体：${s.fontName}）`)
    else ElMessage.success('导出成功')
  } catch (err) {
    ElMessage.error(`导出失败：${err.message}`)
  } finally {
    exporting.value = false
  }
}

function exportJson() {
  const { text, filename } = cover.exportConfig(s)
  cover.download(new Blob([text], { type: 'application/json' }), filename)
}

async function importJson(e) {
  const file = e.target.files?.[0]
  e.target.value = ''
  if (!file) return

  try {
    const raw = JSON.parse(await file.text())
    Object.assign(s, cover.normalizeImported(raw, s))

    /* 配置里只存了字体文件名（导出时就是这么存的），字节按名字重新取 */
    if (s.fontFileName) await ensureFont()

    if (!s.capLogo && dicts.logos.length) s.capLogo = cover.logoUrl(dicts.logos[0].file)
    await reloadBg()
    ElMessage.success('配置导入成功')
  } catch (err) {
    ElMessage.error(`导入失败：${err.message}`)
  }
}

/* ------------------------------------------------------------------ 清空 */

function confirmClear() {
  ElMessageBox.confirm('确定清空视频封面所有配置吗？', '清空配置', {
    type: 'warning',
    confirmButtonText: '清空',
    cancelButtonText: '取消',
    confirmButtonClass: 'el-button--danger',
  })
    .then(clearAll)
    .catch(() => {})
}

async function clearAll() {
  const type = s.guideType
  Object.assign(s, cover.fresh(), { guideType: type })
  /* 清空配置只清可编辑项；当前模式与锁定文本 / 字号保留 */
  cover.applyModeLocks(s, type)
  fonts.dropFont()
  fontFile.value = ''
  loaded.value = ''
  fontStatus.value = ''
  pendingMode.value = ''
  if (dicts.logos.length) s.capLogo = cover.logoUrl(dicts.logos[0].file)
  await reloadBg()
  await cover.clearSaved()
}

/* ------------------------------------------------------------------ 启动 */

watch(s, () => cover.save(s), { deep: true })

/* 切后台再回来，移动端会把已经解码的图丢掉，SVG 里的 <image> 不会自己重取
   —— 预览变空白。回前台给预览换一次 key，让 Vue 重新建一遍节点。 */
const svgKey = ref(0)
function onVisible() {
  if (!document.hidden) svgKey.value += 1
}
onMounted(() => document.addEventListener('visibilitychange', onVisible))
onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisible))

onMounted(async () => {
  Object.assign(dicts, await cover.loadData())

  try {
    fontList.value = await fonts.fetchFontList()
  } catch (err) {
    ElMessage.error(err.message)
  }

  const saved = await cover.loadSaved()
  if (saved) Object.assign(s, saved)

  healLogo()

  /* 字体：草稿只记得「选的是哪个」，字节一律按文件名重新取 */
  if (s.fontFileName) await ensureFont()

  /* 角色 / Boss / 周刷 Boss 模式的主标题与标签是模式自带的，与旧版一致 */
  if (s.guideType === 'character' || s.guideType === 'boss' || s.guideType === 'weekly') {
    s.mainText = cover.MODE_MAIN_TEXTS[s.guideType]
    s.capText = cover.MODE_CAP_TEXT[s.guideType]
  }

  await reloadBg()
})
</script>

<template>
  <div class="relative grid h-full min-h-0 grid-cols-1 grid-rows-[auto_minmax(0,1fr)]">
    <div class="grid grid-cols-1 border-b border-line bg-canvas p-3">
      <PreviewFrame>
        <svg
          ref="svgEl"
          :key="svgKey"
          :viewBox="viewBox"
          class="block size-full"
          :font-family="font"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>

            <linearGradient id="midMask" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="#ffffff" />
              <stop offset="40%" stop-color="#ffffff" />
              <stop offset="42.5%" stop-color="#f4f4f4" />
              <stop offset="45%" stop-color="#d7d7d7" />
              <stop offset="47.5%" stop-color="#aeaeae" />
              <stop offset="50%" stop-color="#808080" />
              <stop offset="52.5%" stop-color="#515151" />
              <stop offset="55%" stop-color="#282828" />
              <stop offset="57.5%" stop-color="#0b0b0b" />
              <stop offset="60%" stop-color="#000000" />
              <stop offset="100%" stop-color="#000000" />
            </linearGradient>
            <mask id="midMaskUse">
              <rect x="0" y="0" :width="W" :height="H" fill="url(#midMask)" />
            </mask>

            <!-- 立绘左缘羽化：从左缘向右渐显 -->
            <linearGradient
              v-for="g in featherLayers"
              :key="`fg-${g.id}`"
              :id="`ffeather-${g.id}`"
              gradientUnits="userSpaceOnUse"
              :x1="g.x1"
              y1="0"
              :x2="g.x2"
              y2="0"
            >
              <stop v-for="(st, i) in g.stops" :key="i" :offset="st.offset" :stop-color="st.color" />
            </linearGradient>
            <mask
              v-for="g in featherLayers"
              :key="`fm-${g.id}`"
              :id="`fmasks-${g.id}`"
              maskUnits="userSpaceOnUse"
              x="0"
              y="0"
              :width="W"
              :height="H"
            >
              <rect x="0" y="0" :width="W" :height="H" :fill="`url(#ffeather-${g.id})`" />
            </mask>

            <clipPath v-if="s.capLogo" id="logoClip">
              <rect
                :x="cap.logoX"
                :y="cap.logoY"
                :width="LOGO.size"
                :height="LOGO.size"
                :rx="LOGO.radius"
                :ry="LOGO.radius"
              />
            </clipPath>

            <filter id="capShadow" x="-40%" y="-40%" width="180%" height="180%">
              <feDropShadow
                :dx="cap.r * 0.18"
                :dy="cap.r * 0.18"
                stdDeviation="0"
                flood-color="#000000"
                flood-opacity="0.5"
              />
            </filter>

            <!-- 胶囊文字挖背景时，亮度靠 feComponentTransfer 调 -->
            <filter
              v-if="capText.pattern && capText.k !== 1"
              id="capBrightFilter"
              x="0"
              y="0"
              width="100%"
              height="100%"
            >
              <feComponentTransfer>
                <feFuncR type="linear" :slope="capText.k" />
                <feFuncG type="linear" :slope="capText.k" />
                <feFuncB type="linear" :slope="capText.k" />
              </feComponentTransfer>
            </filter>

            <pattern
              v-if="capText.pattern"
              id="capTextPattern"
              patternUnits="userSpaceOnUse"
              x="0"
              y="0"
              :width="W"
              :height="H"
            >
              <image
                :href="s.bg"
                x="0"
                y="0"
                :width="W"
                :height="H"
                preserveAspectRatio="xMidYMid slice"
                :filter="capText.k !== 1 ? 'url(#capBrightFilter)' : undefined"
              />
            </pattern>

            <clipPath v-for="f in placed" :key="f.id" :id="`fclip-${f.id}`">
              <rect
                :x="f.geo.x"
                :y="f.geo.y"
                :width="f.geo.w"
                :height="f.geo.h"
                :rx="f.radius"
                :ry="f.radius"
              />
            </clipPath>
          </defs>

          <!-- 背景 -->
          <image
            v-if="s.bg"
            :href="s.bg"
            x="0"
            y="0"
            :width="W"
            :height="H"
            preserveAspectRatio="xMidYMid slice"
          />
          <rect v-else :width="W" :height="H" fill="#1c1c22" />

          <!-- 中层以下 -->
          <image
            v-for="f in lower"
            :key="f.id"
            :data-float-id="f.id"
            :href="f.url"
            :x="f.geo.x"
            :y="f.geo.y"
            :width="f.geo.w"
            :height="f.geo.h"
            preserveAspectRatio="xMidYMid meet"
            :clip-path="`url(#fclip-${f.id})`"
            :mask="featherMaskById[f.id]"
          />

          <!-- 模糊条：右半张盖住，供文字压在上面 -->
          <g v-if="strip" mask="url(#midMaskUse)">
            <image
              :href="strip"
              x="0"
              y="0"
              :width="W"
              :height="H"
              preserveAspectRatio="xMidYMid slice"
            />
          </g>

          <!-- 中层以上 -->
          <image
            v-for="f in upper"
            :key="f.id"
            :data-float-id="f.id"
            :href="f.url"
            :x="f.geo.x"
            :y="f.geo.y"
            :width="f.geo.w"
            :height="f.geo.h"
            preserveAspectRatio="xMidYMid meet"
            :clip-path="`url(#fclip-${f.id})`"
          />

          <!-- 胶囊标签 -->
          <g filter="url(#capShadow)">
            <path :d="cap.path" fill="#ffffff" />
            <image
              v-if="s.capLogo"
              :href="s.capLogo"
              :x="cap.logoX"
              :y="cap.logoY"
              :width="LOGO.size"
              :height="LOGO.size"
              preserveAspectRatio="xMidYMid slice"
              clip-path="url(#logoClip)"
            />
            <text
              :x="cap.textRightX"
              :y="cap.textBaseline"
              :font-size="s.capFontSize"
              :fill="capText.fill"
              text-anchor="end"
            >
              {{ s.capText }}
            </text>
          </g>

          <!-- 主标题 -->
          <g>
            <template v-for="(line, i) in mainPlaced" :key="i">
              <text
                :x="s.mainX + 12"
                :y="line.y + 12"
                :font-size="s.mainSize"
                fill="#000000"
                opacity="0.5"
              >
                {{ line.text }}
              </text>
              <text :x="s.mainX" :y="line.y" :font-size="s.mainSize" :fill="s.mainColor">
                {{ line.text }}
              </text>
            </template>
          </g>

          <!-- 副标题 -->
          <g>
            <template v-for="line in subPlaced" :key="line.key">
              <text
                :x="s.subX + 12"
                :y="line.y + 12"
                :font-size="line.size"
                fill="#000000"
                opacity="0.5"
              >
                {{ line.text }}
              </text>
              <text :x="s.subX" :y="line.y" :font-size="line.size" :fill="s.subColor">
                {{ line.text }}
              </text>
            </template>
          </g>

          <!-- 签名栏 -->
          <g>
            <text
              :x="sig.leftX + 12"
              :y="sig.baseline + 12"
              :font-size="s.sigSize"
              fill="#000000"
              opacity="0.5"
            >
              {{ sig.left }}
            </text>
            <text :x="sig.leftX" :y="sig.baseline" :font-size="s.sigSize" :fill="s.sigColor">
              {{ sig.left }}
            </text>

            <text
              :x="sig.starX + 12"
              :y="sig.baseline + 12"
              :font-size="sig.starSize"
              fill="#000000"
              opacity="0.5"
              text-anchor="middle"
            >
              {{ sig.star }}
            </text>
            <text
              :x="sig.starX"
              :y="sig.baseline"
              :font-size="sig.starSize"
              :fill="s.sigColor"
              text-anchor="middle"
            >
              {{ sig.star }}
            </text>

            <text
              :x="sig.rightX + 12"
              :y="sig.baseline + 12"
              :font-size="s.sigSize"
              fill="#000000"
              opacity="0.5"
            >
              {{ sig.right }}
            </text>
            <text :x="sig.rightX" :y="sig.baseline" :font-size="s.sigSize" :fill="s.sigColor">
              {{ sig.right }}
            </text>
          </g>

          <!-- 安全区参考线 -->
          <g v-if="guides.length" data-guides="1" pointer-events="none">
            <line
              v-for="x in guides"
              :key="x"
              :x1="x"
              y1="0"
              :x2="x"
              :y2="H"
              stroke="#888888"
              stroke-width="2"
              stroke-dasharray="12 12"
              opacity="0.5"
              vector-effect="non-scaling-stroke"
            />
          </g>
        </svg>

        <template #toolbar>
          <el-button
            :type="s.showGuides ? 'primary' : 'default'"
            plain
            circle
            :aria-pressed="s.showGuides"
            aria-label="参考线"
            title="参考线"
            @click.stop="s.showGuides = !s.showGuides"
          >
            <el-icon><Aim /></el-icon>
          </el-button>

          <el-button plain circle aria-label="导出配置" title="导出配置" @click.stop="exportJson">
            <el-icon><Download /></el-icon>
          </el-button>

          <el-button
            plain
            circle
            aria-label="导入配置"
            title="导入配置"
            @click.stop="importInput?.click()"
          >
            <el-icon><Upload /></el-icon>
          </el-button>

          <el-button
            type="danger"
            plain
            circle
            aria-label="清空"
            title="清空"
            @click.stop="confirmClear"
          >
            <el-icon><Delete /></el-icon>
          </el-button>

          <input
            ref="importInput"
            type="file"
            accept=".json,application/json"
            class="sr-only"
            tabindex="-1"
            aria-hidden="true"
            @change="importJson"
          />
        </template>
      </PreviewFrame>
    </div>

    <main class="grid min-h-0 grid-cols-1 content-start gap-4 overflow-y-auto p-3 pb-24">
      <!-- ① 攻略模式 -->
      <section class="grid grid-cols-1 gap-2">
        <el-text tag="h2" size="small" class="ah-text-muted px-1 font-medium">攻略模式</el-text>
        <!-- 四项在窄屏放不下（「周刷 Boss」会被切），所以不铺满、让它能横滑；
             和图片字典顶部页签同一个做法 -->
        <div class="-mx-1 overflow-x-auto px-1">
          <el-segmented v-model="mode" :options="cover.MODE_OPTIONS" class="min-w-max" />
        </div>

        <el-card v-if="s.guideType === 'character' || s.guideType === 'weekly'" shadow="never">
          <SliderRow v-model="s.characterX" label="立绘 X 位置" :min="0" :max="W" unit="px" />
        </el-card>

        <el-card v-if="s.guideType === 'custom'" shadow="never">
          <div class="mb-3 flex items-center justify-between gap-2">
            <el-text size="small" class="ah-text-muted">浮动素材</el-text>
            <el-button plain circle size="small" aria-label="添加浮动素材" @click="addFloat">
              <el-icon><Plus /></el-icon>
            </el-button>
          </div>

          <el-text
            v-if="!s.floatImg.length"
            tag="p"
            size="small"
            class="ah-text-muted block py-4 text-center"
          >
            还没有浮动素材，点右上角加号添加
          </el-text>

          <div v-else class="grid grid-cols-1 gap-2">
            <div
              v-for="(f, i) in s.floatImg"
              :key="f.id"
              class="grid grid-cols-1 gap-3 rounded-ctl border border-line-2 bg-canvas p-3"
            >
              <div class="flex items-center gap-2">
                <img
                  :src="f.url"
                  alt=""
                  class="size-9 shrink-0 cursor-pointer rounded-ctl border border-line-2 object-cover"
                  title="点击更换图片"
                  @click="replaceFloat(f.id)"
                />
                <el-text size="small" class="ah-text-muted min-w-0 flex-1 truncate">
                  {{ f.w }}×{{ f.h }}
                </el-text>

                <el-button
                  plain
                  circle
                  size="small"
                  aria-label="上移"
                  :disabled="i === 0"
                  @click="moveFloat(i, -1)"
                >
                  <el-icon><ArrowUp /></el-icon>
                </el-button>
                <el-button
                  plain
                  circle
                  size="small"
                  aria-label="下移"
                  :disabled="i === s.floatImg.length - 1"
                  @click="moveFloat(i, 1)"
                >
                  <el-icon><ArrowDown /></el-icon>
                </el-button>
                <el-button
                  type="danger"
                  plain
                  circle
                  size="small"
                  aria-label="删除"
                  @click="s.floatImg.splice(i, 1)"
                >
                  <el-icon><Delete /></el-icon>
                </el-button>
              </div>

              <SliderRow v-model="f.x" label="X 位置" :min="0" :max="W" unit="px" />
              <SliderRow
                label="缩放"
                :model-value="Math.round(f.scale * 100)"
                :min="10"
                :max="200"
                unit="%"
                @update:model-value="f.scale = $event / 100"
              />
              <SliderRow v-model="f.rounded" label="圆角" :min="0" :max="100" unit="%" />

              <el-checkbox v-model="f.underMiddle">置于中层背景下方</el-checkbox>
            </div>
          </div>

          <input
            ref="floatInput"
            type="file"
            accept="image/*"
            class="sr-only"
            tabindex="-1"
            aria-hidden="true"
            @change="onFloatFile"
          />
        </el-card>
      </section>

      <!-- ② 画布背景 -->
      <section class="grid grid-cols-1 gap-2">
        <el-text tag="h2" size="small" class="ah-text-muted px-1 font-medium">画布背景</el-text>
        <el-card shadow="never">
          <div class="flex min-h-9 items-center gap-3">
            <!-- 缩略图选择器：显示的是用户自己的图，EP 没有「图片内容的按钮」形态，保留原生 -->
            <button
              type="button"
              class="grid size-9 shrink-0 place-items-center overflow-hidden rounded-ctl border bg-thumb focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
              :class="s.bg ? 'border-line' : 'border-dashed border-line-2'"
              aria-label="上传背景图"
              @click="bgInput?.click()"
            >
              <img v-if="s.bg" :src="s.bg" alt="" class="size-full object-cover" />
            </button>

            <el-text
              size="small"
              class="min-w-0 truncate"
              :class="s.bg ? 'ah-text-ink' : 'ah-text-muted'"
            >
              {{ bgLabel }}
            </el-text>

            <input
              ref="bgInput"
              type="file"
              accept="image/*"
              class="sr-only"
              tabindex="-1"
              aria-hidden="true"
              @change="pickBg"
            />
          </div>

          <div class="mt-4">
            <SliderRow v-model="s.midBrightness" label="背景亮度" :min="-100" :max="100" unit="%" />
          </div>
          <div class="mt-4">
            <SliderRow v-model="s.midBlur" label="背景模糊" :min="0" :max="100" unit="%" />
          </div>
        </el-card>
      </section>

      <!-- ③ 主标题（只有自定义模式手填；角色 / Boss / 周刷都是模式自带或字典带） -->
      <section v-if="s.guideType === 'custom'" class="grid grid-cols-1 gap-2">
        <el-text tag="h2" size="small" class="ah-text-muted px-1 font-medium">主标题</el-text>
        <el-card shadow="never">
          <el-input
            v-model="s.mainText"
            type="textarea"
            :rows="2"
            placeholder="输入主标题（支持回车两行）"
          />
        </el-card>
      </section>

      <!-- ④ 副标题 -->
      <section class="grid grid-cols-1 gap-2">
        <el-text tag="h2" size="small" class="ah-text-muted px-1 font-medium">副标题</el-text>
        <el-card shadow="never">
          <div class="grid grid-cols-1 gap-4">
            <div class="grid gap-1">
              <el-text size="small" class="ah-text-muted">{{ sub1Label }}</el-text>
              <el-input
                v-model="s.sub1"
                :placeholder="sub1Readonly ? '自动生成' : '第一行文字'"
                :readonly="sub1Readonly"
                @blur="onSub1Blur"
              />
            </div>

            <el-radio-group
              v-if="s.guideType === 'custom'"
              :model-value="String(s.sub1Size)"
              @update:model-value="s.sub1Size = Number($event)"
            >
              <el-radio-button
                v-for="o in cover.SUB_SIZE_OPTIONS"
                :key="o.value"
                :label="o.value"
              >
                {{ o.label }}
              </el-radio-button>
            </el-radio-group>

            <div class="grid gap-1">
              <el-text size="small" class="ah-text-muted">{{ sub2Label }}</el-text>
              <el-input
                v-model="s.sub2"
                :readonly="sub2Readonly"
                :placeholder="sub2Readonly ? '自动带出，不用手填' : '第二行文字'"
                @blur="s.guideType === 'character' && matchCharacter()"
              />
            </div>

            <el-radio-group
              v-if="s.guideType === 'custom'"
              :model-value="String(s.sub2Size)"
              @update:model-value="s.sub2Size = Number($event)"
            >
              <el-radio-button
                v-for="o in cover.SUB_SIZE_OPTIONS"
                :key="o.value"
                :label="o.value"
              >
                {{ o.label }}
              </el-radio-button>
            </el-radio-group>
          </div>
        </el-card>
      </section>

      <!-- ⑤ 胶囊标签 -->
      <section class="grid grid-cols-1 gap-2">
        <el-text tag="h2" size="small" class="ah-text-muted px-1 font-medium">胶囊标签</el-text>
        <el-card shadow="never">
          <div class="grid grid-cols-1 gap-4">
            <div v-if="s.guideType === 'custom'" class="grid gap-1">
              <el-text size="small" class="ah-text-muted">标签文字</el-text>
              <el-input v-model="s.capText" placeholder="如：攻略 / 速刷" />
            </div>
            <SliderRow v-model="s.capTextBrightness" label="文字亮度" :min="0" :max="200" unit="%" />
          </div>
        </el-card>
      </section>

      <!-- ⑥ 字体 -->
      <section class="grid grid-cols-1 gap-2">
        <el-text tag="h2" size="small" class="ah-text-muted px-1 font-medium">
          字体（仅作用于导出图片）
        </el-text>
        <el-card shadow="never">
          <div class="flex items-center gap-2.5">
            <el-icon class="shrink-0"><EditPen /></el-icon>
            <el-text size="small" class="ah-text-muted min-w-0 flex-1 truncate">
              {{ fontLabel }}
            </el-text>
            <div class="w-32 shrink-0">
              <el-select v-model="fontFile" placeholder="选择字体" aria-label="选择字体">
                <el-option
                  v-for="o in fontOptions"
                  :key="o.value"
                  :label="o.label"
                  :value="o.value"
                  @click="repickFont(o.value)"
                />
              </el-select>
            </div>
          </div>
        </el-card>
      </section>

      <!-- ⑦ 游戏 Logo -->
      <section class="grid grid-cols-1 gap-2">
        <el-text tag="h2" size="small" class="ah-text-muted px-1 font-medium">游戏 Logo</el-text>
        <el-card shadow="never">
          <div class="flex items-center gap-3">
            <img
              v-if="s.capLogo"
              :src="s.capLogo"
              alt=""
              class="size-9 shrink-0 rounded-ctl border border-line-2 object-cover"
            />
            <span
              v-else
              class="size-9 shrink-0 rounded-ctl border border-dashed border-line-2 bg-canvas"
              aria-hidden="true"
            ></span>
            <!-- ml-auto：推开到右边；宽度只到装得下一个名字 -->
            <div class="ml-auto w-32 shrink-0">
              <el-select v-model="logoFile" placeholder="选择 Logo" aria-label="游戏 Logo">
                <el-option v-for="o in logoOptions" :key="o.value" :label="o.label" :value="o.value" />
              </el-select>
            </div>
          </div>
        </el-card>
      </section>
    </main>

    <!-- 悬浮导出：EP 没有「底部悬浮主操作」，定位这层留着，按钮本体用 el-button -->
    <div
      class="pointer-events-none absolute inset-x-0 bottom-0 z-10 grid place-items-center pb-[calc(1rem+env(safe-area-inset-bottom))]"
    >
      <el-button
        type="primary"
        size="large"
        class="pointer-events-auto shadow-float"
        :loading="exporting"
        @click="exportPng"
      >
        导出图片
      </el-button>
    </div>
  </div>
</template>
