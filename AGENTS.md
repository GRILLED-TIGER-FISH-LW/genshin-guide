# 给 AI 助手的维护手册

> 读完本文件，简单确认即可，**等我下指令**。不要主动给方案或改代码。
> 只记方法：协作流程、诊断套路、实现约定。具体实现看代码本身。

---

## 一、环境约束

| 约束 | 后果 |
|---|---|
| 我**只用手机**操作 GitHub 网页端 | 方案不能依赖命令行或本地环境；改文件只能靠网页端整份覆盖 |
| 我**看不到 Console** | 出错只能靠页面现象、UI 反馈、导出结果判断 |
| 我**没有本地构建环境** | 构建靠 GitHub Actions，改完必须等部署 |
| 排查靠**截图 + 粘贴文本** | 报错必须能被「看到」，否则无法定位 |

**推论**：所有方案要满足「手机上能贴、出错能看见、失败能回退」。

---

## 二、协作流程

1. **先给方案，我确认后再给代码。**
2. **一次给 3 到 4 个完整文件**，不要一个一个发。
3. 每个文件**必须完整**，4 个反引号包裹，可直接整段替换。
4. 改动前说清：动的是**共享层还是本地文件**，影响范围多大，**要不要同步另一个仓库**。
5. **不记流水账**：只说做完了什么，不写过程。
6. 文档里**不要出现嵌套的三反引号**（外层用 4 个反引号发我时会截断），内层代码块一律用 4 空格缩进。

### 定位改动位置

**不要让我去搜索某段代码** —— 搜不到的原因很多（空格、缩进、版本不一致），白费一轮对话。

| 改动规模 | 怎么给 |
|---|---|
| 1 处、1 行以内 | 说清**哪个文件** + 给出**完整一整行** + 注明共几处 |
| 2 处以上，或涉及一个块 | **直接给全文** |
| 机械改动 / 大删除 | 写进 `reorg-list.txt` 清单（见第六节），我 dispatch 一次 |

**给自己的两条纪律**（吃过亏）：

- 给「原文」之前，**grep 结果不要用 `head` 截断** —— 漏看一处就会白跑一轮机器人。
- 自检要查**实际行为**（`grep "text('data/x.txt')"`），不要查名字：新文注释里顺手写个被检查的字符串，会把自己卡住。

---

## 三、当前架构

单一 Vue 单页应用，**全部工具都已搬进 SPA、没有 iframe 工具页了**（旧工具页源码仍留在 `public/tools/`，只是不挂路由；`FrameLayer` 与 `gg-shared-path-fix` 插件还留着，但没有 frame 可托管）。

    ├── index.html              入口：内联主题预置 + 加载守卫 + 旧 hash 归一
    ├── src/
    │   ├── main.js router.js App.vue
    │   ├── styles/             tokens.css（令牌唯一真源）· base.css · app.css
    │   ├── components/         通用控件
    │   ├── composables/        useTheme · useToast · useData · useImageDict · useIconLib
    │   ├── lib/                纯绘制 / 导出 / 存档引擎（不碰界面）
    │   │                       videoCover · collectionCover · guideChart · guideConsts
    │   │                       guideStore · assets · fonts
    │   └── views/              Home · CharacterGuide · ImageDict · VideoCover · CollectionCover
    └── public/                 整目录照搬进 dist（不走打包）
        ├── shared/             UI 图标库 + 图片字典 / 加载器 —— 真共享，只有这两样
        ├── tools/              旧工具页（图片处理 / 图表 / 角色梯队）
        ├── data/               只剩 logos.txt（角色数据已并入图片字典）
        ├── fonts/              字体库
        ├── images/             本地素材（元素 / 立绘 / 封面底图 / 游戏图标）
        └── saves/characters/   角色一图流的存档

### 路由

`router.js` 的 `TOOLS` 是**唯一真源**：首页卡片、侧栏、顶栏标题、iframe 地址全部从它推出来。

| 字段 | 含义 |
|---|---|
| `frame` | 走 iframe 的旧工具页（相对仓库根） |
| `component` | 已搬进 SPA 的真组件 |
| `subtools` | 子工具；带 `component` 的已搬，带 `frame` 的各自一页，都不带的共用父页面 |

- **没有 `frame` 时 `FrameLayer` 自动跳过**，所以搬迁 = 把 `frame` 换成 `component`。
- `FrameLayer` 里的 iframe 常驻（`v-show` 隐藏、绝不销毁），保住旧版「切换不重新加载」。
  **它的根节点必须 `pointer-events-none`，只有真正显示的那一帧和加载遮罩是 `auto`** —— 否则会吃掉全站点击。
- `App.vue` 的 `RouterView` 套了 `KeepAlive`：**搬进来的视图必须常驻**，否则引擎的监听和首屏渲染会丢。
- 每条 `path` / `redirect` 必须以 `/` 开头（写成 `'character'` 会在 `createRouter()` 抛错 → 白屏）。

### 跨仓库依赖

**只剩 1 个，且只有单向**：

- `adventurer-handbook` → 绝对 URL 读本仓库的 `public/shared/image-dict.js`（**图片字典**）。**已知 4 个文件在读**：`src/views/{GiftSet,GiftSetEditor,Tales,TalesEditor}.vue`，每个文件两处（URL 常量 + `loadGlobalScript(..., 'IMAGE_DICT')`），都带 `.catch(() => null)`，所以断了只是没图标、不白屏。
- 图片字典页的图标键仍叫 `nav.iconEditor`（图标键名与另一个仓库共用，不随页面改名）。
- **反向禁止**：本仓库不依赖 `adventurer-handbook`；图标一律来自本仓库自己的 `public/shared/ui-icons.js`。

---

## 四、实现约定

### 共享层（改这些要两个仓库一起改）

- **数字框的显示文本自己管**：`Slider` 的数字框用「本地 `text` + 打字期间不回灌 + 失焦归位」，**不要**把 `:value` 绑成 `undefined` —— 那会把输入框清空，成了「点进去打什么都看不见」（2026-11-10 修过）。拖动条与数字框靠同一个 `model` 双向同步。
- **选图的热区只有缩略图**：缩略图写 `<button type="button" @click="el?.click()">` + 一个 `sr-only` 的 `<input type="file">`，**别**把整行包进 `<label>` —— 那样点文字、点空白都会弹选图（视频封面 / 合集封面的背景行 2026-11-10 改过；角色一图流的缩略图本来就是这种写法）。

| 文件 | 说明 |
|---|---|
| `src/styles/tokens.css` | 令牌唯一真源，**与另一仓库逐字节相同** |
| `src/components/Btn.vue` | 档位 `sm/md/lg`；变体 `primary/secondary/ghost/danger/float/float-danger`；纯图标用 `square` + **`#icon` 具名插槽** |
| `src/components/{Field,Dropdown,Seg,Radios,Slider,Modal,Icon}` | 表单与控件 |
| `src/components/{PreviewFrame,DockCta}` | 工具页外壳：预览框（**比例可选，默认 16:9** + 白灰棋盘格底纹 + 右上角浮动工具栏 + 点一下淡出）、底部悬浮主操作 |
| `src/components/{AppNav,AppDrawer,FrameLayer,ToastHost,SyncReport}` | 应用外壳 |
| `src/lib/fonts.js` | 字体：清单 / 取字节 / 装进文档 / 导出用的 `@font-face` 文本 |
| `src/lib/assets.js` | 资源层：图片尺寸 / 远程图转 dataURL / 存文件 / SVG→PNG |
| `public/shared/image-loader.js` | 图片加载器：`getPath` / `match` / `load` / `openPicker`。本仓库运行时（`useIconLib.js`）与构建期虚拟模块在读，另一个仓库不读它 |

**先看有没有现成的**：控件一律用共享层，不新写本地样式、不用浏览器原生外观。

