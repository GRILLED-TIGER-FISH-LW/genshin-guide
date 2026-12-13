import { createRouter, createWebHashHistory } from 'vue-router'
import Home from './views/Home.vue'
/* 全部静态引入：不分包。GitHub Pages 在国内时好时坏，分包一被墙
   就是「菜单点不动」—— 点一下才去拉那个分块，拉不到就什么都不发生。
   打进主包后，只要页面成功打开过一次，之后菜单、字典都不用再联网。 */
import CharacterGuide from './views/CharacterGuide.vue'
import ImageDict from './views/ImageDict.vue'
import VideoCover from './views/VideoCover.vue'
import CollectionCover from './views/CollectionCover.vue'
import ArtCrop from './views/ArtCrop.vue'
import Achievement from './views/Achievement.vue'

/* =========================================================================
 * 工具清单 —— 唯一真源。
 * 首页卡片、侧栏菜单、顶栏标题、iframe 地址，全部从这里推出来。
 *
 *   key        路由片段（就是旧 hash 名，老书签因此原样可用）
 *   label      工具名
 *   icon       本仓库 shared/ui-icons.js 里的键
 *   frame      工具自己的页面（相对仓库根；构建后由 cp 原样进 dist）
 *   component  已搬进 SPA 的工具：直接用真组件，不再走 iframe
 *   subtools   子工具；带 frame 的各自一个页面，不带的共用父页面（靠 postMessage 切）；
 *              带 component 的已搬进 SPA
 * ========================================================================= */
export const TOOLS = [
    {
    key: 'character',
    label: '角色一图流',
    icon: 'solar:user-id',
    /* 已搬进 SPA：用真组件，不再走 iframe。
       故意不给 frame —— FrameLayer 只认 frame，会自动跳过它 */
    component: CharacterGuide,
  },
  {
    key: 'image-dict',
    label: '图片字典',
    icon: 'solar:book',
    /* 已搬进 SPA：用真组件，不再走 iframe。
       故意不给 frame —— FrameLayer 只认 frame，会自动跳过它 */
    component: ImageDict,
  },
  {
    key: 'video-cover',
    label: '封面制作',
    icon: 'solar:clapperboard-play',
    /* 两个子工具都搬进 SPA 了，自己不再有页面 */
    subtools: [
      {
        key: 'video',
        label: '视频封面',
        component: VideoCover,
      },
      {
        key: 'collection',
        label: '合集封面',
        component: CollectionCover,
      },
    ],
  },
  {
    key: 'image-tools',
    label: '图片处理',
    icon: 'solar:gallery',
    /* 没有自己的页面：两个子功能都是 SPA 组件，
       路由会自动 redirect 到第一个（立绘裁切）。
       「立绘裁切」= 老工具页里的「对位裁切」，2026-12-08 搬进 SPA */
    subtools: [
      {
        key: 'crop',
        label: '立绘裁切',
        component: ArtCrop,
      },
      {
        key: 'achievement',
        label: '成就制作',
        component: Achievement,
      },
    ],
  },
]

/* 工具页的 iframe 由 FrameLayer 常驻托管，路由只负责「当前是哪一个」。
   已搬进 SPA 的工具用自己的组件，这个空组件不产生任何 DOM。 */
const ToolPage = { name: 'ToolPage', render: () => null }

/* 注意：vue-router 强制要求每条 path / redirect 都以 '/' 开头，
   写成 'character' 会在 createRouter() 阶段直接抛错，整个应用起不来。 */
function toolRoutes() {
  const out = []

  for (const t of TOOLS) {
    const subs = t.subtools || []

    for (const s of subs) {
      out.push({
        path: `/${t.key}/${s.key}`,
        name: `${t.key}:${s.key}`,
        component: s.component || ToolPage,
        meta: {
          tool: t.key,
          sub: s.key,
          subLabel: s.label,
          label: t.label,
          icon: t.icon,
          /* 子工具自带页面就用自己的，否则共用父页面；搬进 SPA 的不带 frame */
          frame: s.component ? '' : s.frame || t.frame,
        },
      })
    }

    if (t.frame) {
      out.push({
        path: `/${t.key}`,
        name: t.key,
        component: ToolPage,
        meta: { tool: t.key, sub: '', subLabel: '', label: t.label, icon: t.icon, frame: t.frame },
      })
    } else if (t.component) {
      /* 已搬进 SPA 的工具：自己的组件自己管 DOM，meta 里不带 frame */
      out.push({
        path: `/${t.key}`,
        name: t.key,
        component: t.component,
        meta: { tool: t.key, sub: '', subLabel: '', label: t.label, icon: t.icon },
      })
    } else {
      /* 只有子工具、自己没有页面 → 直接落到第一个子工具 */
      out.push({ path: `/${t.key}`, redirect: `/${t.key}/${subs[0].key}` })
    }
  }

  return out
}

const routes = [
  { path: '/', name: 'home', component: Home, meta: { title: '原神攻略工具集' } },
  ...toolRoutes(),
  { path: '/:pathMatch(.*)*', redirect: '/' },
]

export const router = createRouter({
  history: createWebHashHistory(),
  routes,
})
