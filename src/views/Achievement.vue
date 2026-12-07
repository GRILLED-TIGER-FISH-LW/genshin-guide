<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { Delete } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import PreviewFrame from '../components/PreviewFrame.vue'
import DockCta from '../components/DockCta.vue'
import * as ach from '../lib/achievement.js'
import * as ink from '../lib/ink.js'
import { loadImageMeta, download } from '../lib/assets.js'

/* 成就制作 · 界面
 * -------------------------------------------------------------------------
 * 引擎（常量 / 导出）在 src/lib/achievement.js，文字度量在 src/lib/ink.js，
 * 这里只管「长什么样」和「参数是多少」。
 *
 * 【画法用 SVG，不用 canvas】预览就是导出那一份，克隆出去直接栅格化，
 *   不会出现「预览对了、导出偏了」；字体也比 canvas 好办（导出时内嵌 @font-face）。
 *
 * 【坐标】x = 文字左端，y = 墨迹顶（不是字身框顶，也不是基线）。
 *   换行 = 一个输入框里敲回车：所有行同一个 x，第一行的墨迹顶就是 y，
 *   往下依次排开，不会把上一行顶上去。
 *
 * 【调试面板】地址带 ?dbg=ach 才出现：演示图叠加 + 两行的字号 / X / Y / 颜色，
 *   外加一行实时读数。定稿后把数值写进 achievement.js 的默认值，这块整块删掉。
 * ========================================================================= */

const dbg = /(?:[?#&])dbg=ach/.test(location.hash + location.search)

const svgEl = ref(null)
const name = ref('')
const bgSrc = ref('')
const bgMeta = ref({ w: ach.FALLBACK.w, h: ach.FALLBACK.h })
const bgInput = ref(null)
const demoInput = ref(null)
const demoSrc = ref('')
const demoOn = ref(true)
const demoOpacity = ref(55)

const fontList = ref([])
const fontFile = ref('')
const loaded = ref('')
const fontData = ref('')
const fontStatus = ref('')
const exporting = ref(false)
/* 字体装好 / 换掉后墨迹缓存的失效信号（量到的是回退字体就白对了） */
const rev = ref(0)

const L = reactive(ach.defaultLayout(ach.FALLBACK.w, ach.FALLBACK.h))

const W = computed(() => bgMeta.value.w)
const H = computed(() => bgMeta.value.h)
const fontItem = computed(() => fontList.value.find((f) => f.file === loaded.value) || null)
const fontFamily = computed(() =>
  fontItem.value ? `'${fontItem.value.name}', system-ui, sans-serif` : 'system-ui, sans-serif',
)
const fontOptions = computed(() => [
  { value: '', label: '默认系统字体' },
  ...fontList.value.map((f) => ({ value: f.file, label: f.name })),
])
const fontLabel = computed(() => {
  if (fontStatus.value === 'loading') return '正在加载…'
  if (fontStatus.value === 'error') return '字体加载失败，点一下当前字体可重试'
  return fontItem.value ? `当前：${fontItem.value.name}` : '默认系统字体'
})

/* 两条文字 → 若干 <text>。多行共用一个 asc：每行各算各的，行距会被墨迹差异拉开 */
const textNodes = computed(() => {
  rev.value
  const fam = fontFamily.value
  const out = []

  const push = (id, text, cfg) => {
    const lines = ach.splitLines(text)
    if (!lines.length) return
    const base0 = ink.baselineForTop(lines, cfg.size, fam, cfg.y)
    const step = cfg.size * L.lineH
    lines.forEach((line, i) => {
      out.push({
        id: `${id}-${i}`,
        text: line,
        x: cfg.x,
        y: base0 + i * step,
        size: cfg.size,
        fill: cfg.color,
      })
    })
  }

  push('l1', ach.TEXT1, L.line1)
  push('l2', name.value, L.line2)
  return out
})

/* ------------------------------------------------------------------ 底图 */

function applySize(w, h) {
  bgMeta.value = { w, h }
  Object.assign(L, ach.defaultLayout(w, h))
}

async function loadDefaultBg() {
  const url = `${import.meta.env.BASE_URL}${ach.DEFAULT_BG}`
  const meta = await loadImageMeta(`${url}?t=${Date.now()}`)
  if (!meta) return false
  bgSrc.value = url
  applySize(meta.w, meta.h)
  return true
}

async function onPickBg(e) {
  const file = e.target.files?.[0]
  e.target.value = ''
  if (!file) return
  const url = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(new Error('读取失败'))
    reader.readAsDataURL(file)
  }).catch((err) => {
    ElMessage.error(err.message)
    return ''
  })
  if (!url) return
  const meta = await loadImageMeta(url)
  if (!meta) {
    ElMessage.error('这张图读不出来')
    return
  }
  bgSrc.value = url
  applySize(meta.w, meta.h)
}