### 令牌与几何

- 颜色、圆角、阴影、缓动都在 `tokens.css` 的 `@theme` 里，**改颜色只改这一个文件**（并同步另一仓库）。
- 色板取 **Claude 官方七色**，几何取 Notion（控件 8px 矩形、卡片 12px、**胶囊只给页签和徽章**）。

  | 角色 | 色值 | 用在哪 |
  |---|---|---|
  | Dark | `#141413` | 主文字（白天）/ 深色页面底（夜间） |
  | Light | `#faf9f5` | 卡片、浅色底 / 夜间主文字 |
  | Mid Gray | `#b0aea5` | 次级元素：需要看得见的边、次要图标 |
  | Light Gray | `#e8e6dc` | 微妙背景：凹槽 `sunken`、`surface-2`、默认分隔线 |
  | Orange | `#d97757` | 主强调 `accent`（按钮、选中态、链接） |
  | Blue | `#6a9bcc` | 次强调 `info` |
  | Green | `#788c5d` | `success` |

- **两个纯色之间不够用的档，只能在这两个纯色之间混**（注释里标比例，如 `canvas` = Light + Light Gray 对半）。手调色相出来的中间色会发灰发黄，已经全部清掉。
- 调色板没有的两支语义色自己留：`danger` 红（危险操作）、`warning` 黄（取 Orange 的色相压暗），别和 accent 混用。
- **选中态全站一套**：`accent-soft` 垫色 + `accent-strong` 文字（抽屉菜单再加左侧 2px `accent` 竖条），`el-segmented` 的轨道用 `sunken`、选中项用 `accent-soft`。别拿 `sunken` 当选中色 —— 那是一块灰底，看着像没选中。
- 深色模式**靠变量覆盖**（`[data-theme="dark"]`），不用 `dark:` 前缀。
- 颜色一律走令牌（`bg-surface-2` / `border-line-3` / `shadow-float`…），不写裸 hex。
- **凹槽类表面**（卡片 hover、`collapse` 底、已完成底色）一律复用 `--color-sunken`，**不要再新造第二个令牌**。暗色下它必须比 `--color-surface` 亮一档，否则这些地方整片看不见。
- **控件跟它所在的面同色**：卡片里的控件底一律 `--color-surface`（= `el-card` 的底），靠 `--el-border-color*` 那条描边区分，别用凹槽色 `sunken` 当控件的底；滑块轨道也用同一条描边（`--el-slider-runway-bg-color: var(--el-border-color)`）。选中态优先 EP 默认（`primary` 实心 + 白字），与 `el-radio-button` 一致。
- EP 组件自己的变量（`--el-slider-runway-bg-color`、`--el-segmented-*`）要在**组件选择器上**盖，写在 `:root` 会被 EP 组件级定义和暗色 css-vars 遮住。
- **列表里的缩略图统一 40px（`size-10`）**，正好等于表单控件高度，所以和输入框天然对齐；再小的（如备选）32px。

### 控件高度

| 场景 | 高度 |
|---|---|
| 工具栏 / 列表行 / 卡片角 | `sm` 36px |
| 页内表单 / 弹窗 | `md` 40px（窄屏）· 36px（宽屏） |
| 底部悬浮主操作 | `lg` 48px（只有 `DockCta` 用） |

### 焦点样式（全站统一，只有一种）

所有可聚焦控件一律 `focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent`。

- 容器会裁 outline 的（如横向滚动区）改用负 `outline-offset` 画内描边。
- 程序化聚焦的容器（`Modal` 面板、`AppDrawer` 抽屉）用 `focus:outline-none`，故意不画环。

### 禁用清单

| 禁 | 原因 |
|---|---|
| `backdrop-filter` | 破坏 fixed 包含块 + Android 掉帧。用实色或 `color-mix()` |
| 颜色属性的 `transition` | 主题切换会渐变，只允许 `transform` / `opacity` / `box-shadow` |
| 裸 `1fr` | 用 `minmax(0, 1fr)` 或 Tailwind 的 `grid-cols-*` |
| 单独用 `outline-none` | 杀掉焦点环，必须有 `focus:*` 替代 |
| 布局用 `margin` | 用 `gap` |
| 从外面用 `!` 覆盖组件档位 | 优先给共享组件加档位（如 `Btn` 的 `lg` / `float-danger`），别从外面染档位颜色 |

### 状态与文案

- 状态类：`.is-active` / `.is-open` / `.is-visible` / `.hidden`。
- **业务状态不要用 `.hidden`**（撞全局硬隐藏），用 `.is-biz-hidden` 这类独立名字。
- **UI 文案不写具体数字**，除非它来自数据。

### 加载与数据

- **进 IndexedDB 前必须深拷贝**：`reactive` 的状态直接 `put()` 会 `DataCloneError`（嵌套数组 / 对象都是 Proxy），被 catch 吞掉就是「草稿永远不更新，每次进来读旧数据」—— 一图流早就用 `JSON.parse(JSON.stringify(toRaw(data)))` 绕过了，视频封面 2026-11-10 才补上。几兆的字体 base64 一律不进草稿，进页面按文件名重取。**落进草稿的该是「怎么找回来」，不是「东西本身」**：视频封面第一批只存了字体名与 base64、忘了写 `fontFileName`，base64 一剔就找不回来了 —— 凡是「重取」的字段，写入的地方与读回的地方要能对上。

- **所有动态资源走时间戳**（`?t=`），路径一律 `import.meta.env.BASE_URL + 'shared/…'`。
  工具页时代那种 `../../shared/` 在 SPA 里会跑到域名根外面，必须换掉。
  （没搬的旧工具页仍写着 `../../shared/`，由 `vite.config.js` 里的插件在构建时改写成带仓库前缀的 `shared/`。）
- 图标走**构建期虚拟模块**，运行时不再加载图标脚本：
  - `virtual:gg-icons` ← `public/shared/ui-icons.js`（只收值是 `<svg` 开头的条目，剥掉外层 `<svg>`，键名 `组.名字`，如 `ui.trash`）
  - `virtual:gg-image-lib` ← `public/shared/image-loader.js`（只取 `STAR_COLORS`；它在加载时会摸 `document`，插件里给了 `DOC_STUB` 垫片）
  - **代价**：虚拟模块只给 24 视框能用的界面图标；`element` / `artifact` 两组是 **1024 视框的路径数据**，用 `Icon.vue` 会画到画面外（它外框写死 24）。要用就自己套 `viewBox="0 0 1024 1024"`（`CharacterGuide.vue` 里的 `elementIcon()` 就是这么干的）。
- **允许的运行时全局**：图片字典要用的 `window.IMAGE_DICT` / `window.IMAGE_LIB`，走 `useData.js` 的 `loadGlobalScript()` 载入；`src/lib/` 与 `composables/useIconLib.js` 里各有一处 `window`，**不外溢**。
- `composables/useIconLib.js` 的名字**故意不带 `image`**：它同时管 `ui-icons.js`（界面图标），改名会误导。
- 本地草稿一律 IndexedDB，**库名 / 表名 / 键名不能改**：`video_cover_db` / `video_state`、`collection_state`、`icon_dict_editor_v4`、`genshin_card_db_v5` / `card_store` / `current_state`。
- **字典是角色数据的唯一真源**：序号（`order`）、立绘（`art.url`）、名片（`card.key` + `config.characters.card` 规则）。封面与一图流都从这里取，不再有 txt。

### 图片字典的数据模型（`public/shared/image-dict.js`）

