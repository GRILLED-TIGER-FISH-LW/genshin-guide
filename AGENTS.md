# 给 AI 助手的维护手册

> 读完本文件，简单确认即可，**等我下指令**。不要主动给方案或改代码。
> 只记规则、约定、诊断与踩坑结论；过程和历史留在 `CHANGELOG.md`。

## 〇、每次改动的铁律

0. **顺序固定**：同步 GitHub → 过 skill → 读 `铁律.md` / 本文件 / `CHANGELOG.md` / `README.md` → 给方案等确认 → 一次改完 → 一次构建 / 核查 → 一份清单。
1. **先对齐 GitHub**：`git fetch` 以远端 `main` 为基准并记下 SHA。
2. **过一遍 skill**：读相关 `SKILL.md`；需要新能力再用 find-skills 查，不盲目安装。
3. **一批做完**：不截图、不做图片处理；不重复读同一段；不为小改动反复全量验证。先想清楚再动手。
4. **同步文档**：`README.md`（用户可见行为变了）、`CHANGELOG.md`（每天记）、`AGENTS.md`（约定变了）。
5. **自检写进清单 `CHECKS`**，Actions 构建通过才算完成。
6. **一次只改一个仓库**；跨仓库等前一个合并后再做，除非用户要求一起。
7. **文档不是可选项**；但不写流水账。

### 文档硬要求

- **README**：统一主流结构 —— 标题 + 简介 / 在线地址 / 功能 / 工具说明 / 技术栈 / 项目结构 / 本地开发 / 部署 / 数据与共享文件 / 文档 / 致谢。不用旧版 emoji 大段落。
- **CHANGELOG**：时间倒序；当前月按天（一天一条，同天合并），今年之前按月「YYYY 年 M 月」，往年按年「YYYY 年」；每条只写 **起因 / 经过 / 结果** 三行（各一行），不写子条目和「补充」段；历史也按此整理。
- **AGENTS**：只留浓缩规则、约定、诊断与经验，一条经验一行，不写日期、批次经过和故事；历史批次只留在 `CHANGELOG.md`。

### 安全底线

- 用户输入 / 字典文本进 DOM 前必须转义（`innerHTML` / `v-html`）。
- 不执行不可信 JS；导入 JS 数据先确认并校验文件头，后续再考虑沙箱。
- 文件名 / URL 参数消毒：去掉 `/ \ : * ? " < > | # %`，URL 用 `encodeURIComponent`。
- `postMessage` 用明确 origin，接收端校验 `e.origin`。
- `new Function` 只允许用于构建期固化常量（`?raw` 内置文本）。

## 一、环境约束

| 约束 | 后果 |
|---|---|
| 我**只用手机**操作 GitHub 网页端 | 方案不能依赖命令行；改文件只能整体覆盖 |
| 我**看不到 Console** | 出错只能靠页面现象、UI 反馈、导出结果判断 |
| 我**没有本地构建环境** | 构建靠 GitHub Actions，改完必须等部署 |
| 排查靠**截图 + 粘贴文本** | 报错必须能被「看到」，否则无法定位 |

**推论**：所有方案要满足「手机上能贴、出错能看见、失败能回退」。

## 二、协作流程

1. **先给方案，我确认后再给代码。**
2. **一次给 3 到 4 个完整文件**，每个文件必须完整、4 个反引号包裹。
3. 改动前说清：动的是**共享层还是本地文件**、影响范围、**要不要同步另一个仓库**。
4. **不记流水账**：只说做完了什么，不写过程。
5. 文档里**不嵌套三反引号**（外层发我时用 4 个），内层代码块用 4 空格缩进。
6. **定位改动**：1 处 1 行内 → 给文件名 + 完整一整行 + 共几处；2 处以上或一整块 → 给全文；机械改动 / 大删除 → 写清单。
7. **纪律**：grep 原文**不要用 `head` 截断**；自检查**实际行为**，不要查名字（新文注释里顺手写被检查字符串会卡住自己）。

