<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { Delete, Grid, Aim } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import PreviewFrame from '../components/PreviewFrame.vue'
import DockCta from '../components/DockCta.vue'
import { loadImageMeta, download } from '../lib/assets.js'

/* 立绘裁切（原「图片处理 → 对位裁切」搬进 SPA）
 * -------------------------------------------------------------------------
 * 两张图：**底图**当画框（默认用仓库里 121.沃雅妮莎 那张立绘，也可以自己传），
 *         **覆盖图**是要裁的东西（立绘）。覆盖图浮在底图上，可以拖动 / 双指缩放 /
 *         调透明度对齐；导出时按「底图 ÷ 缩放」的画幅把覆盖图裁出来，其余是透明的。
 *
 * 为什么用 canvas 而不是像封面那样用 SVG：导出的画幅和预览的画幅不一样
 * （预览 = 底图原尺寸，导出 = 底图 ÷ 缩放），预览和导出本来就不是同一份节点；
 * 而且要跟着手指实时重绘。老的工具页也是 canvas，逻辑一行没改。
 *
 * 坐标语义跟老版一致：X / Y 是**覆盖图中心相对底图中心**的偏移（底图原尺寸的 px），
 * 缩放是百分比，导出时统一乘 1/缩放。
 * ========================================================================= */

const DEFAULT_REF = 'images/gi/art/121.沃雅妮莎.webp'

const cv = ref(null)
const refInput = ref(null)
const ovInput = ref(null)

const refSrc = ref('')
const refSize = ref({ w: 1280, h: 720 })
const ovSrc = ref('')
const ovName = ref('')

const zoom = ref(100)
const opacity = ref(65)
const posX = ref(0)
const posY = ref(0)
const showGrid = ref(true)

let refImg = null
let ovImg = null

const ratio = computed(() => (refSize.value.w || 16) / (refSize.value.h || 9))
const status = computed(() => {
  if (!refSrc.value && !ovSrc.value) return '先放底图与覆盖图'
  if (!refSrc.value) return '缺底图'
  if (!ovSrc.value) return '缺覆盖图'
  const z = Math.max(0.05, zoom.value / 100)
  return `预计导出 ${Math.round(refSize.value.w / z)} × ${Math.round(refSize.value.h / z)} px`
})

/* ------------------------------------------------------------------ 素材 */

function loadImg(src) {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

function readFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(new Error('读取失败'))
    reader.readAsDataURL(file)
  })
}

async function useRef(src) {
  const img = await loadImg(src)
  if (!img) return false
  refImg = img
  refSrc.value = src
  refSize.value = { w: img.naturalWidth, h: img.naturalHeight }
  render()
  return true
}

async function onPickRef(e) {
  const file = e.target.files?.[0]
  e.target.value = ''
  if (!file) return
  try {
    if (!(await useRef(await readFile(file)))) ElMessage.error('这张图读不出来')
  } catch (err) {
    ElMessage.error(err.message)
  }
}

async function onPickOverlay(e) {
  const file = e.target.files?.[0]
  e.target.value = ''
  if (!file) return
  try {
    const src = await readFile(file)
    const img = await loadImg(src)
    if (!img) {
      ElMessage.error('这张图读不出来')
      return
    }
    ovImg = img
    ovSrc.value = src
    ovName.value = file.name.replace(/\.[^.]+$/, '')
    posX.value = 0
    posY.value = 0
    zoom.value = 100
    render()
  } catch (err) {
    ElMessage.error(err.message)
  }
}

function clearRef() {
  refImg = null
  refSrc.value = ''
  refSize.value = { w: 1280, h: 720 }
  render()
}

function clearOverlay() {
  ovImg = null
  ovSrc.value = ''
  ovName.value = ''
  render()
}

/* ------------------------------------------------------------------ 画 */

let raf = 0
function render() {
  if (raf) return
  raf = requestAnimationFrame(() => {
    raf = 0
    draw()
  })
}

function draw() {
  const el = cv.value
  if (!el) return
  const w = refImg ? refImg.naturalWidth : 1280
  const h = refImg ? refImg.naturalHeight : 720
  if (el.width !== w) el.width = w
  if (el.height !== h) el.height = h

  const ctx = el.getContext('2d')
  ctx.clearRect(0, 0, w, h)
  if (refImg) {
    ctx.drawImage(refImg, 0, 0)
  } else {
    ctx.fillStyle = '#1c1c22'
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = '#999'
    ctx.font = '20px sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText('还没有底图', w / 2, h / 2)
  }

  if (ovImg) {
    const z = Math.max(0.05, zoom.value / 100)
    const dw = ovImg.naturalWidth * z
    const dh = ovImg.naturalHeight * z
    ctx.save()
    ctx.globalAlpha = opacity.value / 100
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(ovImg, w / 2 + posX.value - dw / 2, h / 2 + posY.value - dh / 2, dw, dh)
    ctx.restore()
  }

  if (showGrid.value && refImg) {
    ctx.save()
    ctx.strokeStyle = 'rgba(10,132,255,.7)'
    ctx.lineWidth = 1
    for (let i = 1; i <= 3; i++) {
      ctx.beginPath()
      ctx.moveTo((w * i) / 4, 0)
      ctx.lineTo((w * i) / 4, h)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(0, (h * i) / 4)
      ctx.lineTo(w, (h * i) / 4)
      ctx.stroke()
    }
    ctx.restore()
  }
}