- **旅行者一家按元素分项**：字典里 `Traveler`（旅行者）与 `旅行者·冰` 是两条，各有自己的立绘，名片与编号相同（都是 `order: 1`）。查字典前先把名字按当前元素色补成「名字·元素」，查得到就用它、查不到退回原名 —— 加载器的第一遍本来就是逐字匹配，所以「旅行者·冰」不会被削回「旅行者」。这条**只在一图流里做**（`guideStore.js` 的 `dictNameWithElement()`：立绘 / 名片 / 头像 / 在线存档文件名都走它），封面工具与字典编辑器按名字匹配即可，队里那个旅行者也不知道什么元素。

- **地址 = 规则 + 代号**。`config[分类]` 放两组源规则：主源（lunaris）用 `prefix` / `ext`，备用源（Amber）在同级的 `alt`。条目 key 是**代号**（`Ambor` / `10001_4` / `Sword_Blunt`），不是图标全名。
- 条目字段：`name` / `order` / `star` / `url` / `alt` / `lock` / `card` / `art` / `bg`。
  - `bg`：**背景**（怪物 = 地方传奇的场景图、周刷 Boss = 副本图）。两家园鉴站都没有这类图，
    所以**没有源规则**，只认手填的仓库路径（`images/gi/backgrounds/<中文名>.webp`）。
    详情栏的槽位由 `slotsOf(type)` 决定：角色 `''/card/art`、武器 `''/art`、
    周刷 Boss `''/art/bg`、怪物 `''/bg`、圣遗物只有 `''`。
  - `url`：直接用它（**只在源拼不出来时才写**，比如仓库里的图、官网那一串）；`alt: true`：这一格改用备用源那组规则（lunaris 图不对时用，如夏洛蒂）。
  - `card` / `art` 是槽位对象（`{ key, url, alt }`）；`key` 是那一格的代号 —— 头像代号和名片代号**可以不一样**（绮良良：Momoka / Kirara）。
  - **名片地址要拼 `config.characters.card` 那一组规则**（顶层 `prefix` / `ext` 是头像规则，拿它去拼 `card.key` 会拼出头像）。
  - `lock: true`：这一条同步整条不碰。**其余情况下同步按槽位算**：头像槽 / 名片槽带 `url` 或 `alt` 就留用户的，名字 / 星级 / 序号永远跟源走。
- **导出格式逐字不能变**（两个仓库都在读）；老格式（全名 key、`local: true`）载入时会被自动归一，`image-loader.js` 也留着兼容分支。
- 星级底色等渐变算法必须与 `image-loader.js` 的 `applyBackground` 一致。

### 绘制与导出

- **导出图里的字体靠内嵌 @font-face**：SVG 当图片渲染时摸不到页面的 `document.fonts`，所以字体 CSS 必须在**克隆出来的节点**上用 `document.createElementNS('…svg', 'style')` 塞进 `<defs>`（角色一图流与视频封面同一套写法）。视频封面曾让 Vue 渲染这个 `<style>`，导出图一直是默认字体（2026-11-10）。几兆的 data URL 还要「先出一张 320×180 的小图预热」，否则第一次栅格化常常赶在字体加载完之前。
- **文字度量会写进 computed，字体装好要让它重算**：`fonts.js` 的 `installFont` / `dropFont` 成功时自增 `fontRev`；凡是**按文字宽度定位**的 computed（视频封面的胶囊标签 / 底部签名、一图流的配队标题 / 副词条 / 散搭标签）都要读一次 `fonts.fontRev`。漏了就是「重进页面时位置是偏的，动一下 / 删掉再添一个才正」—— 因为把 `s.fontName` 设成同一个值不触发重算（2026-11-10 修过）。

- 两种都允许，按改动量选：
  - **视频封面 / 合集封面**：预览用模板里那份真正的 `<svg>`，导出克隆同一份节点。
  - **角色一图流**：引擎拼 SVG 字符串（`guideChart.js`，坐标走 `guideConsts.js`），预览 `v-html` 塞进去；导出时从 DOM 取那份 `<svg>` 克隆。它 30KB 的坐标代码搬进模板不划算，所以保持字符串。
- 导出前必须把图片洗成 `dataURL`，否则跨域图会拖脏 canvas、`toBlob` 直接抛错。
- 导出的 SVG 是**独立文档**，摸不到页面的 `document.fonts`，所以 `@font-face` 必须内嵌（只在导出的那一瞬间挂上，避免预览把字体解析两遍）。
- 导出倍数：封面与一图流都是 3 倍 → 3840×2160（合集封面 2560×1440）。
- 模糊层：半分辨率 + JPEG + 按「图 + 参数」缓存，只在参数变化时重算。
- **导出文件名**（日期戳一律 `YYYYMMDD`）：角色一图流 = `001.兹白_20261207.png`（三位编号**.**角色名，编号取字典 `order`，查不到就只用名字），配置 JSON 同名只换扩展名；视频封面 = **两条副标题**用 `_` 拼 + 日期（`No.001_兹白_20261207.png`；主标题是模式固定文案，不进文件名），配置 JSON 同名；合集封面 = 主标题 + 副标题 + 日期。**点号只用在「编号.角色名」**，其余一律下划线。

---

## 五、诊断套路

### 白屏

按顺序查，不要跳步：

1. **`Settings → Pages → Source` 是不是 `GitHub Actions`**。若是 `Deploy from a branch`，Pages 会把仓库源码当网站 —— 源码 `index.html` 引用 `/src/main.js`，浏览器解析不了 `.vue`，必然白屏。
2. **`vite.config.js` 里 `base: '/genshin-guide/'` 在不在**。丢了则产物引用 `/assets/…`，少仓库前缀，全部 404。
3. **缓存**：Pages 的 HTML 缓存约 10 分钟，加 `?t=1` 绕过，或换个标签页打开。

> `index.html` 里有内联守卫脚本：4 秒内没渲染出内容，会把实际引用的脚本路径打在屏幕上。**让它先说话。**

| 屏幕显示的路径 | 结论 |
|---|---|
| 带 `/genshin-guide/assets/` | base 对，产物没部署上去 |
| 只有 `/assets/…` | base 配错 |
| 是 `/src/main.js` | Pages 源没切成 GitHub Actions |

### 部署失败怎么读日志

`Actions` → 红的 workflow → 点 **`build`** 方框 → 点红的步骤 → **拉到最底**（错误在最后十几行，前面全是 npm 噪音）。

| 报错关键词 | 原因 |
|---|---|
| `Could not resolve "../components/X.vue"` | 文件没建、放错目录，或名字大小写不对。**Rollup 遇到第一个无法解析的 import 就停，一次只报一个** —— 缺文件要一次性核对 |
| `Cannot use import statement outside a module` | `package.json` 少了 `"type": "module"` |
| `Get Pages site failed` | Pages 源不是 `GitHub Actions` |

**只有 `deploy` 红、`build` 全绿** = 代码没问题，是 Pages 那边的事：

| `deploy` 报错 | 原因 | 解法 |
|---|---|---|
| `due to in progress deployment` | 上一秒连推了好几次，部署队列互撞，或 Pages 侧留了个假锁 | ① 先等所有 run 结束；② `Settings → Pages` 把 `Source` 切走保存、再切回 `GitHub Actions` 保存（重置站点状态）；③ 还不行就删掉 `github-pages` 环境（`Settings → Environments` 行右侧垃圾桶，会要一次邮箱验证码），下一次 deploy 会自动重建 |
| `Artifact not found` | 用了 `Re-run failed jobs`（只重跑 deploy，不重新生成产物） | 改用 `Re-run all jobs`，或直接 `Run workflow` 手动跑一次 |

> **在手机网页端没法「攒着一次提交」**（存一个文件就是一次提交），所以别指望靠少推来避免撞车 —— 撞了按上面的表处理就行。

### 「改了但没效果」

**先确认文件真的更新了**，不要假设：

1. 搜文件里的独特标记（如注释里的版本说明），搜不到 = 没替换成功。
2. 不带 `?t=` 打开可能是旧缓存。
3. **只有部分改动生效 → 大概率是构建没跟上**（今天的部署全红，线上还是旧版本）。先看 `Actions` 是不是绿的，再判断视觉。