## 三、当前架构

单一 Vue SPA，**全部工具都在 SPA，没有 iframe 工具页**（`public/tools/` 留旧源码不挂路由；`FrameLayer` 与 `gg-shared-path-fix` 为以后搬迁保留）。

    ├── index.html              主题预置 + 加载守卫 + 旧 hash 归一
    ├── src/
    │   ├── main.js router.js App.vue
    │   ├── styles/             tokens.css（令牌唯一真源）· base.css · app.css
    │   ├── components/         通用控件与外壳
    │   ├── composables/        useTheme · useToast · useData · useImageDict · useIconLib
    │   ├── lib/                纯引擎：videoCover · collectionCover · guideChart · guideConsts
    │   │                       guideStore · assets · fileName · fonts · dict-core · ink
    │   └── views/              Home · CharacterGuide · ImageDict · VideoCover · CollectionCover
    │                           ArtCrop · Achievement
    ├── public/                 整目录照搬进 dist（不走打包）
    │   ├── shared/             ui-icons.js · image-dict.js · image-loader.js
    │   ├── tools/              旧工具页源码（不挂路由）
    │   ├── data/  fonts/  images/  saves/characters/
    └── scripts/dict-audit.mjs  图片字典静态核查

### 路由与外壳

- `router.js` 的 `TOOLS` 是**唯一真源**（首页卡片、侧栏、顶栏标题、iframe 地址都从它推）。`component` = 已搬进 SPA；`frame` = 旧 iframe 页（目前没有）；`subtools` = 子工具。
- **全部路由组件静态 `import`（单包）**：动态 `import()` 点菜单才去拉分块，国内网络下就是「菜单点不动」。
- `FrameLayer` 根节点必须 `pointer-events-none`，只有显示的帧和遮罩是 `auto`；`postMessage` 只发同源、接收校验 `e.origin`。
- `App.vue` 的 `RouterView` 套 `KeepAlive`，搬进来的视图必须常驻。
- 每条 `path` / `redirect` 必须以 `/` 开头（否则 `createRouter()` 抛错白屏）。

### 跨仓库依赖

- **只有单向**：`adventurer-handbook` → 本仓库 `public/shared/image-dict.js` 与 `image-loader.js`（那边 4 个页面按绝对 URL 读，后续改为构建期内置）。
- **反向禁止**：本仓库不依赖 `adventurer-handbook`；图标只来自本仓库 `ui-icons.js`。
- 图片字典页图标键仍叫 `nav.iconEditor`（与另一仓库共用键名）。

### 离线兜底

- `image-dict.js` / `image-loader.js` / `ui-icons.js` 都用 `?raw` 打进主包；`useData.js` 的 `loadImageDict()` / `loadSharedScript()` 先走网络（6 秒超时），失败就 `new Function(raw)()` 执行内置文本。
- 成功打开一次后，切菜单、载入字典、取图标都不再请求 GitHub Pages。主包约 330 KB（gzip）。

## 四、实现约定

### 共享层（改这些要两个仓库一起改）

| 文件 | 说明 |
|---|---|
| `src/styles/tokens.css` | 令牌唯一真源，**与另一仓库逐字节相同** |
| `src/components/Btn.vue` | 档位 `sm/md/lg`；变体 `primary/secondary/ghost/danger/float/float-danger`；纯图标 `square` + `#icon` 插槽 |
| `src/components/{Field,Dropdown,Seg,Radios,Slider,Modal,Icon}` | 表单与控件 |
| `src/components/{PreviewFrame,DockCta}` | 预览框（比例可选，默认 16:9 + 棋盘格 + 工具栏 + 点空白淡出）、底部悬浮主操作 |
| `src/components/{AppNav,AppDrawer,FrameLayer,ToastHost,SyncReport}` | 应用外壳 |
| `src/lib/{fonts,assets,fileName}.js` | 字体清单与安装 / 资源层与下载（文件名消毒）/ `safeFileName()` |
| `public/shared/image-loader.js` | `getPath` / `match` / `load` / `openPicker`；写 `innerHTML` 的文本必须转义 |