function clearBg() {
  bgSrc.value = ''
  demoSrc.value = ''
  applySize(ach.FALLBACK.w, ach.FALLBACK.h)
}

/* ------------------------------------------------------------------ 演示图（调试用） */

async function onPickDemo(e) {
  const file = e.target.files?.[0]
  e.target.value = ''
  if (!file) return
  try {
    demoSrc.value = await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = () => reject(new Error('读取失败'))
      reader.readAsDataURL(file)
    })
    demoOn.value = true
  } catch (err) {
    ElMessage.error(err.message)
  }
}

/* ------------------------------------------------------------------ 字体 */

async function loadFont(file) {
  if (file === loaded.value) return

  if (!file) {
    ach.dropFont()
    loaded.value = ''
    fontData.value = ''
    fontStatus.value = ''
    ink.clearInk()
    rev.value++
    return
  }

  const item = fontList.value.find((f) => f.file === file)
  if (!item) return

  fontStatus.value = 'loading'
  try {
    const data = await ach.fetchFontData(file)
    if (!(await ach.installFont({ name: item.name, data }))) throw new Error('字体解析失败')
    fontData.value = data
    loaded.value = file
    fontStatus.value = ''
    ink.clearInk()
    rev.value++
  } catch (err) {
    ach.dropFont()
    loaded.value = ''
    fontData.value = ''
    fontStatus.value = 'error'
    ink.clearInk()
    rev.value++
    ElMessage.error(`字体 [${item.name}] 加载失败：${err.message}`)
  }
}

watch(fontFile, loadFont)

/* 下拉里再点一次「当前字体」= 强制重载（watch 只认值变化） */
function repickFont(file) {
  if (file !== fontFile.value) return
  loaded.value = ''
  loadFont(file)
}

/* ------------------------------------------------------------------ 导出 */

async function exportPng() {
  const el = svgEl.value
  if (!el || exporting.value || !bgSrc.value) {
    if (!bgSrc.value) ElMessage.error('先放一张成就底图')
    return
  }
  exporting.value = true

  try {
    await document.fonts?.ready
    const fontCss =
      fontItem.value && fontData.value
        ? ach.fontFaceCss(fontItem.value.name, fontData.value)
        : ''
    if (!fontCss && fontFile.value) ElMessage.error('字体没能加载，这次导出用的是默认字体')

    const { blob, font } = await ach.toPng(el, {
      width: W.value * ach.SCALE,
      height: H.value * ach.SCALE,
      fontCss,
      bgHref: bgSrc.value,
    })
    if (!blob) throw new Error('导出失败')

    download(blob, ach.pngName(name.value))
    if (font) ElMessage.success(`导出成功（已嵌入字体：${fontItem.value.name}）`)
    else ElMessage.success('导出成功')
  } catch (err) {
    ElMessage.error(`导出失败：${err.message}`)
  } finally {
    exporting.value = false
  }
}

/* ------------------------------------------------------------------ 重置 / 参数 */

function resetLayout() {
  Object.assign(L, ach.defaultLayout(W.value, H.value))
}

function askReset() {
  ElMessageBox.confirm('把两条文字的位置、字号、颜色恢复成默认值吗？', '重置布局', {
    type: 'warning',
    confirmButtonText: '恢复默认',
    cancelButtonText: '取消',
  })
    .then(resetLayout)
    .catch(() => {})
}

/* 调试期用：把当前参数存成一个 json，方便回传 */
function exportParams() {
  const payload = {
    base: { w: W.value, h: H.value, file: ach.DEFAULT_BG },
    lineH: L.lineH,
    line1: { text: ach.TEXT1, ...L.line1 },
    line2: { text: name.value, ...L.line2 },
  }
  download(
    new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
    `ach-params_${ach.stamp()}.json`,
  )
}

/* 调试面板里的三个滑杆：字号 / X / Y */
const FIELDS = [
  { k: 'size', label: '字号', min: 6, step: 1, unit: 'px', max: () => 400 },
  { k: 'x', label: 'X', min: 0, step: 1, unit: 'px', max: () => W.value },
  { k: 'y', label: 'Y', min: 0, step: 1, unit: 'px', max: () => H.value },
]
const LINES = [
  { key: 'line1', label: '第一行 · 成就达成' },
  { key: 'line2', label: '第二行 · 成就名' },
]

onMounted(async () => {
  try {
    fontList.value = await ach.fetchFontList()
  } catch (err) {
    ElMessage.error(err.message)
  }
  const ok = await loadDefaultBg()
  if (!ok) ElMessage.info('成就底图还没上传到仓库，先在下面放一张')
})
</script>