### 样式没生效 / 时好时坏

- 同一元素上**两个同属性 utility**（如 `bg-surface` 和 `bg-surface-2`），谁赢取决于 Tailwind 生成 CSS 的顺序，**不是模板里的顺序**。修法：让它们互斥，写进同一个条件；真要覆盖就用 `!` 后缀（`text-danger!`），但那是例外，见第四节。
- **组件根节点自带 `w-full` 的**（`Dropdown`），从外面塞宽度类会打架 → 套一层定宽容器。
- 手写 CSS 里直接写 `var(--color-x)` 而没有 utility 用到它 → Tailwind **不会输出这个变量**。
- 整页横向溢出、要左右拖 → 容器是 grid 却没写列，隐式轨道被 `flex-wrap` 的 max-content 撑开。**加 `grid-cols-1`**。
- **`inheritAttrs: false` 的组件**：`class` 会跟着 `$attrs` 落到它内部绑的那个元素上。`Field` 已经特殊处理（class 归外壳、其余归 input），所以给它传 `flex-1` 有效；自建组件别踩这个坑。
- **危险色在小尺寸图标按钮上「看不见」**：`danger` 的底色 `#f8e9e7` 与卡片底 `#faf9f5` 对比只有 1.02:1，所以删除按钮一律补一条 `border border-danger/30`（旧版也是靠那 1px 红线区分）。同一页出现两次以上就抽个 `DEL = 'border border-danger/30'` 常量（一图流、图片字典都这么写），只出现一次就直接写进 class（视频封面的浮动图片行）；预览框右上角那种悬浮按钮一律用 `Btn` 的 `float-danger` 档（自带这条红边），三个工具别再各写各的。

### 点了没反应 / 全站都点不动

`FrameLayer` 那层空的全屏容器盖住了路由视图还收事件 → 它的根节点必须 `pointer-events-none`，只有真正显示的那一帧和按钮是 `auto`。

### 图标不显示 / 缺几条线

- key 是**驼峰**（`ui.chevronDown`），且要带组名（`ui.` / `nav.` / `app.`）。
- 箭头类要用 `bold`（实心），其他按钮用默认线框。
- 组名分不清时，去 `public/shared/ui-icons.js` 里核对该键在哪一组。
- **取不到名字不会报错，只会渲染成空白** —— 空白图标先怀疑名字写错（`ui.link` 这种就不存在）。
- **`element` / `artifact` 那两组是 1024 视框**，`Icon.vue` 装不下（见第四节）。
- 用 `<Icon>` 时颜色靠 `class="text-danger"` 之类传进去，它会并进根节点的类里（只含尺寸与 `shrink-0`，不会打架）。

### 字体不生效

- SVG 里 `@font-face` 的家族名必须和 `font-family` 用的**同一个名字**，否则导出时字体不生效。
- 字体在预览里靠 `document.fonts`，在导出里靠内嵌 `@font-face`；两边都要有。
- 字体名带空格要加引号（`'优设标题黑', system-ui, sans-serif`）。
- **别把字体字节存进草稿或配置**：几兆的 base64 会让每次自动保存都卡一下。只存名字 + 文件名，打开时按文件名从 `public/fonts/` 重新取。

### 手机上卡住

窄屏是**分栏切换**（列表 ↔ 表单）。任何「清空选中项」的操作都必须同时把当前栏切回列表；**返回按钮要放在最外层**，保证任何状态都能回列表。

---

## 六、批量搬迁（清单式 Action）

机械改动（一批改名 / 挪位置 / 全站同一个字符串替换 / 删几个文件）**不用一个个文件去改** —— 交给 `.github/workflows/reorg.yml`，**清单写在仓库根的 `reorg-list.txt`**（工作流本身常驻，改清单不用碰它）。

**清单文件（`reorg-list.txt`）五段**（每段开头一行 `== 段名 ==`）：

| 段 | 格式 |
|---|---|
| `MOVES` | 一行一条：`旧路径 -> 新路径` |
| `EDITS` | 一条一个块：`### 文件路径`，然后 `<<<<` 原文 `>>>>`，再 `<<<<` 新文 `>>>>`（原文可多行，逐字查找，找不到就中止） |
| `NEWS` | **新建文件**：`### 路径`，然后一段 `<<<<` 全文 `>>>>`。文件**已存在就中止**（防手滑覆盖）。只用来建文本文件，图片这类二进制还是网页端上传 |
| `DELETES` | 一行一个路径（文件或目录都行） |
| `CHECKS` | 一行一条命令，非 0 即中止（失败会打印该命令的输出） |

> 顺序：`MOVES → EDITS → NEWS → DELETES → CHECKS → 构建 → 推送`。
> **`NEWS` 是 2026-12-08 才加的**：那之后的清单才能建文件；`adventurer-handbook` 那份 `reorg.yml` 还没同步，等哪天动那个仓库时一起带过去。

- **多行块必须用 python 解析**：bash 的 `while read` 是按行读的，会把多行块拆成一堆假清单（第一版就这么栽的，清单里已经写着这句）。
- **行首 `###` 只在标记区外当头**：原文 / 新文里出现行首 `###`（比如改文档里的小标题）不会被切错。
- **取数省成本（给 AI）**：开工先读这份 AGENTS 与清单文件，别现场探索；抓文件只抓要改的那几行、一次打印不超过 60 行；不打印整文件 diff；本地验证**最多一次**且只跑「原文唯一 + 自检」；**不要把自己上一轮给过的文件再读回来**。
- **跑法**：改 `reorg-list.txt` → 提交（一次提交）→ `Actions` → 左侧 `Reorg` → `Run workflow`（从 `main` 跑，清单名会变成分支名 `reorg-<名字>`）→ 日志里那段 `git status --short` 就是这次动了哪些文件。
- **验收**：`https://github.com/GRILLED-TIGER-FISH-LW/<仓库>/compare/main...reorg-<名字>` → 开 PR → Merge → 删临时分支。GitHub 推的分支在手机上看不到「recent pushes」横幅，直接用这条链接。
- **顺序铁律**：`EDITS` → `DELETES` → `CHECKS` → 构建 → 才提交推送。所以「先改代码、再删它读的文件」在一个清单里是安全的。
- **铁律**：只推 `reorg-<名字>` 分支，**永远不碰 main**；任一步失败都不推；替换找不到原文就中止；**原文在同一文件里出现不止一次也中止**（否则 `str.replace` 会顺手改掉别处）；自检失败就中止。
- **跨仓库复用**：文件可以照抄，但 **`workflow_dispatch` 只能触发默认分支上已有的 workflow**，所以得先在那个仓库的默认分支上把它建出来。
- **只适合机械改动**：真正要重写的东西（比如把旧工具搬进 SPA）不适用 —— 那种要反复改、反复看效果。

---

## 七、待办 / 下一步

### 当前状态（每批合并后更新；下一轮开工先读这段，别去现场探索）