watch([zoom, opacity, posX, posY, showGrid], render)

/* ------------------------------------------------------------------ 拖动 / 双指缩放 */

const pointers = new Map()
let pinchDist = 0
let pinchZoom = 1
let anchor = null

const dist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
const mid = (a, b) => ({ clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 })

function onDown(e) {
  if (!ovImg) return
  pointers.set(e.pointerId, e)
  cv.value.setPointerCapture(e.pointerId)

  const r = cv.value.getBoundingClientRect()
  const sX = cv.value.width / r.width
  const sY = cv.value.height / r.height

  if (pointers.size === 1) {
    anchor = { x: posX.value, y: posY.value, px: e.clientX, py: e.clientY, sX, sY }
  } else if (pointers.size === 2) {
    const pts = [...pointers.values()]
    pinchDist = dist(pts[0], pts[1])
    pinchZoom = zoom.value
    const m = mid(pts[0], pts[1])
    anchor = { x: posX.value, y: posY.value, px: m.clientX, py: m.clientY, sX, sY }
  }
}

function onMove(e) {
  if (!pointers.has(e.pointerId)) return
  pointers.set(e.pointerId, e)

  if (pointers.size === 1 && anchor) {
    posX.value = Math.round(anchor.x + (e.clientX - anchor.px) * anchor.sX)
    posY.value = Math.round(anchor.y + (e.clientY - anchor.py) * anchor.sY)
  } else if (pointers.size === 2 && anchor && pinchDist > 0) {
    const pts = [...pointers.values()]
    const k = dist(pts[0], pts[1]) / pinchDist
    zoom.value = Math.min(300, Math.max(5, Math.round(pinchZoom * k)))
    const m = mid(pts[0], pts[1])
    posX.value = Math.round(anchor.x + (m.clientX - anchor.px) * anchor.sX)
    posY.value = Math.round(anchor.y + (m.clientY - anchor.py) * anchor.sY)
  }
}

function onUp(e) {
  pointers.delete(e.pointerId)
  if (pointers.size === 0) {
    anchor = null
    pinchDist = 0
  }
}

/* ------------------------------------------------------------------ 导出 */