**先看有没有现成的**：控件一律用共享层，不新写本地样式、不用浏览器原生外观。

### 页面与视觉约定

- **首页卡片**：半栏 `el-col :span="12"`；`:gutter="12"`（只吃 number），垂直补 `row-gap`；卡片 132px；标题与描述各 `line-clamp: 2`；描述 ≤ 12 个汉字。
- **滑块**：只用 `SliderRow.vue`；数字框宽度 = 最长位数 × 7px + 36px；不用 `el-slider` 的 `show-input`。
- **预览框**：默认 16:9，非 16:9 的工具传 `W / H`；白灰棋盘格底纹；没内容必须透明，视频封面 `#1c1c22` 是设计例外。
- **图标**：功能图标用 Element Plus，内容标识用 Solar（`src/icons/solar.js`，linear 常规、bold 强调）。
- **EP 无对应物、故意自造**：背景图缩略图按钮、`PreviewFrame`、底部悬浮层、隐藏 `<input type="file">`。
- **窄屏分栏**（列表 ↔ 表单）：清空选中时必须切回列表；返回按钮放最外层。
- **令牌**：Claude 七色（Dark `#141413`、Light `#faf9f5`、Mid Gray `#b0aea5`、Light Gray `#e8e6dc`、Orange `#d97757` accent、Blue `#6a9bcc` info、Green `#788c5d` success）+ Notion 几何（控件 8px、卡片 12px、胶囊只给页签 / 徽章）。中间色只在两纯色间混并标比例；`danger` / `warning` 单独留；不写裸 hex。
- **选中态全站一套**：`accent-soft` 垫色 + `accent-strong` 文字（抽屉加 2px `accent` 竖条）。深色靠 `[data-theme="dark"]` 变量覆盖，不用 `dark:`。
- **凹槽表面**复用 `--color-sunken`（暗色下比 surface 亮一档）；**控件跟所在面同色**（卡片里用 `--color-surface` + 描边）；EP 变量盖在组件选择器上，不写 `:root`。列表缩略图 40px，备选 32px。
- **高度**：工具栏 / 列表行 `sm` 36px；页内表单 / 弹窗 `md` 40px（窄屏）· 36px（宽屏）；底部主操作 `lg` 48px（仅 `DockCta`）。
- **焦点**：`focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent`；容器裁 outline 用负 offset；程序化聚焦容器用 `focus:outline-none`。
- **禁用**：`backdrop-filter`；颜色属性 `transition`（只允许 transform / opacity / box-shadow）；裸 `1fr`（用 `minmax(0, 1fr)` 或 `grid-cols-*`）；单独 `outline-none`；布局 `margin`（用 `gap`）；从外面 `!` 覆盖组件档位。
- **状态类**：`.is-active` / `.is-open` / `.is-visible` / `.hidden`；业务状态用 `.is-biz-hidden`。UI 文案不写具体数字，除非来自数据。

### 加载与数据

