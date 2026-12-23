<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import {
  ArrowLeft,
  ArrowRight,
  Delete,
  Document,
  Download,
  Plus,
  Refresh,
  Search,
  Upload,
} from '@element-plus/icons-vue'
import { ElMessageBox } from 'element-plus'
import SyncReport from '../components/SyncReport.vue'
import { useImageDict } from '../composables/useImageDict.js'
import { numWidth } from '../lib/numBox.js'

/* 图片字典编辑器 · 界面（全量走 Element Plus）
 * -------------------------------------------------------------------------
 * 域逻辑全在 useImageDict.js，这里只管长得怎么样。
 *
 * 【顶部只留一个「新增」入口】
 *   弹窗里一个输入框干两件事：填中文名 → 去源里查；粘链接 / 代号 →
 *   一行一个批量解析。四个分类都吃这一套。
 *
 * 【补齐不用人工踢】
 *   选中一行会自动补它缺的（名片最常见）；地址框停手 700ms 自动落；
 *   名字框失焦时补；同步末尾会把源里没有的角色也再试一次。
 *
 * 【地址框显示的就是这一格现在的值】
 *   框里的内容 = 手填的地址优先，否则按代号拼出的源地址（刷新后照样在），
 *   缩略图永远跟着「已保存的值」走，不跟正在输入的草稿走 ——
 *   所以打字过程中图不会闪、也不会因为你还没改完就变。
 *   提交后如果代号变了（头像换代号 = 换身份），选中会跟着挪，不会弹回列表。
 *
 * 【槽位的「用备用源」勾】
 *   主源（lunaris）图不对时勾上，或把备用源那一组的链接粘一遍（会自动勾上）。
 *   立绘没有源规则，所以没有这个勾。
 *
 * 【角色页签：宽屏双栏 / 窄屏全屏子页】纯 CSS 断点，不用 JS 读宽度。
 * 【EP 的无对应物】列表行本身仍是原生 <button>（EP 没有「可选中行」），
 *   星级底纹、槽位缩略图是自造样式；其余（输入框 / 按钮 / 分段菜单 / 标签 /
 *   空态 / 弹窗 / 消息）全部 EP 默认。 */

const {
  loading,
  tab,
  search,
  dirty,
  filter,
  log,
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
  slotSrc,
  starStyle,
  setOrder,
  setName,
  setStar,
  setSub,
  setTitle,
  moveRow,
  canMove,
  slotsOf,
  isSeq,
  orderDigits,
  addCandidates,
  pickAddCandidate,
  removeRow,
  clearTab,
  select,
  reselect,
  applyUrl,
  clearSlot,
  hydrate,
  hasAlt,
  slotAlt,
  setSlotAlt,
  addFromInput,
  init,
  loadDict,
  syncFromAmber,
  check,
  checking,
  runCheck,
  CHECK_LABEL,
  applyConflicts,
  exportDict,
  identOf,
  LABELS,
  FILTERS,
} = useImageDict()

const TABS = [
  { value: 'characters', label: '角色' },
  { value: 'artifacts', label: '圣遗物' },
  { value: 'weapons', label: '武器' },
  { value: 'monsters', label: '怪物' },
  { value: 'weekly', label: '周刷 Boss' },
]
const SLOT_LABEL = { '': '头像', card: '名片', art: '立绘', bg: '背景' }
/* 同步冲突弹窗的字段名：角色会拿 name / key / card / star 来问 */
const FIELD_LABEL = { name: '中文名', key: '头像代号', card: '名片代号', star: '星级' }
/* 地址框的提示按槽位给：立绘 / 背景都没有源可拼，只能粘仓库里的路径（背景连代号都没有） */
const SLOT_HINT = {
  '': '粘链接，或直接填代号',
  card: '粘链接，或直接填代号',
  art: '粘立绘链接，或仓库里的路径',
  bg: '粘仓库里的路径，如 images/gi/backgrounds/xxx.webp',
}

