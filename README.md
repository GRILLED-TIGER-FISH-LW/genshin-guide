# 原神攻略工具集

纯前端的《原神》攻略图制作工具集：角色一图流、视频 / 合集封面、图片字典、立绘裁切与成就卡片。所有处理都在浏览器本地完成，不上传数据。

## 在线地址

<https://grilled-tiger-fish-lw.github.io/genshin-guide/>

## 功能

- **角色一图流**：按角色生成 1280×720 的培养材料图，支持配队、武器、圣遗物、词条与立绘，导出 3 倍 PNG。
- **封面制作**：视频封面（四种模式）与合集封面，支持自定义背景、字体、标题与副标题。
- **图片字典**：角色 / 武器 / 圣遗物 / 怪物 / 周刷 Boss 的图片字典编辑器，支持从源匹配、仓库图、导出 `image-dict.js`。
- **图片处理**：立绘裁切（对位裁切）与成就卡片制作。

## 工具说明

- **首页** `#/`：功能卡片入口与主题切换。
- **角色一图流** `#/character`：选择角色与配队、武器、圣遗物、词条，预览后导出 PNG 或配置 JSON，也可读写在线存档。
- **图片字典** `#/image-dict`：维护五个分类的图片条目，支持源匹配、仓库图、图源自检与导出 `image-dict.js`。
- **封面制作** `#/video-cover/video`（视频封面）、`#/video-cover/collection`（合集封面）：自选背景与字体，导出 PNG 或配置 JSON。
- **图片处理** `#/image-tools/crop`（立绘裁切）、`#/image-tools/achievement`（成就制作）：画框对齐裁切与成就卡片排版。

## 技术栈

- Vue 3 + Vite + vue-router（hash 路由）
- Element Plus（按需引入）
- Tailwind CSS 4
- 纯静态部署，无后端；草稿存 IndexedDB / localStorage

## 项目结构

```text
index.html                  入口：主题预置、加载守卫
src/
  main.js router.js App.vue
  styles/                   tokens.css / base.css / app.css
  components/               通用控件与应用外壳
  composables/              useTheme / useToast / useData / useImageDict / useIconLib
  lib/                      绘制、导出、存档引擎与字典纯逻辑
  views/                    Home / CharacterGuide / ImageDict / VideoCover /
                            CollectionCover / ArtCrop / Achievement
public/
  shared/                   image-dict.js / image-loader.js / ui-icons.js
  images/ fonts/ saves/     本地素材、字体、在线存档
  tools/                    旧工具页源码（不挂路由）
scripts/
  dict-audit.mjs            图片字典静态核查
```

## 本地开发

要求 Node.js 20+。

```bash
npm install
npm run dev
npm run build
npm run preview
```

## 部署

默认构建到 GitHub Pages 子路径 `/genshin-guide/`；换到根域名（EdgeOne / Cloudflare 等）时设置环境变量：

```bash
SITE_BASE=/ npm run build
```

## 数据与共享文件

- `public/shared/image-dict.js`：图片字典，是两个仓库共用的唯一真源；修改后导出并跑 `node scripts/dict-audit.mjs`。
- `public/shared/image-loader.js`、`ui-icons.js`：图片加载器与图标数据，构建时会打进主包做离线兜底。
- 运行时加载的共享脚本与字典 URL 统一带 `?t=时间戳`，更新文件后刷新页面即可生效；图片加载失败会自动带时间戳重试一次，图源自检探测也带时间戳，避免复用浏览器缓存的坏响应。
- 角色一图流的在线存档在 `public/saves/characters/`，文件名格式为 `NNN.角色名.json`。

## 文档

- [AGENTS.md](AGENTS.md)：维护约定、架构说明、诊断与经验。
- [CHANGELOG.md](CHANGELOG.md)：更新记录。

## 致谢

- 中文名与图鉴数据：[Project Amber](https://gi.yatta.moe)、[lunaris](https://lunar.is)
- UI 图标：[Fluent UI System Icons](https://yesicon.app/zh-Hans/fluent)
- 元素 / 圣遗物图标：iconfont 原神图标库（作者：SwordMasterJS）