- **进 IndexedDB 前必须深拷贝**：`reactive` 直接 `put()` 会 `DataCloneError`，用 `JSON.parse(JSON.stringify(toRaw(data)))`。
- **草稿只存「怎么找回来」**：字体字节 / 大图 base64 不进草稿，只存名字 / 文件名，进页按名重取；读写字段要对上。
- 动态资源走 `?t=`，路径用 `import.meta.env.BASE_URL + 'shared/…'`；**字体 URL 不挂时间戳**，只在手动重试时加 `bust`。
- `loadGlobalScript()` 给运行时脚本 URL 自动追加 `?t=Date.now()`（已有 `t=` 不重复）；字典 / 图片加载器 / 图标 / 共享脚本都走它，不要另建 `<script>` 绕过（否则旧缓存会和新数据不匹配）。
- 图标走构建期虚拟模块：`virtual:gg-icons` ← `ui-icons.js`（只收 `<svg` 开头，键 `组.名字`）；`virtual:gg-image-lib` ← `image-loader.js`（只取 `STAR_COLORS`）。`element` / `artifact` 是 1024 视框，`Icon.vue` 装不下，用时要自己套 `viewBox`。
- **运行时全局**：`window.IMAGE_DICT` / `window.IMAGE_LIB` 只经 `useData.js` 载入，`window` 不外溢。`useIconLib.js` 故意不带 `image` 字样。
- **IDB 名字不能改**：`video_cover_db` / `video_state`、`collection_state`、`icon_dict_editor_v4`、`genshin_card_db_v5` / `card_store` / `current_state`。
- **字典是角色数据唯一真源**：序号、立绘、名片、头像都从字典取。

### 图片字典的数据模型

- **五类**：角色 / 圣遗物 / 武器 / 怪物 / 周刷 Boss（`weekly`）。
- **识别码**：角色 = 中文名（空退 `en`，最后退头像代号）；武器 / 圣遗物 = 编号；怪物 / 周刷 Boss = 代号。
- **地址 = 规则 + 代号**：`config[分类]` 主源 `prefix` / `ext`，备用源 `alt`；`card` / `art` 各有规则（名片不能拿头像规则拼）。
- **链接只存 `key` / `file` / `url`**：`dict-core.js` 的 `classifyLink()` —— `UI_…` 前缀或裸代号 → key；路径含 `images/gi/{avatar,art,backgrounds,weekly}/` → 只存文件名；其他 → url。字典里不存完整链接。
- **字段**：`name` / `order` / `star` / `en` / `url` / `alt` / `lock` / `card` / `art` / `bg` / `sub` / `title` / `file`。`bg` 无自动源只认手填；槽位由 `slotsOf(type)` 定。`lock: true` 同步整条不碰，否则按槽位算（带 `url` / `alt` 留用户的，名字 / 星级 / 序号跟源）。`sub` / `title` 手填，`title` 多行用 `escJsLines`。
- **仓库图**：`config[type].folder` 定文件夹，条目只写 `file`；`virtual:gg-repo-images` 扫 `public/images/gi/{avatar,art,backgrounds,weekly}`；`fileOk()` 只认清单里存在的文件，失效自动回退 `key`。
- **旅行者一家按名字整体锁定**：`isTravelerName()` 覆盖「旅行者」及「旅行者·…」全部变体；源匹配跳过、不删不改不补；头像统一 `file: "旅行者.webp"`，名片 key 各自维护。查字典前补「名字·元素」只在一图流做（`guideStore.dictNameWithElement()`）。
- **导出格式逐字不能变**（两仓库共读）；老格式载入自动归一；星级底色与 `applyBackground` 一致。
- **`folder` 空键不能导出成裸键**：判定正则写 `/^[a-z]+$/`；改完跑 `node --check public/shared/image-dict.js`。
- **每次 Reorg 跑 `scripts/dict-audit.mjs`**（条目数 / `file` 是否在清单 / `key` ASCII / 旅行者完整）。

### 字典编辑器