const reportOpen = ref(false)
/* 缩略图加载失败：同一个地址带 ?t= 重试一次，绕过浏览器里缓存的坏响应
   （VPN / 代理的拦截页可能被按图源长缓存保存）。每个地址只重试一次。 */
const imgRetry = reactive({})
function thumbSrc(src) {
  if (!src || /^(data|blob):/i.test(src)) return src
  const t = imgRetry[src]
  return t ? `${src}${src.includes('?') ? '&' : '?'}t=${t}` : src
}
function retryThumb(src) {
  if (!src || /^(data|blob):/i.test(src) || imgRetry[src]) return
  imgRetry[src] = Date.now()
}
/* 图源自检默认收起：点开才跑检测，关日志时复位。
   以前一打开日志就自动探测（3 个源 + 每个页签 4 条 × 槽位），一屏全是结果。 */
const checkOpen = ref(false)
/* 收起时只显示一句短状态 —— 把整整一句结论塞进标题，会把弹窗撑破 */
const checkHint = computed(() => {
  if (checking.value) return '检测中…'
  if (!check.value) return '点开才检测'
  const bad = check.value.sample.filter((r) => r.state !== 'ok').length
  if (bad) return `检测完成 · ${bad} 条取样失败`
  if (check.value.noSrc.length) return `检测完成 · ${check.value.noSrc.length} 格地址为空`
  return '检测完成 · 没发现问题'
})
function toggleCheck() {
  checkOpen.value = !checkOpen.value
}
watch(checkOpen, (v) => {
  if (v && !check.value && !checking.value) runCheck()
})
watch(reportOpen, (v) => {
  if (!v) checkOpen.value = false
})
const addOpen = ref(false)
const addText = ref('')
const syncing = ref(false)
const fetching = ref(false)

/* 冲突弹窗：勾选 = 用源里的代号，不勾 = 保留我手填的 */
const conflictOpen = ref(false)
const conflicts = ref([])
const useSource = ref([])

const isCharTab = computed(() => tab.value === 'characters')

/* 地址框的草稿：只对「当前选中的那条 + 那个槽位」有效，切行 / 切换页签自动作废 */
const draft = ref({ key: '', value: '' })

watch(tab, () => {
  search.value = ''
  filter.value = 'all'
  clearActive()
  draft.value = { key: '', value: '' }
})

const hasData = computed(() => sorted.value.length > 0)
const emptyTitle = computed(() => (hasData.value ? '没有找到匹配的条目' : '当前分类还没有条目'))
const emptyHint = computed(() => (hasData.value ? '试试其他关键词或换个筛选' : '点上面「新增」开始'))

const filterOptions = computed(() =>
  FILTERS.map((f) => ({ value: f.value, label: `${f.label} ${counts.value[f.value] ?? 0}` })),
)

/* 详情栏的槽位列由「这个分类有哪几格」推出来（`slotsOf` 说了算）：
   角色 头像 / 名片 / 立绘，武器 头像 / 立绘，周刷 Boss 头像 / 立绘 / 背景，
   怪物 头像 / 背景，圣遗物只有头像 */
const SLOT_META = computed(() => slotsOf(tab.value).map((slot) => ({ slot, title: SLOT_LABEL[slot] })))

/* 地址框：有草稿（正在打字）就显示草稿，否则显示这一格已保存的地址 ——
   slotSrc 是「按已保存的值算出来的真实地址」，所以刷新后框里照样有东西。 */
function textOf(slot) {
  const k = `${activeKey.value}|${slot}`
  if (draft.value.key === k) return draft.value.value
  return slotSrc(tab.value, activeRow.value, slot).src || ''
}

let urlTimer = 0
function onUrlInput(slot, value) {
  draft.value = { key: `${activeKey.value}|${slot}`, value }
  clearTimeout(urlTimer)
  urlTimer = setTimeout(() => commitUrl(activeRow.value, slot), 700)
}