- **最后合并**：`ux-fix` —— ①间距只留一层（优先 EP 默认）：抽屉的 32+20+8 三层压成 EP 的 20px 一层（header `margin-bottom: 0`、nav `padding: 0`）；②首页卡片手机端**严格 3:2**（`aspect-ratio: 3/2` + 320px 级兜底 `min-height:108px`），电脑端高度固定成手机那档 118px、宽度自适应 —— 行高/字号/图标/内边距都没动，靠把标题压到 5 字以内（「图片字典编辑器」→「图片字典」）、描述压到 6 字来装下；③清掉没必要的说明文字：图片字典三个槽位的长 hint、新增弹窗开头那段、命座标题的「（点击圆圈点亮）」。
- **上一批**：`zh-locale` —— `main.js` 给 Element Plus 装中文语言包：`import zhCn from 'element-plus/es/locale/lang/zh-cn'` + `app.use(ElementPlus, { locale: zhCn })`。日期面板的月份名 / 星期名、`el-empty` 默认空态、`el-select` 的「No data / Loading」、EP 自带按钮文案全部变中文。**新写页面不用再管**：只要走 EP 组件就自动是中文。
- **上一批**：`guide-ep-2` —— 角色卡一图流手机端收尾：①分区页签外面那层壳改成和卡片一致（`mx-3` + 圆角 + 边框，不再左右顶到屏幕边）；②制作日期换 `el-date-picker type="month"`（只选到月，老数据 `YYYY-MM-DD` 在归一化时截成 `YYYY-MM`）；③外观文字 / 天赋 / 词条在手机上也并排（2 / 3 / 3 列），面板主属性与数值框同一排、副属性两列；④散搭与「x 号位主角色」不再用强调色；⑤各面板末尾的说明文字去掉；⑥命座圆 28 → 24px。
- **上一批**：`guide-ep` —— 角色卡一图流（`CharacterGuide.vue`）全量回归 EP：页签改一行 `el-segmented`（窄屏横滑）、预览框工具栏 4 个 `el-button circle`（补素材 / 导入配置 / 导出配置 / 清空）、表单区 `el-form` + `el-form-item` + `el-input`、元素配色 `el-radio-group`（选项里仍是元素 SVG）、字体 `el-select`、立绘偏移 `el-slider` + `el-input-number`、面板主属性 `el-radio-button`、两个确认框 `ElMessageBox`；命座圆 36px → 28px（数字仍是正文 12px）。出图只动一处：命座点亮底框 `fill-opacity` 0.25 → 0.5（预览与导出同一份 SVG）。补素材整段重写：三个入口（首屏草稿 / 在线存档 / 导入配置）都补，判定改成「`*Manual` / `*Deleted` 才保留，其余按当前字典重算」，过程改 **6 路并发 + 一次性写回**（原来是串行，一张一张蹦）。删掉 `Btn` / `Field` / `Dropdown` / `Modal` / `Slider` / `Icon` / `Seg` 七个自造件。
- **上一批**：`dict-ep-2` —— 图片字典三处收尾：①页头 5 个按钮改成 `grid-cols-6`（「从源匹配 / 新增」各占 3 格，「日志 / 载入 / 导出」各占 2 格），手机上一律两行对齐；②去掉「整条冻结」（界面与调用都删，`lock` 字段只在读到旧数据时保留）；③序号（编号）的 `:max="9999"` 去掉 —— 圣遗物 / 武器 / 怪物的编号是 5–8 位，卡在 9999 就没法用；输入框加宽到 112px，星级挪到第二行，名字那栏才有空间。顺带在 `app.css` 里把 EP 相邻按钮的 12px 左边距归零（和 `gap` 叠加会一大一小）。
- **上一批**：`dict-ep` —— 图片字典编辑器全量回归 EP：搜索 / 页签 / 筛选（`el-input` + 两个 `el-segmented`）、5 个 `el-button`、列表 `el-image`（带预览）+ `el-tag` + `el-empty` + `v-loading`、详情 `el-input-number`（序号、星级）、`el-input`、`el-checkbox`；确认改 `ElMessageBox`，两个自造 `Modal` 改 `el-dialog`；`SyncReport` 内部改 `el-dialog` + `el-collapse`；`useToast` 内部换 `ElMessage` 并删掉 `ToastHost`（30+ 个调用点一行没改）。同时修「地址框看不出当前值 / 内容一更新就弹回列表」：框里显示已保存的值（只有代号时按源拼出完整链接），新增 `reselect(row)` 在代号变化后把选中带过去。旅行者头像改名 `旅行者.webp`，字典键 `Traveler` → `旅行者`（`FORCED_LOCAL` 同步，否则会多出一条）。
- **上一批**：`bg-fix` —— 「控件跟所在的面同色」：`el-segmented` 的垫色改回卡片色 `--color-surface`（= 所在 `el-card` 大框的底：白天亮米白、夜里浅黑灰）并补一条和卡片一样的 1px 描边；选中项回到 EP 默认（`primary` 实心 + 白字），与「小字号 / 大字号」那组单选框一致。`el-slider` 轨道改用 `--el-border-color`（= 文本框边框那条）。顺手清掉 `app.css` 里所有 `color-mix`（老浏览器无效值 —— 暗色下 `--el-border-color` 因此坏掉，整套输入框没有边框）与过期的 `--el-color-primary-rgb`（还是旧强调色 `204, 120, 92`）。
- **上一批**：`palette-fix` —— 令牌对齐 Claude 官方七色：`accent` 由手调的 `#cc785c` 换成 Orange `#d97757`（`accent-soft` 12% → 16%）、`success` 换 Green `#788c5d`、新增 `info` Blue `#6a9bcc`；中性色改成「两个纯色之间对半混」（`canvas` = Light+Light Gray、`surface-2`/`sunken`/`line` = Light Gray、`line-2` = Light Gray+Mid Gray），暗色 `canvas` → Dark `#141413`、`sunken` → `#302d27`；删掉调色板外的 `accent-teal` / `accent-amber`。**选中态统一成 accent-soft 垫色 + accent-strong 文字**（抽屉菜单加左侧 2px 竖条），修「选中项看着发灰」；`el-segmented` 轨道用 sunken、选中项用 accent-soft。
- **上一批**：`fill-fix4` —— 凹槽类表面统一复用 `--color-sunken`（暗色值 `#1f1e1b`→`#2f2b24`；原来与卡片同值，滑块轨道 / segmented 选中项 / hover / collapse 底在夜里全看不见），删掉上一批新造的 `--color-well(-strong)`；`el-slider` / `el-segmented` 的变量直接盖在组件上。视频封面 7 个滑块弃用 `show-input`，改「拖动条 + `el-input-number` 88px + 单位文字」。
- **上一批**：`home-unify` —— 首页与两个封面工具回归 EP。首页：卡片固定 132px（标题/描述各最多两行，描述统一压到 12 个汉字以内、一句话说清用途）、顶栏 `el-button circle`、抽屉回默认头部、暗色三件套（`dark/css-vars.css` + `useTheme` 与 `index.html` 首帧同时切 `html.dark`）、全站 `line-3` 改 `line-2`（令牌不存在，类不生成）。合集封面 + 视频封面的自造控件全部换 EP；修合集封面「模糊背景画布比目标大 2×pad，模糊核边界外透明 → 整张画进去就透边」与「缓存存裸 canvas → 导出 drawImage 报参数类型错」。
- **EP 无对应物、故意自造（别再硬套）**：①背景图缩略图 `<button>`（显示用户上传的图，`el-button` 没有图片内容形态）；②`PreviewFrame`（16:9 深底容器 + 工具栏点空白淡出）；③底部悬浮定位层（`el-affix` 是滚动固钉，不解决居中 + 安全区）；④隐藏 `<input type="file">`（`el-upload` 功能过剩）。
- **首页卡片规则（两个仓库一致）**：半栏由 `el-col :span="12"` 定；水平间距用 `:gutter="12"`（只吃 number，写数组会变 NaN），垂直间距补 `row-gap`；卡片固定 132px，标题与描述各 `line-clamp: 2`；描述不超过 12 个汉字。
- **滑块**：不用 `el-slider` 的 `show-input`（它的数字框宽度被 EP 写死在 130px 里，也塞不进单位）。一律「`el-slider class="min-w-0 flex-1"` + `el-input-number style="width: 88px" size="small" controls-position="right"` + 单位 `<el-text class="shrink-0">`」三项一行，两个控件绑同一个值；标签里不写单位，单位单独显示。
- **样式底座**：`tokens.css` / `base.css` / `app.css` 已与冒险之证线上逐字节对齐（`tokens.css` 含全套字号 `--text-body-sm` 等、控件尺寸 `--spacing-icon-btn`；`app.css` 含 EP 主题映射与 `html.dark` 暗色）。改样式先对齐这两个仓库，别只改一边。
- **字典编辑器的约定**：地址框里显示的**就是这一格已保存的值**（手填地址原样；只有代号就按源拼出完整地址），所以刷新后框里照样有内容；缩略图永远按**已保存的值**算（`slotSrc`），不跟正在输入的草稿走 —— 打字时图不会乱跳。代号 / 序号一变必须 `reselect(row)` 把选中挪过去，否则详情栏的 `v-if` 会把正在编辑的界面关掉（表现就是「改着改着弹回列表」）。列表行仍是原生 `<button>`（EP 没有「可选中行」这种组件），其余全部 EP。
- **字典约定**：`public/shared/image-dict.js` 里，武器 / 圣遗物的键是**编号**（只用于内部防重与排序），真实代号在条目的 `key` 字段；角色恰好键就是代号。拼图地址、匹配都按 `name` 与 `key` 走，绝不能拿键当代号。
- **三个 md 的更新约定**：每批 reorg 合并后按需更新 `AGENTS.md`（最后合并 / 约定）、`README.md`（用户可见的功能说明）、`CHANGELOG.md`；`CHANGELOG` 一天只保留一条，同一天多次改动合并进同一条，与冒险之证一致。
  - **当天的改动当天记**：新的一天就新开一条 `### YYYY-MM-DD · 一句话标题`，**绝不**往昨天那条后面续编号（日期就对不上了，12-07 那条就吃过这个亏）。
  - **一条只写三行**：`起因` / `经过` / `结果`，每行一两句话 —— 出了什么问题、怎么改的、现在什么样。别写 ①–⑮ 那种流水账，没人看得完。