- `init()` 读不到草稿自动 `loadDict()`；`exportDict()` 拦住 0 条与无识别码行；`serializeDict` 的 `.filter(identOf)` 别删。
- **选中存行对象引用（`activeRef`）**，不按识别码找。
- **序号 = 位置**：新增排末尾，改成 N 插到第 N 位，上下移 ±1；怪物 / 周刷用 `placeSeq`（整列重编 1…N），角色用 `shiftSeq`（只挪中间段，旅行者共用序号 1），武器 / 圣遗物序号是编号不参与。
- **同步**：新角色追加（`order = max + 1`）；已有角色 `name` / 头像 `key` / `card.key` / `star` 差异记 `conflicts` 弹窗确认；`order` 永远不跟源；`en` 跟源；空字段直接补；永不删除。怪物 / 周刷不同步源；武器立绘跟头像同代号，`ensureArt()` 覆盖新增 / 粘贴 / 同步 / 换代号，且同步新建武器必须带 `art`。
- **diff 按识别码**（`identOf`），不要拿 `row.key` 当 Map 键（同图标武器代号不唯一）。
- **图源自检默认收起**，点开才跑。**「全是无图」先跑它**：地址为空 = 整块空白；`net` = 请求没发出；`http` = 服务器到了没给图（再用 `no-cors` fetch 区分）。
- 链接化简时 `tidySrc()` 要同时写回 `o.key`；`alt` 只由界面勾选控制；新增后选中新行。

### 绘制与导出

- **导出 SVG 是独立文档**：字体用内嵌 `@font-face`（克隆节点里用 `createElementNS` 塞 `<defs>`）；大字体先出 320×180 小图预热。
- 文字度量写进 computed 的要读 `fonts.fontRev`（装 / 卸字体时自增）。**文字按墨迹不按字身框**：`ink.js` 是唯一入口（`inkBox` / `inkBlock` / `inkDy` / `baselineForTop`）；`dominant-baseline="middle"` 取 x-height 一半会偏。一图流 `guideChart.js` 内联等价实现，动它时改成引 `ink.js`。视频封面主副标题 / 签名栏故意用显式基线。换字体 `clearInk()`；多行共用 asc。
- **成就制作坐标**：`x` = 文字左端，`y` = 墨迹顶；回车多行共用 x，第一行墨迹顶 = y，往下按 `字号 × lineH`。
- 预览：视频 / 合集封面用真 `<svg>` 克隆导出；一图流引擎拼字符串、`v-html` 预览、导出克隆 DOM。预览防抖：`svgRaw` + 150ms 后赋 `svg`，导出前 `flushPreview()`。
- 导出前图片洗成 `dataURL`；倍数：封面 / 一图流 3 倍（3840×2160），合集 2560×1440；模糊层半分辨率 + JPEG + 按「图 + 参数」缓存。
- 视频封面的过渡模糊条 = 「背景 + 中层以下所有元素」按真实几何合成后再模糊压暗（`blurScene`）；所有中层以下图层先对左边缘做 smoothstep 羽化（`featherFor`）融进背景1，再交给背景2 压暗模糊；Boss 攻略的底座与头像 `underMiddle: false` 浮在过渡条上方，不参与合成 / 羽化；无立绘时只模糊背景；导出前先 `ensureStrip()` + `nextTick()`。
- 视频封面切模式（`applyMode`）一律清掉模式专属资源（`characterArt` / `bossAvatar` / `bg` / `floatImg`）并按新模式 `applyModeLocks`；清空配置保留当前模式和锁定文本 / 字号，只有自定义模式的可编辑项会被清空。
- **导出名**（日期 `YYYYMMDD`，过 `safeFileName()`）：一图流 `001.兹白_20261207.png`（编号取 `order`），配置 JSON 同名；视频封面两条副标题 `_` 拼 + 日期；合集封面主标题 + 副标题 + 日期。点号只用于「编号.角色名」。
- 视频封面状态字段名与旧版逐字一致，IDB 草稿与旧配置 JSON 要能原样读入。

## 五、诊断套路

### 白屏

① `Settings → Pages → Source` 必须是 `GitHub Actions`；② `vite.config.js` 有 `base: '/genshin-guide/'`；③ 清缓存（Pages HTML 约 10 分钟，加 `?t=1`）。

`index.html` 守卫 4 秒未渲染会把脚本路径打上屏：带 `/genshin-guide/assets/` = 产物没部署；只有 `/assets/…` = base 配错；是 `/src/main.js` = Pages 源没切。

### 部署失败

`Actions` → 红 workflow → `build` → 红步骤 → 拉到最底。