/* 落一个地址：草稿 → 数据，然后（角色）顺手补齐缺的字段。
   提交完把草稿清掉，框里回落到「已保存的值」，所以不会变成一个空框。 */
async function commitUrl(row, slot) {
  clearTimeout(urlTimer)
  const k = `${activeKey.value}|${slot}`
  const typing = draft.value.key === k
  const value = typing ? draft.value.value : ''
  draft.value = { key: '', value: '' }
  if (!row || !typing) return
  /* 清空输入框不算删数据（要删请用右边那个「清空」或框里的 ×），
     否则手一滑整格就没了 */
  if (!value.trim()) return

  const code = applyUrl(row, slot, value)
  reselect(row)
  if (!code) return
  /* 只给角色反查补齐：怪物同一个代号常被好几条共用，反查会带回别的条目的名字 */
  if (tab.value === 'characters' && needFill(row)) {
    await hydrate(row, slot)
    reselect(row)
  }
}

function onSelect(row) {
  draft.value = { key: '', value: '' }
  select(row)
}

/* 改完名字：这条还缺什么就顺手从源补上 */
async function commitName(row) {
  setName(row, row.name)
  reselect(row)
  if (tab.value === 'characters' && needFill(row)) {
    await hydrate(row, 'name')
    reselect(row)
  }
}

async function onSync() {
  syncing.value = true
  try {
    const res = await syncFromAmber()
    if (!res) return
    if (res.conflicts.length) {
      conflicts.value = res.conflicts
      useSource.value = res.conflicts.map(() => false)
      conflictOpen.value = true
    } else {
      reportOpen.value = true
    }
  } finally {
    syncing.value = false
  }
}

function confirmConflicts() {
  const picked = conflicts.value.filter((_, i) => useSource.value[i])
  conflictOpen.value = false
  applyConflicts(picked)
  conflicts.value = []
}

function openAdd() {
  addText.value = ''
  addCandidates.value = []
  addOpen.value = true
}

async function onAdd() {
  const text = addText.value
  addText.value = ''
  const ok = await addFromInput(text)
  if (ok) addOpen.value = false
}

/* 候选里挑一条：建行 + 关弹窗 */
function onPickCandidate(item) {
  pickAddCandidate(item)
  addOpen.value = false
}

async function onLoad() {
  fetching.value = true
  try {
    await loadDict()
  } finally {
    fetching.value = false
  }
}

/* 清空当前分类：EP 的确认框（原来是自造 Modal + confirmOpen） */
async function askClear() {
  try {
    await ElMessageBox.confirm(
      `确定清空「${LABELS[tab.value]}」的源条目吗？手填的会保留，这一步无法撤销。`,
      '清空当前分类',
      {
        type: 'warning',
        confirmButtonText: '清空',
        cancelButtonText: '取消',
        confirmButtonClass: 'el-button--danger',
      },
    )
    clearTab()
  } catch {
    /* 点了取消：什么都不做 */
  }
}

onMounted(init)
</script>