- **图标分工**：功能图标用 Element Plus、内容标识图标用 Solar（`src/icons/solar.js` 登记，linear 常规、bold 选中/强调），不混用。
- **已定未做**：`public/tools/` 三个 iframe 旧工具（图片处理 7 个子功能、图表、角色梯队）；图片处理要等用户定「留哪几个」，搬进 SPA 时一并改它们的删除按钮样式。
- **跨仓库**：`adventurer-handbook` 按绝对 URL 读本仓库 `public/shared/image-dict.js`（4 个页面、各两处）；它那边不要 `order === 1` 的旅行者一家，过滤只留在它那 4 个页面里。
- **清单式 Action**：清单在 `reorg-list.txt`，工作流不用再动。

### 接下来这件

**图片处理里剩下的 6 个子功能**（背景修改 / 双图羽化 / 对位裁切 / 图层拼接 / 武器图标 / 武器卡片）
源码还在 `public/tools/image-tools.html` 里，但路由与首页已经摘掉，站上进不去；要不要搬、搬哪几个待定。

### 已经没有 iframe 工具了（2026-12-07）

`TOOLS` 里每一条都带 `component`：图片处理 / 图表 / 角色梯队从首页与路由摘掉（三份 `public/tools/*.html` **故意留着没删**，那 6 个子功能的源码只有这一份），最后一个 iframe 工具「成就制作」搬成了 `src/views/Achievement.vue` + `src/lib/achievement.js`。`FrameLayer` 与 `vite.config.js` 的 `gg-shared-path-fix` 插件因此没有 frame 可托管了，留着是为了「以后真要搬那 6 个」时还能用；确定不要了就一起删。

**2026-12-08 补**：图片处理回到首页，但**没有 iframe**了 —— 它自己没页面，两个子功能都是 SPA 组件：

| 子功能 | 组件 | 地址 |
|---|---|---|
| 立绘裁切 | `src/views/ArtCrop.vue` | `#/image-tools/crop` |
| 成就制作 | `src/views/Achievement.vue` | `#/image-tools/achievement` |

「立绘裁切」= 老 image-tools 里的「对位裁切」原样搬过来的：底图当画框（默认 `images/gi/art/121.沃雅妮莎.webp`，可换），覆盖图浮在上面，拖动 / 双指缩放 / 透明度对齐；导出按「底图 ÷ 缩放」的画幅把覆盖图裁出来、其余透明。它是**唯一用 canvas 的视图**（预览画幅 ≠ 导出画幅，本来就不是同一份节点），不是违规。

搬家法（已验证）：**模板 1:1 搬、纯绘制与导出引擎留在 `src/lib/`、碰 DOM 的那部分换成共享控件**（旧 `app.js` 里 `bindEvents` / `syncInputsFromState` / `renderXxx` / `injectIcons` / `showToast` / `showConfirm` 这一大票全是废代码，直接删）。
角色一图流那批补充两条：**① 30KB 级的坐标代码留在引擎里拼字符串、`v-html` 预览**（搬进模板不划算）；**② 老界面的骨架（组头 / 收起展开 / 条目的操作按钮位置）照抄，别自己重新设计** —— 那套结构用户已经用熟了。
**预览框的比例与底纹**：`PreviewFrame` 的 `ratio` 默认 `16 / 9`，一图流与两个封面不用传；画面不是 16:9 的工具（成就制作那张 2137×477 的卡片）把自己的 `W / H` 传进来，否则上下会留一圈空底。底纹是**白灰棋盘格**（两个 45° 渐变错半格，颜色走 `--color-surface` / `--color-sunken`，夜里自动变深），透明的地方一眼看得出；画面不透明时它被完全盖住，等于没变。**画面不许自己铺死底色**：没内容就得是透明（合集封面的 `EMPTY_BG` 撤了），否则预览里永远看不到棋盘格。**例外**：视频封面那层 `#1c1c22` 是海报设计的一部分（白字要靠它），故意留着。

**③ 旧的按钮一颗都别丢**：搬之前把旧页面每个 panel 里的按钮列一遍对着打勾。一图流的「匹配样式图」就是搬家时漏掉的，2026-11-09 才补回成「从字典补素材」。**顺带看它按下去是「重算」还是「补缺」**：那颗按钮是重算（旧 `matchStyleImages()` 不带 `onlyEmpty` 一律覆盖），而 `rematchMissing` 是补缺，接错就是「改了名字再按没反应」—— 同一天又补了一批 `force`。

### 其他小事

- `src/lib/assets.js` 已是资源层正本；`videoCover.js` / `collectionCover.js` 里还各留一份 `loadImage` / `urlToDataURL` / `download`（第三个用它的工具出现时抽过来的），下次动那两个文件时删掉、改从这里 import。
- `adventurer-handbook` 的 `Btn.vue` 还缺 `lg` / `float` / `float-danger` 三档 —— 那边现在没有预览框、也没有底部悬浮主操作，用不到；等哪页真用上再同步。`tokens.css` 要求两仓库逐字节相同，改动一律两边同时改（`--color-preview` 与同步日期已于 2026-11-08 对齐）。
- `ToastHost` 的 `role="status"` + `aria-live="assertive"` 两仓库保持一致，知道不规范但故意保留。
- **合集封面同款隐患（没改）**：它的草稿是一次次把字体的几兆 base64 写进 IDB（改个标题就写几兆），字体装不上时也是静默回默认。哪天动 `CollectionCover.vue` 时照视频封面这批改：草稿不带 `fontData` + `ensureFont()` 式的重取。

## 八、经验（踩过的坑，不按时间排）

> 下面是「下次别再踩」的结论，不分批次、不标时间；新的经验直接追加到对应题目下。
> 按时间归档的过程只留在 `CHANGELOG.md` 里，两边职责别混。

### 文字与 SVG：一律按墨迹，不按字身框