| 关键词 | 原因 |
|---|---|
| `Could not resolve "../components/X.vue"` | 文件没建 / 放错 / 大小写错（Rollup 一次只报一个） |
| `Cannot use import statement outside a module` | `package.json` 少 `"type": "module"` |
| `Get Pages site failed` | Pages 源不是 GitHub Actions |

只 `deploy` 红、`build` 绿：`in progress deployment` 等 run 结束，Pages Source 切走再切回，仍不行删 `github-pages` 环境重建；`Artifact not found` 用 `Re-run all jobs` 或手动 Run workflow。

### 「改了没效果」/ 样式没生效

- 先搜独特标记确认文件真更新；不带 `?t=` 可能是缓存；部分生效先看 Actions 是否绿。
- 挂内置组件的自定义类要带组件前缀提权（`.el-text.ah-text-gap`），EP CSS 晚于 `app.css`。
- 同元素两个同属性 utility 谁赢看生成顺序 → 让它们互斥。
- `Dropdown` 根节点自带 `w-full` → 外定宽容器。手写 `var(--color-x)` 没 utility 用到 → Tailwind 不输出。
- 整页横向溢出 → grid 容器加 `grid-cols-1`。`inheritAttrs: false` 的组件 `class` 会落内部元素（`Field` 已特殊处理）。
- 危险色图标按钮补 `border border-danger/30`（两处以上抽 `DEL` 常量）；悬浮按钮用 `Btn` 的 `float-danger`。

### 点了没反应 / 图标 / 字体 / 手机

- 全站点不动：`FrameLayer` 根节点必须 `pointer-events-none`。
- 图标：key 驼峰带组名（`ui.` / `nav.` / `app.`）；取不到只渲染空白；`element` / `artifact` 1024 视框。线条图标**不描边**，`inlineIcon()` 原样内嵌，外圈靠离线剪影垫片，别用 `stroke` / SVG 滤镜。`element` 键名同时是 `elementColors` 第三列来源，改名要一起改。
- 字体：`@font-face` 家族名与 `font-family` 一致；预览靠 `document.fonts`、导出靠内嵌 `@font-face`；带空格加引号；字体字节不进草稿。
- 手机卡住：窄屏清空选中要切回列表，返回按钮放最外层。

## 六、清单式 Action

机械改动交给 `.github/workflows/reorg.yml`，清单写仓库根 `reorg-list.txt`。五段（`== 段名 ==`）：

| 段 | 格式 |
|---|---|
| `MOVES` | `旧路径 -> 新路径` |
| `EDITS` | `### 文件路径` + `<<<<` 原文 `>>>>` + `<<<<` 新文 `>>>>`（原文逐字且唯一） |
| `NEWS` | 新建文本文件：`### 路径` + `<<<<` 全文 `>>>>`（已存在即中止） |
| `DELETES` | 一行一个路径 |
| `CHECKS` | 一行一条命令，非 0 即中止并打印输出 |

- 顺序：`MOVES → EDITS → NEWS → DELETES → CHECKS → 构建 → 推送`；自检在 `git add -A` 前跑。
- 清单头写仓库、基准 SHA、`# 清单名：xxx`；名字只允许 `[A-Za-z0-9._-]`，Run workflow 时 `batch` 留空自动读。
- 解析：多行块走 python；`###` 只在标记区外当块头；`EDITS` 段里不要写 `#` 注释行。
- 失败即中止：找不到原文、原文出现多次、NEWS 已存在、CHECKS 非 0。
- MOVES 不建父目录：`mkdir -p … && mv …` 放 CHECKS 第一条（用 `mv` 不用 `git mv`）。
- 不改 `reorg-list.txt` 自己；只推 `reorg-<名字>`，永远不碰 main；`workflow_dispatch` 只能触发默认分支已有 workflow。
- 跑法：改清单 → 提交一次 → Actions → Reorg → Run workflow（batch 留空）→ 验收 `https://github.com/GRILLED-TIGER-FISH-LW/genshin-guide/compare/main...reorg-<名字>` → PR → Merge → 删分支。
- 只适合机械改动；省成本：抓文件只抓要改的行、一次 ≤ 60 行、不打印整文件 diff、本地验证最多一次。