<template>
  <div class="relative grid h-full min-h-0 grid-cols-1 grid-rows-[auto_minmax(0,1fr)]">
    <!-- 预览固定在顶部，只有表单区滚动 -->
    <div class="grid grid-cols-1 border-b border-line bg-canvas p-3">
      <PreviewFrame>
        <svg
          ref="svgEl"
          :viewBox="`0 0 ${W} ${H}`"
          class="block size-full"
          :style="{ fontFamily }"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs />

          <image
            v-if="bgSrc"
            data-bg
            :href="bgSrc"
            x="0"
            y="0"
            :width="W"
            :height="H"
            preserveAspectRatio="none"
          />

          <!-- 演示图：只给眼睛看，导出前会被摘掉 -->
          <image
            v-if="dbg && demoOn && demoSrc"
            data-demo
            :href="demoSrc"
            x="0"
            y="0"
            :width="W"
            :height="H"
            preserveAspectRatio="none"
            :opacity="demoOpacity / 100"
          />

          <text
            v-for="t in textNodes"
            :key="t.id"
            :x="t.x"
            :y="t.y"
            :font-size="t.size"
            :fill="t.fill"
            text-anchor="start"
            dominant-baseline="alphabetic"
          >{{ t.text }}</text>
        </svg>

        <el-text
          v-if="!bgSrc"
          tag="p"
          size="small"
          class="pointer-events-none absolute inset-x-0 bottom-2 text-center text-white/50"
        >
          还没放底图，先在下面传一张
        </el-text>

        <template #toolbar>
          <el-button
            type="danger"
            plain
            circle
            aria-label="清空"
            title="清空"
            @click.stop="askReset"
          >
            <el-icon><Delete /></el-icon>
          </el-button>
        </template>
      </PreviewFrame>
    </div>

    <!-- pb-24 给悬浮导出按钮让位 -->
    <main class="grid min-h-0 grid-cols-1 content-start gap-4 overflow-y-auto p-3 pb-24">
      <!-- 底图 -->
      <section class="grid grid-cols-1 gap-2">
        <el-text tag="h2" size="small" class="ah-text-muted px-1 font-medium">底图</el-text>
        <el-card shadow="never">
          <div class="flex min-h-9 items-center gap-3">
            <button
              type="button"
              class="grid size-9 shrink-0 place-items-center overflow-hidden rounded-ctl border bg-thumb focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
              :class="bgSrc ? 'border-line' : 'border-dashed border-line-2'"
              aria-label="上传成就底图"
              @click="bgInput?.click()"
            >
              <img v-if="bgSrc" :src="bgSrc" alt="" class="size-full object-cover" />
            </button>

            <el-text size="small" class="min-w-0 flex-1 truncate" :class="bgSrc ? 'ah-text-ink' : 'ah-text-muted'">
              {{ bgSrc ? `底图 ${W} × ${H} px（点左侧小图更换）` : '点左侧小图上传成就底图' }}
            </el-text>

            <el-button v-if="bgSrc" link type="danger" size="small" @click="clearBg">清掉</el-button>

            <input
              ref="bgInput"
              type="file"
              accept="image/*"
              class="sr-only"
              tabindex="-1"
              aria-hidden="true"
              @change="onPickBg"
            />
          </div>
        </el-card>
      </section>

      <!-- 文字 -->
      <section class="grid grid-cols-1 gap-2">
        <el-text tag="h2" size="small" class="ah-text-muted px-1 font-medium">文字</el-text>
        <el-card shadow="never">
          <div class="grid grid-cols-1 gap-3">
            <div class="grid grid-cols-1 gap-1.5">
              <el-text size="small" class="text-body">第一行</el-text>
              <el-input :model-value="ach.TEXT1" disabled />
            </div>

            <div class="grid grid-cols-1 gap-1.5">
              <el-text size="small" class="text-body">第二行 · 成就名（要换行就在框里敲回车）</el-text>
              <el-input v-model="name" type="textarea" :rows="2" placeholder="输入成就名称" />
            </div>
          </div>
        </el-card>
      </section>

      <!-- 字体 -->
      <section class="grid grid-cols-1 gap-2">
        <el-text tag="h2" size="small" class="ah-text-muted px-1 font-medium">字体</el-text>
        <el-card shadow="never">
          <div class="grid grid-cols-1 gap-2">
            <el-select v-model="fontFile" placeholder="默认系统字体" class="w-full" @change="repickFont(fontFile)">
              <el-option v-for="f in fontOptions" :key="f.value" :label="f.label" :value="f.value" />
            </el-select>
            <el-text size="small" class="ah-text-muted">{{ fontLabel }}（字体十几个兆，选了才下）</el-text>
          </div>
        </el-card>
      </section>

      <!-- 调试面板（?dbg=ach） -->
      <section v-if="dbg" class="grid grid-cols-1 gap-2">
        <el-text tag="h2" size="small" class="ah-text-muted px-1 font-medium">调试 · 对演示图</el-text>

        <el-card shadow="never">
          <div class="grid grid-cols-1 gap-3">
            <div class="flex min-h-9 items-center gap-3">
              <button
                type="button"
                class="grid size-9 shrink-0 place-items-center overflow-hidden rounded-ctl border bg-thumb focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                :class="demoSrc ? 'border-line' : 'border-dashed border-line-2'"
                aria-label="上传演示图"
                @click="demoInput?.click()"
              >
                <img v-if="demoSrc" :src="demoSrc" alt="" class="size-full object-cover" />
              </button>

              <el-text size="small" class="min-w-0 flex-1 truncate" :class="demoSrc ? 'ah-text-ink' : 'ah-text-muted'">
                {{ demoSrc ? '演示图已叠上（只给眼睛看，不进导出）' : '点左侧小图上传演示图' }}
              </el-text>

              <el-switch v-model="demoOn" :disabled="!demoSrc" size="small" />

              <input
                ref="demoInput"
                type="file"
                accept="image/*"
                class="sr-only"
                tabindex="-1"
                aria-hidden="true"
                @change="onPickDemo"
              />
            </div>

            <div class="grid grid-cols-[4.5rem_minmax(0,1fr)_88px_auto] items-center gap-2">
              <el-text size="small" class="text-body">透明度</el-text>
              <el-slider v-model="demoOpacity" :min="0" :max="100" :step="5" :show-tooltip="false" />
              <el-input-number v-model="demoOpacity" size="small" :min="0" :max="100" :controls-position="right" />
              <el-text size="small" class="ah-text-muted">%</el-text>
            </div>

            <div class="grid grid-cols-[4.5rem_minmax(0,1fr)_88px_auto] items-center gap-2">
              <el-text size="small" class="text-body">行距</el-text>
              <el-slider v-model="L.lineH" :min="1" :max="2.5" :step="0.05" :show-tooltip="false" />
              <el-input-number v-model="L.lineH" size="small" :min="1" :max="2.5" :step="0.05" :controls-position="right" />
              <el-text size="small" class="ah-text-muted">× 字号</el-text>
            </div>
          </div>
        </el-card>

        <el-card v-for="p in LINES" :key="p.key" shadow="never">
          <div class="grid grid-cols-1 gap-3">
            <el-text size="small" class="font-medium text-ink">{{ p.label }}</el-text>

            <div
              v-for="f in FIELDS"
              :key="f.k"
              class="grid grid-cols-[4.5rem_minmax(0,1fr)_88px_auto] items-center gap-2"
            >
              <el-text size="small" class="text-body">{{ f.label }}</el-text>
              <el-slider
                v-model="L[p.key][f.k]"
                :min="f.min"
                :max="f.max(p)"
                :step="f.step"
                :show-tooltip="false"
              />
              <el-input-number
                v-model="L[p.key][f.k]"
                size="small"
                :min="f.min"
                :max="f.max(p)"
                :step="f.step"
                :controls-position="right"
              />
              <el-text size="small" class="ah-text-muted">{{ f.unit }}</el-text>
            </div>

            <div class="grid grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-2">
              <el-text size="small" class="text-body">颜色</el-text>
              <el-text size="small" class="ah-text-muted">{{ L[p.key].color }}</el-text>
              <el-color-picker v-model="L[p.key].color" size="small" />
            </div>
          </div>
        </el-card>

        <el-card shadow="never">
          <div class="grid grid-cols-1 gap-2">
            <el-text size="small" class="break-all text-body">
              1行 {{ L.line1.size }}px @ ({{ L.line1.x }}, {{ L.line1.y }}) {{ L.line1.color }}
              · 2行 {{ L.line2.size }}px @ ({{ L.line2.x }}, {{ L.line2.y }}) {{ L.line2.color }}
              · 行距 {{ L.lineH.toFixed(2) }}
            </el-text>
            <div class="flex flex-wrap gap-2">
              <el-button size="small" @click="resetLayout">恢复默认</el-button>
              <el-button size="small" @click="exportParams">导出参数</el-button>
            </div>
          </div>
        </el-card>
      </section>
    </main>

    <DockCta :loading="exporting" :disabled="!bgSrc" @click="exportPng">导出成就图片</DockCta>
  </div>
</template>