- **`src/lib/ink.js` 是唯一入口**：`inkBox` / `inkBlock` / `inkDy` / `baselineForTop`。SVG 的 `dominant-baseline="middle"` 取的是 **x-height 的一半**，既不是字身中心也不是墨迹中心，换个字体（原神补全 / 汉仪文黑 85W）就整体偏。凡是要「看着居中」或「看着顶到某个位置」的文字，都拿墨迹反推字母基线。
- **一图流已经是这套**（`guideChart.js` 里的 `inkBox` / `inkDy` / `inkDyLines`，2026-12-05 那批），实现等价、暂不合并；**哪天动那个文件，顺手改成从 `ink.js` 引**。
- **两个封面现在也是了**（2026-12-07）：合集封面的标题块逐行算「字身框中心 + 墨迹半差」；视频封面的胶囊文字用 `inkDy()`，不再拿 `capFontSize * 0.35` 猜。
- **还有一处故意留基线**：视频封面的主标题 / 副标题 / 签名栏是**显式基线**（`s.mainY + i * mainLineGap`、`sigY`）—— 那是按眼睛调的位置，一行文字本来就该用基线定位；多行之间共用一个基线网格才对，别拿墨迹去「修正」它。
- **换字体要清墨迹缓存**：收在 `fonts.js` 的 `installFont` / `dropFont` 里，别在调用处各写一遍。
- **多行共用一个 asc**：每行各算各的，行距会被墨迹差异拉得一行一个样 —— 这就是 `inkBlock` 存在的理由。
- 装 / 换字体后要 `clearInk()`，否则量到的是回退字体的边界。
- **成就制作（`src/lib/achievement.js`）的坐标语义**：`x` = 文字左端（字身起点），`y` = **墨迹顶**；一个输入框里敲回车就是多行，所有行共用同一个 x、第一行的墨迹顶 = y，往下按 `字号 × lineH` 排开（**不会把上一行顶上去**）。默认字号 / 位置是照老 canvas 工具的比例（底图宽 / 高的百分比）搬的，换分辨率不跑。

### 字典编辑器：怪物不匹配源

- **识别码（= 字典的键）按分类定**：**角色 = 中文名**（空着才退英文名 `en`、最后退代号；头像代号 `Ambor` / `Noel` / `Feiyan` 本身就不准）；**武器 / 圣遗物 = 编号**（源里唯一，`11101` / `10001`，还能天然排序）；**怪物 / 周刷 Boss = 代号**。
- **五个分类**：角色 / 圣遗物 / 武器 / 怪物 / **周刷 Boss**（`weekly`）。周刷 Boss 是纯手填的一类：头像走怪物图源（`UI_MonsterIcon_`，主 lunaris / 备 yatta），**立绘没有自动源** —— 图自己裁好放进 `public/images/gi/weekly/`、把路径粘进那一格（走仓库路径那条路）；同步时整个分类跳过，新增只认代号 / 图标链接。
- **武器的立绘有源**（2026-12-08）：主 `api.lunaris.moe/data/assets/weapongacha/UI_Gacha_EquipIcon_<代号>.webp`、备 `gi.yatta.moe/assets/UI/UI_Gacha_EquipIcon_<代号>.png`。yatta 缺最新几把（银昼 `Bow_Ullr` 就没有），那些只能吃主源。`slotCfg()` 因此不再对 `art` 写死 `null`，改成读 `config[type].art`。
- **序号 = 位置**（角色 / 怪物 / 周刷 Boss 同一套规则）：默认新增排最末尾；手动改成 N 就插到第 N 位，后面的依次让位；上移 / 下移等于 ±1。实现分两种：怪物 / 周刷用 `placeSeq`（整列重编 1…N，它们没有并列序号）；**角色用 `shiftSeq`（只挪中间那段、不重编）** —— 两个旅行者故意共用序号 1，重编会把它们拆成 1 / 2。**武器 / 圣遗物不参与**：它们的序号是编号，也就是身份。
- **怪物不做源匹配**：同步时整个分类跳过（不拉源、不合并），本地行原样保留；加怪物时连源都不查，直接按链接 / 代号建一行。
- **改编号必须连身份一起挪（只对武器 / 圣遗物）**：`identOf` 对武器 / 圣遗物就是**编号**（角色是中文名、怪物是代号，都不受影响），改编号等于改行的身份；凡是「按身份找行」的 computed（`activeRow`）都会因此找不到行，详情栏被 `v-if` 关掉，看着像「跳回列表」。修法：`setOrder` 里改之前先记 `oldIdent`，改完 `if (activeKey.value === oldIdent) activeKey.value = identOf(tab.value, row)`。
- **链接只存代号**：粘贴的链接只要能提出代号（`codeFrom`），就只存 key、清空 url；**`alt` 只由界面上的「备用源」勾控制**，不要根据链接来自哪个源去设 —— 出图默认主源优先，主源没有时缩略图靠 `data-alt` 自动回退。仓库图链接（`repoUrl`）整条留 URL。
- **化简链接必须把代号写回去**：`tidySrc()` 认出「这条 url 其实图源拼得出来」时，光清空 `url` 会把一条「有链接、没代号」的老行变成两头空 —— `slotSrc()` 返回空串、模板的 `v-if` 连 `<img>` 都不建，缩略图是**整块空白**（页面上不会出现「无图」两个字），切备用源也没用。认得出来就 `o.key = codeFrom(o.url, …)`。
- **「全是无图」先跑「日志」里的图源自检**：三件事各打一枪 —— 三个源（主源 / 备用源 / 立绘官网直链）的样张、地址为空的格子、当前页签抽 4 条真地址。图加载失败时 JS 拿不到状态码，所以失败后再补一次 `fetch(…, { mode: 'no-cors' })`：有响应 = 服务器到了但没给图（代号错 / 源改规则），直接抛错 = 请求根本没发出去（DNS / 代理 / 拦截插件）。**三种「无图」在页面上不一样**：地址为空 = 整块空白、`net` = 请求没发出、`http` = 404。
- **新增后要选中新行**：`activeKey` 跟着 `identOf` 走，否则用户得再点一次才能编辑。
- **怪物没有「编号」可查，别再试**：地方传奇（斑劫 / 拉斯科尔尼科夫这类）在 lunaris / yatta / genshin-db 三家都**没有图鉴条目**，B 站 WIKI 有页面但**不写编号**，编号只存在于游戏拆包数据里（ambr / hakush 那类站的 URL 里带）。所以怪物一律按**代号**当身份、`order` 只是 1…N 的顺序号；源旁边的中文名和游戏里显示的往往也不一样（`20012301` 源里叫「历经百战的虹彩史莱姆」）
- **副名称是手填列（`sub`）**：源里没有这一列（yatta 的 `specialName` 会混进深渊变体人名），只认手填（怪物与周刷 Boss 都有）。Boss 封面填完第一行会自动把它写进第二行：**空着、或者里面还是上次自动写的那句 → 跟着换；手动改过就一直留着，直到被清空**（`autoSub2` 记住上一次自动写入的值，就靠它分辨「这行字还是不是我们写的」）

### 协作约定

- **给 reorg 清单前先对齐 main 的当前 SHA**：清单里的「原文」必须和 main 当前内容逐字一致，否则工作流报「没找到原文」、整批作废。
- **沙箱命令**：每条都要套 `timeout`，输出控制在 90 行以内。网络抓取超时会返回 HTML 错误页，调用方拿它当 JSON 解析会报 `Unexpected JSON token`。**超时规则：默认 30 秒，硬杀。**
- **清单里不要改 reorg-list.txt 自己**：EDITS 的原文 / 新文里带 `== MOVES ==` 这种段落标记行时，解析器会把它当成段落结尾、把 EDITS 段截断（这次就是这么错的）。要改清单开头，直接网页端手粘那几行备注。

### 素材目录与自动清单