<template>
  <div class="grid h-full grid-cols-1 grid-rows-[auto_minmax(0,1fr)_auto]">
    <!-- ---------------- 头部 ---------------- -->
    <header class="grid shrink-0 grid-cols-1 gap-2 border-b border-line bg-canvas p-3">
      <el-input v-model="search" placeholder="搜索名字或代号" aria-label="搜索名字或代号" clearable>
        <template #prefix>
          <el-icon><Search /></el-icon>
        </template>
      </el-input>

      <!-- 五个页签（角色的）不再等宽铺满：「周刷 Boss」五个字等宽会被截成「周刷 …」，
           这里让每格按自己的字宽排，窄屏放不下就横向滑 -->
      <div class="-mx-1 overflow-x-auto px-1">
        <el-segmented v-model="tab" :options="TABS" class="min-w-max" />
      </div>

      <el-segmented v-if="isCharTab" v-model="filter" :options="filterOptions" block />

      <div class="grid grid-cols-6 gap-2">
        <el-button type="primary" class="col-span-3" :loading="syncing" @click="onSync">
          <template #icon><el-icon><Refresh /></el-icon></template>
          从源匹配
        </el-button>

        <el-button class="col-span-3" :disabled="syncing" @click="openAdd">
          <template #icon><el-icon><Plus /></el-icon></template>
          新增
        </el-button>

        <el-button class="col-span-2" @click="reportOpen = true">
          <template #icon><el-icon><Document /></el-icon></template>
          日志
        </el-button>

        <el-button class="col-span-2" :loading="fetching" @click="onLoad">
          <template #icon><el-icon><Upload /></el-icon></template>
          载入
        </el-button>

        <el-button class="col-span-2" :type="dirty ? 'danger' : 'default'" @click="exportDict">
          <template #icon><el-icon><Download /></el-icon></template>
          {{ dirty ? '未导出' : '导出' }}
        </el-button>
      </div>
    </header>

    <!-- ---------------- 主体 ---------------- -->
    <!-- 四个页签共用一套「左边列表 + 右边详情」：点左边一行，在右边编辑 -->
    <main class="grid min-h-0 grid-cols-1 overflow-hidden overscroll-contain md:grid-cols-[15rem_minmax(0,1fr)]">
      <!-- 列表栏 -->
      <div
        v-loading="loading"
        class="grid min-h-0 grid-cols-1 content-start gap-2 overflow-y-auto p-3"
        :class="activeRow ? 'hidden md:grid' : ''"
      >
        <el-empty v-if="!loading && !filtered.length">
          <template #description>
            <div class="grid grid-cols-1 gap-1">
              <el-text size="small" class="text-body">{{ emptyTitle }}</el-text>
              <el-text size="small" class="ah-text-muted">{{ emptyHint }}</el-text>
            </div>
          </template>
        </el-empty>

        <button
          v-for="row in filtered"
          :key="identOf(tab, row)"
          type="button"
          class="flex w-full min-w-0 items-center gap-2 rounded-panel border p-2 text-left"
          :class="
            row === activeRow
              ? 'border-line-2 bg-surface-2'
              : 'border-line bg-surface hover:bg-hover'
          "
          @click="onSelect(row)"
        >
          <span class="thumb grid size-9 shrink-0 place-items-center rounded-ctl" :style="starStyle(row)">
            <el-image
              v-if="slotSrc(tab, row, '').src"
              :src="thumbSrc(slotSrc(tab, row, '').src)"
              fit="contain"
              class="size-full"
              :preview-src-list="[thumbSrc(slotSrc(tab, row, '').src)]"
              :preview-teleported="true"
              hide-on-click-modal
              @error="retryThumb(slotSrc(tab, row, '').src)"
              @click.stop
            >
              <template #error>
                <span class="grid size-full place-items-center text-[10px] text-faint">无图</span>
              </template>
            </el-image>
          </span>

          <span class="grid min-w-0 flex-1 grid-cols-1 gap-0.5">
            <el-text size="small" truncated class="text-ink">{{ row.name || row.key }}</el-text>
            <span class="flex flex-wrap items-center gap-1">
              <el-text size="small" class="ah-text-muted">No.{{ row.order || 0 }}</el-text>
              <el-text v-if="row.star" size="small" class="text-gold">{{ row.star }}★</el-text>
              <el-text
                v-if="(tab === 'monsters' || tab === 'weekly') && row.sub"
                size="small"
                truncated
                class="ah-text-muted"
              >
                {{ row.sub }}
              </el-text>
              <el-tag v-else-if="tab === 'monsters' || tab === 'weekly'" size="small" type="info" effect="plain">
                缺副名称
              </el-tag>
              <el-tag v-if="slotAlt(row, '')" size="small" type="warning" effect="plain">备用源</el-tag>
              <el-tag v-if="isCharTab && missingCard(row)" size="small" type="info" effect="plain">
                缺名片
              </el-tag>
              <el-tag v-if="isCharTab && missingArt(row)" size="small" type="info" effect="plain">
                缺立绘
              </el-tag>
            </span>
          </span>
        </button>
      </div>

      <!-- 详情栏：四个页签共用 -->
      <div
        class="grid min-h-0 grid-cols-1 content-start gap-3 overflow-y-auto p-3"
        :class="activeRow ? '' : 'hidden md:grid'"
      >
        <template v-if="activeRow">
          <div class="flex min-w-0 items-center gap-2">
            <el-button class="md:hidden" size="small" @click="clearActive">
              <template #icon><el-icon><ArrowLeft /></el-icon></template>
              返回
            </el-button>
            <el-text size="small" truncated class="min-w-0 flex-1 ah-text-muted">
              字典键：{{ identOf(tab, activeRow) || '（空）' }}
              <template v-if="activeRow.key && activeRow.key !== identOf(tab, activeRow)">
                · 代号：{{ activeRow.key }}
              </template>
            </el-text>
          </div>

          <div class="grid grid-cols-1 gap-2 rounded-panel border border-line bg-surface p-3">
            <div class="flex min-w-0 items-center gap-2">
              <!-- 编号：四类同一个控件，手填数字；宽度按当前分类的最大位数算。
                   怪物填的是「第几位」—— 改完后面的行依次让位 -->
              <el-input-number
                :model-value="activeRow.order || 0"
                :min="isSeq(tab) ? 1 : 0"
                size="small"
                controls-position="right"
                class="num-box"
                :style="{ width: numWidth(0, 10 ** orderDigits - 1) }"
                aria-label="编号"
                @change="setOrder(activeRow, $event)"
              />
              <el-input
                :model-value="activeRow.name"
                class="min-w-0 flex-1"
                size="small"
                placeholder="中文名"
                aria-label="中文名"
                @input="activeRow.name = $event"
                @blur="commitName(activeRow)"
              />
            </div>

            <div v-if="isSeq(tab)" class="flex min-w-0 items-center gap-2">
              <el-button size="small" :disabled="!canMove(activeRow, -1)" @click="moveRow(activeRow, -1)">
                上移
              </el-button>
              <el-button size="small" :disabled="!canMove(activeRow, 1)" @click="moveRow(activeRow, 1)">
                下移
              </el-button>
              <el-text size="small" truncated class="min-w-0 flex-1 ah-text-muted">
                编号 = 第几位，改完后面的依次让位
              </el-text>
            </div>

            <!-- 主标题：周刷 Boss 封面的大标题（两行文案），源里没有，只认手填 -->
            <div v-if="tab === 'weekly'" class="grid gap-1">
              <el-text size="small" class="ah-text-muted">主标题（周刷 Boss 封面）</el-text>
              <el-input
                :model-value="activeRow.title || ''"
                type="textarea"
                :rows="2"
                placeholder="两行用回车分开，如：风魔龙 / 特瓦林"
                aria-label="主标题"
                @input="setTitle(activeRow, $event)"
              />
            </div>

            <!-- 副名称：Boss 封面的第二行。源里没有这一列，只认手填 -->
            <div v-if="tab === 'monsters' || tab === 'weekly'" class="grid gap-1">
              <el-text size="small" class="ah-text-muted">副名称（Boss 封面第二行）</el-text>
              <el-input
                :model-value="activeRow.sub || ''"
                size="small"
                placeholder="如：创造之光的余晖"
                aria-label="副名称"
                @input="setSub(activeRow, $event)"
              />
            </div>

            <div v-if="tab !== 'monsters' && tab !== 'weekly'" class="flex min-w-0 items-center gap-2">
              <el-text size="small" class="ah-text-muted shrink-0">星级</el-text>
              <el-input-number
                :model-value="activeRow.star ?? 5"
                :min="1"
                :max="5"
                size="small"
                controls-position="right"
                class="num-box"
                :style="{ width: numWidth(1, 5) }"
                aria-label="星级"
                @change="setStar(activeRow, $event)"
              />
              <el-text size="small" class="ah-text-muted shrink-0">★</el-text>
            </div>
          </div>

          <!-- 三个槽位 -->
          <div
            v-for="meta in SLOT_META"
            :key="meta.slot || 'avatar'"
            class="grid grid-cols-1 gap-2 rounded-panel border border-line bg-surface p-3"
          >
            <div class="flex min-w-0 items-center gap-2">
              <el-text class="min-w-0 flex-1 font-medium text-ink">{{ meta.title }}</el-text>

              <el-checkbox
                v-if="hasAlt(tab, meta.slot)"
                :model-value="slotAlt(activeRow, meta.slot)"
                size="small"
                @change="setSlotAlt(activeRow, meta.slot, $event)"
              >
                用备用源
              </el-checkbox>
            </div>

            <div class="flex min-w-0 items-start gap-2">
              <span
                class="thumb grid shrink-0 place-items-center rounded-ctl border border-line-2"
                :class="meta.slot ? 'aspect-video w-28' : 'size-12'"
                :style="meta.slot ? {} : starStyle(activeRow)"
              >
                <el-image
                  v-if="slotSrc(tab, activeRow, meta.slot).src"
                  :src="thumbSrc(slotSrc(tab, activeRow, meta.slot).src)"
                  :fit="meta.slot ? 'cover' : 'contain'"
                  class="size-full"
                  :preview-src-list="[thumbSrc(slotSrc(tab, activeRow, meta.slot).src)]"
                  :preview-teleported="true"
                  hide-on-click-modal
                  @error="retryThumb(slotSrc(tab, activeRow, meta.slot).src)"
                >
                  <template #error>
                    <span class="grid size-full place-items-center text-[10px] text-faint">无图</span>
                  </template>
                </el-image>
              </span>

              <div class="grid min-w-0 flex-1 grid-cols-1 gap-1">
                <el-input
                  :model-value="textOf(meta.slot)"
                  type="url"
                  size="small"
                  clearable
                  :placeholder="SLOT_HINT[meta.slot] || '粘链接，或直接填代号'"
                  :aria-label="`${meta.title} 地址`"
                  @input="onUrlInput(meta.slot, $event)"
                  @change="commitUrl(activeRow, meta.slot)"
                  @clear="clearSlot(activeRow, meta.slot)"
                />

                <div class="flex min-w-0 flex-wrap items-center gap-2">
                  <el-text
                    size="small"
                    class="min-w-0 ah-text-muted"
                    :class="meta.slot ? 'break-all' : 'truncated'"
                  >
                    {{
                      meta.slot
                        ? activeRow[meta.slot]?.key ||
                          activeRow[meta.slot]?.file ||
                          activeRow[meta.slot]?.url ||
                          '未设置'
                        : activeRow.key || activeRow.file || '未设置'
                    }}
                  </el-text>
                  <el-button
                    v-if="meta.slot ? activeRow[meta.slot] : activeRow.url || activeRow.alt"
                    link
                    type="danger"
                    size="small"
                    @click="clearSlot(activeRow, meta.slot)"
                  >
                    清空
                  </el-button>
                </div>
              </div>
            </div>
          </div>

          <div class="flex justify-end">
            <el-button type="danger" plain size="small" @click="removeRow(activeRow)">
              <template #icon><el-icon><Delete /></el-icon></template>
              删除这条
            </el-button>
          </div>
        </template>

        <el-empty v-else description="左边选一条" />
      </div>
    </main>

    <!-- ---------------- 底部 ---------------- -->
    <footer class="flex shrink-0 items-center gap-3 border-t border-line bg-canvas px-3 py-2">
      <el-text size="small" truncated class="min-w-0 flex-1 ah-text-muted">{{ infoText }}</el-text>
      <el-button type="danger" plain size="small" :disabled="!sorted.length" @click="askClear">
        <template #icon><el-icon><Delete /></el-icon></template>
        清空
      </el-button>
    </footer>

    <!-- ---------------- 弹窗与浮层 ---------------- -->
    <el-dialog v-model="addOpen" title="新增条目" width="92%" align-center>
      <div class="grid grid-cols-1 gap-2">
        <el-input
          v-model="addText"
          type="textarea"
          :rows="5"
          placeholder="枫原万叶&#10;https://api.lunaris.moe/data/assets/avataricon/UI_AvatarIcon_Anastasya.webp&#10;Anastasya&#10;也可以填 ID（如 26310601）或代号（如 Chimera_OwlPangolin_02）"
        />

        <!-- 同代号命中多条（一张图被好几条共用）→ 界面挑一条 -->
        <div v-if="addCandidates.length" class="grid grid-cols-1 gap-2 border-t border-line pt-2">
          <el-text size="small" class="ah-text-muted">
            这个代号在源里有 {{ addCandidates.length }} 条，选一条：
          </el-text>
          <div class="flex flex-wrap gap-1">
            <el-button
              v-for="(c, i) in addCandidates"
              :key="i"
              size="small"
              @click="onPickCandidate(c)"
            >
              {{ c.name }}
            </el-button>
          </div>
        </div>
      </div>

      <template #footer>
        <div class="flex justify-end gap-2">
          <el-button @click="addOpen = false">取消</el-button>
          <el-button type="primary" @click="onAdd">加入</el-button>
        </div>
      </template>
    </el-dialog>

    <el-dialog v-model="conflictOpen" title="有和源不一样的地方" width="92%" align-center>
      <div class="grid grid-cols-1 gap-2">
        <el-text size="small" class="ah-text-muted">
          共 {{ conflicts.length }} 项。勾选 = 用源里的值，不勾 = 保留你的；序号不会动。
        </el-text>

        <div
          v-for="(c, i) in conflicts"
          :key="`${c.rowKey}-${c.slot}`"
          class="flex min-w-0 items-start gap-2 rounded-ctl border border-line-2 p-2"
        >
          <el-checkbox v-model="useSource[i]" />
          <span class="grid min-w-0 flex-1 grid-cols-1 gap-0.5">
            <el-text size="small" class="text-ink">{{ c.name || c.rowKey }} · {{ FIELD_LABEL[c.field] || SLOT_LABEL[c.slot] }}</el-text>
            <el-text size="small" truncated class="ah-text-muted">我的：{{ c.mine }}</el-text>
            <el-text size="small" truncated class="ah-text-muted">源的：{{ c.theirs }}</el-text>
          </span>
        </div>
      </div>

      <template #footer>
        <div class="flex justify-end gap-2">
          <el-button @click="conflictOpen = false">取消</el-button>
          <el-button type="primary" @click="confirmConflicts">应用选择</el-button>
        </div>
      </template>
    </el-dialog>

    <SyncReport v-model="reportOpen" :log="log">
      <!-- 图源自检：默认收起，点开才跑；数据坏 / 代号错 / 取不到，三种「无图」各打一枪 -->
      <template #check>
        <section class="min-w-0 overflow-hidden rounded-panel border border-line bg-surface">
          <button
            type="button"
            class="flex w-full min-w-0 items-center gap-2 px-3 py-2.5 text-left"
            :aria-expanded="checkOpen"
            @click="toggleCheck"
          >
            <el-icon
              class="shrink-0 text-muted transition-transform"
              :class="checkOpen ? 'rotate-90' : ''"
            >
              <ArrowRight />
            </el-icon>
            <span class="shrink-0 text-xs font-medium text-ink">图源自检</span>
            <span class="min-w-0 flex-1 truncate text-xs text-muted">{{ checkHint }}</span>
          </button>

          <div v-if="checkOpen" class="grid min-w-0 grid-cols-1 gap-3 border-t border-line px-3 py-3">
            <p v-if="check" class="min-w-0 break-words text-xs leading-relaxed text-ink">
              {{ check.verdict }}
            </p>
            <p v-else class="min-w-0 break-words text-xs leading-relaxed text-muted">
              查三件事：三个图源通不通、有没有生成不出地址的格子、当前页签的地址能不能加载。
            </p>

            <div class="flex justify-end">
              <el-button size="small" :loading="checking" @click="runCheck">重新检测</el-button>
            </div>

            <template v-if="check">
              <section class="grid min-w-0 grid-cols-1 gap-1.5">
                <p class="text-xs text-body">三个图源</p>
                <ul class="grid min-w-0 grid-cols-1 gap-2">
                  <li v-for="s in check.sources" :key="s.name" class="grid min-w-0 grid-cols-1 gap-0.5">
                    <span class="flex min-w-0 items-baseline gap-1.5 text-xs">
                      <span class="shrink-0" :class="s.state === 'ok' ? 'text-ink' : 'text-danger'">
                        {{ s.state === 'ok' ? '✓' : '✗' }}
                      </span>
                      <span class="shrink-0 text-body">{{ s.name }}</span>
                      <span class="min-w-0 flex-1 truncate text-muted">{{ CHECK_LABEL[s.state] }}</span>
                    </span>
                    <span class="break-all pl-4 text-xs text-muted">{{ s.url }}</span>
                  </li>
                </ul>
              </section>

              <section
                v-if="check.noSrc.length"
                class="grid min-w-0 grid-cols-1 gap-1.5 border-t border-line pt-3"
              >
                <p class="text-xs text-body">
                  地址为空 {{ check.noSrc.length }} 格（缩略图整块空白，不是「无图」）
                </p>
                <ul class="grid min-w-0 grid-cols-1 gap-0.5 pl-3">
                  <li v-for="(r, i) in check.noSrc.slice(0, 6)" :key="i" class="break-words text-xs text-muted">
                    {{ LABELS[r.type] }} · {{ r.name }} · {{ SLOT_LABEL[r.slot] }}
                  </li>
                </ul>
                <p v-if="check.noSrc.length > 6" class="text-xs text-muted">
                  …还有 {{ check.noSrc.length - 6 }} 格
                </p>
              </section>

              <section class="grid min-w-0 grid-cols-1 gap-1.5 border-t border-line pt-3">
                <p class="text-xs text-body">
                  抽样 {{ check.sample.length }} 条（{{ LABELS[tab] }}{{ isCharTab ? ' · 头像与立绘' : ' · 头像' }}）
                </p>
                <ul class="grid min-w-0 grid-cols-1 gap-2 pl-3">
                  <li v-for="(r, i) in check.sample" :key="i" class="grid min-w-0 grid-cols-1 gap-0.5">
                    <span class="flex min-w-0 items-baseline gap-1.5 text-xs">
                      <span class="shrink-0" :class="r.state === 'ok' ? 'text-ink' : 'text-danger'">
                        {{ r.state === 'ok' ? '✓' : '✗' }}
                      </span>
                      <span class="min-w-0 flex-1 truncate text-body">
                        {{ r.name }} · {{ SLOT_LABEL[r.slot] }}
                      </span>
                      <span class="shrink-0 text-muted">{{ CHECK_LABEL[r.state] }}</span>
                    </span>
                    <span class="break-all pl-4 text-xs text-muted">{{ r.url || '（空）' }}</span>
                  </li>
                </ul>
              </section>
            </template>
          </div>
        </section>
      </template>
    </SyncReport>
  </div>
</template>

<style scoped>
/* 星级径向渐变底。
   starStyle() 只负责把 --star-color / --star-edge 塞进 style，
   真正画出渐变的是这条规则。
   几何与 image-loader.js 的 applyBackground 等价：canvas 是 r = 边长 × 0.707
   的两档径向渐变，而 CSS 的 radial-gradient(circle, …) 默认走 farthest-corner，
   正方形下正好也是 √2/2 × 边长。
   圆角不在这里写，在模板的 rounded-ctl 上。 */
.thumb {
  background: radial-gradient(
    circle,
    var(--star-color, transparent),
    var(--star-edge, transparent)
  );
  overflow: hidden;
}
</style>