async function exportPng() {
  if (!refImg || !ovImg) {
    ElMessage.error('底图和覆盖图都要有')
    return
  }
  const z = Math.max(0.05, zoom.value / 100)
  const outW = Math.round(refImg.naturalWidth / z)
  const outH = Math.round(refImg.naturalHeight / z)

  const off = document.createElement('canvas')
  off.width = outW
  off.height = outH
  const ctx = off.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  const k = 1 / z
  ctx.drawImage(
    ovImg,
    outW / 2 + posX.value * k - ovImg.naturalWidth / 2,
    outH / 2 + posY.value * k - ovImg.naturalHeight / 2,
    ovImg.naturalWidth,
    ovImg.naturalHeight,
  )

  const blob = await new Promise((resolve) => off.toBlob(resolve, 'image/png'))
  if (!blob) {
    ElMessage.error('导出失败')
    return
  }
  const p = (n) => String(n).padStart(2, '0')
  const d = new Date()
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`
  const base = (ovName.value || '立绘裁切').replace(/[\\/:*?"<>|]/g, '_')
  download(blob, `${base}_${stamp}.png`)
  ElMessage.success(`导出成功（${outW} × ${outH}）`)
}

/* ------------------------------------------------------------------ 启动 */

function reset() {
  posX.value = 0
  posY.value = 0
  zoom.value = 100
  opacity.value = 65
  render()
}

onMounted(async () => {
  const url = `${import.meta.env.BASE_URL}${DEFAULT_REF}`
  const meta = await loadImageMeta(url)
  if (!meta) {
    ElMessage.info('默认底图没读到，先自己传一张')
    return
  }
  await useRef(url)
  render()
})
</script>

<template>
  <div class="relative grid h-full min-h-0 grid-cols-1 grid-rows-[auto_minmax(0,1fr)]">
    <div class="grid grid-cols-1 border-b border-line bg-canvas p-3">
      <PreviewFrame :ratio="ratio">
        <canvas
          ref="cv"
          class="block size-full touch-none"
          @pointerdown="onDown"
          @pointermove="onMove"
          @pointerup="onUp"
          @pointercancel="onUp"
        />

        <template #toolbar>
          <el-button type="danger" plain circle aria-label="重置" title="重置" @click.stop="reset">
            <el-icon><Delete /></el-icon>
          </el-button>
        </template>
      </PreviewFrame>
    </div>

    <main class="grid min-h-0 grid-cols-1 content-start gap-4 overflow-y-auto p-3 pb-24">
      <section class="grid grid-cols-1 gap-2">
        <el-text tag="h2" size="small" class="ah-text-muted px-1 font-medium">素材</el-text>
        <el-card shadow="never">
          <div class="grid grid-cols-1 gap-3">
            <div class="flex min-h-9 items-center gap-3">
              <button
                type="button"
                class="grid aspect-video w-14 shrink-0 place-items-center overflow-hidden rounded-ctl border bg-thumb focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                :class="refSrc ? 'border-line' : 'border-dashed border-line-2'"
                aria-label="上传底图"
                @click="refInput?.click()"
              >
                <img v-if="refSrc" :src="refSrc" alt="" class="size-full object-cover" />
              </button>
              <el-text size="small" class="min-w-0 flex-1 truncate" :class="refSrc ? 'ah-text-ink' : 'ah-text-muted'">
                {{ refSrc ? `底图 ${refSize.w} × ${refSize.h}（点左侧小图更换）` : '点左侧小图传底图' }}
              </el-text>
              <el-button v-if="refSrc" link type="danger" size="small" @click="clearRef">清掉</el-button>
              <input ref="refInput" type="file" accept="image/*" class="sr-only" tabindex="-1" aria-hidden="true" @change="onPickRef" />
            </div>

            <div class="flex min-h-9 items-center gap-3">
              <button
                type="button"
                class="grid aspect-video w-14 shrink-0 place-items-center overflow-hidden rounded-ctl border bg-thumb focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                :class="ovSrc ? 'border-line' : 'border-dashed border-line-2'"
                aria-label="上传覆盖图"
                @click="ovInput?.click()"
              >
                <img v-if="ovSrc" :src="ovSrc" alt="" class="size-full object-cover" />
              </button>
              <el-text size="small" class="min-w-0 flex-1 truncate" :class="ovSrc ? 'ah-text-ink' : 'ah-text-muted'">
                {{ ovSrc ? `覆盖图：${ovName || '已载入'}` : '点左侧小图传要裁的立绘' }}
              </el-text>
              <el-button v-if="ovSrc" link type="danger" size="small" @click="clearOverlay">清掉</el-button>
              <input ref="ovInput" type="file" accept="image/*" class="sr-only" tabindex="-1" aria-hidden="true" @change="onPickOverlay" />
            </div>
          </div>
        </el-card>
      </section>

      <section class="grid grid-cols-1 gap-2">
        <el-text tag="h2" size="small" class="ah-text-muted px-1 font-medium">覆盖图位置</el-text>
        <el-card shadow="never">
          <div class="grid grid-cols-1 gap-3">
            <div class="grid grid-cols-[4.5rem_minmax(0,1fr)_88px_auto] items-center gap-2">
              <el-text size="small" class="text-body">缩放</el-text>
              <el-slider v-model="zoom" :min="5" :max="300" :step="1" :show-tooltip="false" />
              <el-input-number v-model="zoom" size="small" :min="5" :max="300" :controls-position="right" />
              <el-text size="small" class="ah-text-muted">%</el-text>
            </div>

            <div class="grid grid-cols-[4.5rem_minmax(0,1fr)_88px_auto] items-center gap-2">
              <el-text size="small" class="text-body">透明度</el-text>
              <el-slider v-model="opacity" :min="0" :max="100" :step="5" :show-tooltip="false" />
              <el-input-number v-model="opacity" size="small" :min="0" :max="100" :controls-position="right" />
              <el-text size="small" class="ah-text-muted">%</el-text>
            </div>

            <div class="grid grid-cols-[4.5rem_minmax(0,1fr)_88px_auto] items-center gap-2">
              <el-text size="small" class="text-body">X 偏移</el-text>
              <el-slider v-model="posX" :min="-2000" :max="2000" :step="1" :show-tooltip="false" />
              <el-input-number v-model="posX" size="small" :min="-2000" :max="2000" :controls-position="right" />
              <el-text size="small" class="ah-text-muted">px</el-text>
            </div>

            <div class="grid grid-cols-[4.5rem_minmax(0,1fr)_88px_auto] items-center gap-2">
              <el-text size="small" class="text-body">Y 偏移</el-text>
              <el-slider v-model="posY" :min="-2000" :max="2000" :step="1" :show-tooltip="false" />
              <el-input-number v-model="posY" size="small" :min="-2000" :max="2000" :controls-position="right" />
              <el-text size="small" class="ah-text-muted">px</el-text>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <el-button size="small" @click="showGrid = !showGrid">
                <template #icon><el-icon><Grid /></el-icon></template>
                {{ showGrid ? '隐藏辅助网格' : '显示辅助网格' }}
              </el-button>
              <el-button size="small" @click="reset">
                <template #icon><el-icon><Aim /></el-icon></template>
                完全居中
              </el-button>
              <el-text size="small" class="ah-text-muted">{{ status }}</el-text>
            </div>
          </div>
        </el-card>
      </section>
    </main>

    <DockCta :disabled="!refSrc || !ovSrc" @click="exportPng">导出裁切透明 PNG</DockCta>
  </div>
</template>