- **目录约定**：`public/images/<游戏>/<类型>/`（`gi/art` 立绘、`gi/avatar` 头像、`gi/elements` 元素、`gi/templates` 封面底图），跨游戏的公共素材单独放 `public/images/logos/`。加新游戏就开兄弟目录 `zzz/`，别混进 `gi/`。
- **文件名即显示名**：logo 下拉的显示名取文件名去扩展名，所以 `gi-logo.png` 改成了 `原神.png`。以后加游戏就叫 `绝区零.png`，不用再改代码。
- **清单走构建期扫目录**：`vite.config.js` 里的 `gg-asset-list` 插件把 `public/images/logos/` 和 `public/fonts/` 扫成 `virtual:gg-assets`。**不要**改用 `import.meta.glob` 把它们搬进 `src/assets/` —— 那样 URL 会带哈希，草稿 / 在线存档 / 图片字典里存的站点路径全断。
- **`git mv` 不建目录**：MOVES 段只能改名到「父目录已存在」的位置。需要新建目录时，把 `mkdir -p … && mv …` 放进 **CHECKS 的第一条**（CHECKS 在 `git add -A` 之前跑，失败整批中止；用 `mv` 而不是 `git mv` —— 那时 MOVES 产生的还是未暂存的改动）。

### EP 与移动端的几个坑

- **`el-button` 的 loading 会撑爆固定宽度的按钮**：EP 会把加载圈插到内容前面，`circle` 按钮宽度只有 32px，圈 + 原图标挤在一个框里就溢出去。全局归零过 `+ .el-button` 的左边距，弹窗按钮因此也没间距 —— 两件事都在 `app.css` 里单独补了规则，**别再往 `.el-button` 上写全局 margin**。
- **切后台回来预览变白**：移动端会丢 canvas 的后备存储、丢 SVG 里 `<image>` 的解码结果。`onActivated` 只管路由切换，**切后台不触发**。三个工具页都补了 `visibilitychange` → 回前台重绘 canvas / 换 `<svg>` 的 key 重建。
- **字体 URL 不要挂时间戳**：字体十几兆，`?t=` 等于每次进页面都绕缓存重下。只在「用户点一下重试」时加 `bust`。
- **站点图标用相对路径**：`public/` 下的引用写 `./icons/…`，写 `/favicon.ico` 在 `base: '/adventurer-handbook/'` 这种子路径部署下会跑到域名根、必然 404。

### 清单与工作区（死规定）

- **清单只改一处**：永远直接编辑 `<仓库>/reorg-list.txt`，**不在工作区新建清单副本、不建 `lists/` 之类的目录**。预演可以 `cp` 到 `/tmp`，跑完即弃。
- **清单不进回复正文**：长内容一律落盘到仓库那份清单里，回复只说改了什么、要跑什么。
- **改清单之前先 fetch，改完之后别再 reset**：`git fetch origin main:refs/remotes/origin/main --force` + `git reset --hard origin/main` 必须在**动笔之前**做完；清单写好（还没提交）之后再 `reset --hard`，会把清单一起冲掉，接着就会拿着旧基准出下一版（2026-12-03 栽过一次）。
- 工作区只留两样：`EP组件迁移方法论.md`（经验）和 `verify.py`（清单预演器）。**规范与待办一律写进仓库的 `AGENTS.md`**，不要在工作区另放散文件。

### 图标匹配与预览渲染

- **取图必须有超时**：`loadImage()` 现在 6 秒兜底。手机上连接卡住时 `img.onload` / `onerror` 都不会来，Promise 永远 pending —— 症状是「输完名字一直不出图，删一个字重输才出」（重输是新的 Image，碰巧能成）。超时按失败处理：**同一个地址**再试一次（不换源），仍失败就报错。**备用源只由字典条目的 `alt` 标记决定**，不做「失败自动换源」。
- **同一张图并发去重**：`pending[ck]` 共用同一个 Promise。输入框连续 blur 会重复触发，否则多条请求插队、先回来的可能还是旧结果。
- **匹配失败不许静默**：`matchIconInfo()` 把「字典里没有这个名字（nomatch）」和「图没取下来（error）」分开，页面分别 toast。`matchIcon()` 保持原样给批量补齐用（那里静默是对的）。**失败时不要清空已有的图**（老代码 `cell.img = await matchIcon(...)` 就是这个毛病）。
- **预览必须防抖**：`buildGuideSVG` 是 3840×2160 的整串字符串，`v-html` 一换就全部 `<image>` 重新解码。`svgRaw`（computed）+ `svg`（ref，停手 150ms 再赋值），导出前 `flushPreview()`。
- **线条型图标不要描边**：`ui-icons.js` 的 `artifact` 组存的是**完整的一句 `<svg viewBox="0 0 1024 1024">…</svg>`**（`sands` 时之沙 / `goblet` 空之杯 / `circle` 理之冠），里面每一根线都是一条独立的闭合填充带。`inlineIcon()` 原样内嵌成子 `<svg>`，**不描边**：1024 视框里的 `stroke-width` 要乘 `size/1024` 才是视觉宽度（写 12 落在 18 单位的图标上只有 0.2px，只能糊边）；想要「只描最外围、镂空不描」必须先有实心剪影（求并集），这些数据里没有，运行时也做不到。结论：**不描边，放大图标**（`iconSize` 12 → 18 → 16）。
- **`ui-icons.js` 的键名**：`artifact` 用 `sands` / `goblet` / `circle`，`element` 用官方写法 `pyro` / `hydro` / `anemo` / `electro` / `dendro` / `cryo` / `geo` / `none`。**改 `element` 键名要同时改 `elementColors` 的第三列**（它是键的唯一来源），否则元素图标会全空。
- **线条型图标要「外圈」只能靠离线算剪影**：`sandsPad` / `gobletPad` / `circlePad` 是离线算出来的**实心剪影外扩 1px**（把路径光栅化 → 边界灌水灌平线间空隙 → 按圆形结构元外扩 → 取外轮廓 → 道格拉斯-普克简化成 path），画在图标底下：外面露出一圈 1px 金边，图标内部的镂空也被金子填满。配套的 `sandsBox` / `gobletBox` / `circleBox` 是墨迹包围盒，`inlineIcon()` 按墨迹中心反推绘制原点（这三个图形在 1024 框里本来就不居中：沙漏偏下 19、杯偏下 34、冠偏左 7 偏上 22）。**别改用 `stroke` 或 SVG 滤镜**：`stroke` 会沿每一根线描（连同镂空边缘），`feMorphology` 那套在 Safari 上导出时不可靠。垫片按 `iconSize = 16` 折的 1px，改 `iconSize` 会按比例缩放。

## 九、待办：图片处理功能拆分

状态：**只记录，不动代码**。等图标匹配这批稳定后单独开一批，细节走「我问 → 你答」再出清单。

- **背景修改** `background` 保留，但只服务角色头像 / 武器 / 圣遗物：加文本输入框从字典匹配图片，星级颜色与渐变也走字典；保留点预览框手动上传、手动改星级。
- **双图羽化** `blend` 删除。
- **对位裁切** `overlay` 全功能保留：缩放 100 = 短边占满画布对应边，另加旋转角度拖动条。
- **图层拼接** `collage` 保留。
- **武器展示卡 / 武器图标 / 成就制作** 独立出去（属于「创造图片」而不是「修改图片」）。
- 全站通用：有 alpha 通道的地方，**预览**画灰白棋盘格，导出仍是真透明。
- 顺带要修的旧账：旧页 `TOOL_LIST` 只有 6 条而 SPA `router.js` 写了 7 条（`weapon-icon` / `weapon-card` 的拆分）；旧页没有任何 `postMessage`，抽屉里点子工具切不动页、高亮也不跟随；「图层拼接」与「高清图层拼接」名称不统一。缺的旧 HTML 由用户补交。