## 七、经验

- 数据 / 字典更新后刷新页面仍是旧版，先查加载 URL 是否带 `?t=`；统一走 `loadGlobalScript()`。
- 文字按墨迹定位；字体装 / 卸后 `clearInk()` + 自增 `fontRev`；多行共用 asc。
- 导出前洗 dataURL、字体内嵌 `<defs>`、先小图预热；预览防抖；后台回来重绘（`visibilitychange`）。
- 武器 / 圣遗物键是编号，真实代号在 `key`；拼地址与匹配按 `name` 和 `key`；角色键是中文名，别拿键当代号。
- 新增后选中新行；怪物没有可查编号，用代号当身份；`sub` 只认手填。
- 取图 6 秒超时，同地址重试一次（不自动换源）；并发同图共用 Promise；备用源只由 `alt` 决定；失败别清空已有图；区分「字典没有」与「图没取下来」。
- 字典文本写 `innerHTML` 前必须转义。
- 给清单前对齐 SHA；沙箱命令套 `timeout`（默认 30 秒）、输出 ≤ 90 行。
- 清单不进回复正文；只改仓库根那一份，不在工作区建副本；工作区只留 `铁律.md`、`EP组件迁移方法论.md`、`verify.py`。
- 改清单前 `fetch` + `reset --hard origin/main`，清单写好后别再 reset。
- `public/images/<游戏>/<类型>/`；文件名即显示名（`原神.png`）；`virtual:gg-assets` 扫 logos 与 fonts，别用 `import.meta.glob`（URL 带哈希会断）；站点图标用相对 `./icons/…`。
- `el-button` loading 会撑爆固定宽度按钮，别写全局 margin；`el-collapse` 标题只放短状态，长结论放正文并加 `px-3` / `min-w-0` / `break-words`。
- `assets.js` 是资源层正本；`videoCover.js` / `collectionCover.js` 仍各留旧 `loadImage` / `urlToDataURL` / `download`，动时删掉改引。
- 合集封面草稿仍把字体几兆 base64 写进 IDB，动 `CollectionCover.vue` 时改成只存文件名 + 重取。
- `ToastHost` 的 `role="status"` + `aria-live="assertive"` 两仓库一致（故意保留）；`tokens.css` 必须逐字节相同；`adventurer-handbook` 的 `Btn.vue` 缺 `lg` / `float` / `float-danger`（用到再同步）。
- 图片响应会被图源按长缓存保存（yatta 约半年、hoyoverse 一年），VPN / 代理拦截页一旦进缓存就会持续无图：`image-loader.js` 失败重试第二次、字典缩略图 `@error` 重试、自检 `probeImg` 都要带 `?t=`；`data:` / `blob:` 地址不能拼查询串。

## 八、待办

- **图片处理剩余**：背景修改（`background`）、图层拼接（`collage`）源码在 `public/tools/image-tools.html`；双图羽化（`blend`）决定删掉；搬哪几个待定。立绘裁切与成就制作已是 SPA 组件。
- **旧工具页**：`public/tools/*.html` 三份故意留着（源码只此一份）；确定不要后连同 `FrameLayer`、`gg-shared-path-fix` 一起删。
- **合集封面草稿**：字体字节进 IDB 待改。
- **`adventurer-handbook` 后续**：`Tales.vue` 的分隔符 `·` 遇「旅行者·冰」会多一段；编辑器 JS 导入加确认 + 文件头校验；字典与 `image-loader.js` 改为构建期内置；README / AGENTS / CHANGELOG 同步重写。
- **`videoCover.js` / `collectionCover.js`**：清掉重复资源函数，统一从 `assets.js` 引。
