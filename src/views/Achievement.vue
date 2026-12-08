<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { Delete, EditPen } from '@element-plus/icons-vue'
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
 * 【定稿】两行的字号 / 位置 / 颜色已经写死在 achievement.js 的 RATIOS / COLORS 里
 *   （底图 2137 × 477 上 = 95px @ (630,70)、120px @ (630,180)，行距 1.0）。
 *   调试用的 ?dbg=ach 面板（叠演示图对位置那套）已整块删掉；要再对一次就改 RATIOS。
 * ========================================================================= */

const svgEl = ref(null)
const name = ref('')
const bgSrc = ref('')
const bgMeta = ref({ w: ach.FALLBACK.w, h: ach.FALLBACK.h })
const bgInput = ref(null)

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
  applySize(ach.FALLBACK.w, ach.FALLBACK.h)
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
      <PreviewFrame :ratio="W / H">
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
          class="pointer-events-none absolute inset-x-0 bottom-2 text-center ah-text-muted"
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

      <!-- 字体（和两个封面同一行式样） -->
      <section class="grid grid-cols-1 gap-2">
        <el-text tag="h2" size="small" class="ah-text-muted px-1 font-medium">
          字体（仅作用于导出图片）
        </el-text>
        <el-card shadow="never">
          <div class="flex items-center gap-2.5">
            <el-icon class="shrink-0 text-muted"><EditPen /></el-icon>
            <el-text size="small" class="ah-text-muted min-w-0 flex-1 truncate">{{ fontLabel }}</el-text>
            <!-- el-select 默认撑满父级，宽度只能由外面这层容器定（EP 的 CSS 不带 @layer，w-* 会被压掉） -->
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

    </main>

    <DockCta :loading="exporting" :disabled="!bgSrc" @click="exportPng">导出成就图片</DockCta>
  </div>
</template>
