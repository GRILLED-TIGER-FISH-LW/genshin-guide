/* 图片字典的纯逻辑：不依赖 Vue / window，编辑器、迁移、核查脚本共用。
 * -------------------------------------------------------------------------
 * 三个约定，改之前先看这里：
 *   ① 条目里只存 key（源代号）或 file（仓库文件名），**不存完整链接**。
 *   ② 仓库图必须能在构建期清单里找到；找不到就当它不存在，回退到 key。
 *   ③ 名字以「旅行者」开头的行全部手动维护，源匹配不删、不改。
 */

/* 真正的图标代号：ASCII（Ambor / Sword_Blunt / 10001_4）。
   角色的字典键是中文名，别再拿它当头像代号去拼源地址。 */
export const isCode = (s) => /^[A-Za-z0-9_]+$/.test(String(s || ''))

/* 旅行者一家：旅行者 / 旅行者·冰 / 旅行者·风 / 旅行者·岩…… 全部锁定 */
export const isTravelerName = (s) => /^旅行者(?:·|$)/.test(String(s || ''))

/* 从任意链接里认出仓库图：GitHub Pages / raw / blob / 相对路径都行。
   返回 { folder: 'avatar'|'art'|'backgrounds'|'weekly', file } 或 null。 */
export function repoFileOf(input) {
  const raw = String(input || '').trim().replace(/\\/g, '/')
  if (!raw) return null
  const path = raw.split(/[?#]/)[0]
  const m = path.match(/(?:^|\/)(?:public\/)?images\/gi\/(avatar|art|backgrounds|weekly)\/([^/]+)$/)
  if (!m) return null
  let file = m[2]
  try {
    file = decodeURIComponent(file)
  } catch {
    /* 坏的 % 编码就按原样用 */
  }
  if (!/\.[a-z0-9]+$/i.test(file)) return null
  return { folder: m[1], file }
}

/* 某一格最终该用哪一类：
   file（仓库图，且清单里真有这个文件） > url（手填死链） > key（源代号）。
   传进来的 fileOk(type, slot, file) 由编辑器按「类型 + 槽位 + 清单」判断。 */
export function pickSlot(o, fileOk) {
  if (!o) return { kind: 'empty' }
  if (o.file && fileOk(o.file)) return { kind: 'file', file: o.file }
  if (o.url) return { kind: 'url', url: o.url }
  if (isCode(o.key)) return { kind: 'key', key: o.key, alt: !!o.alt }
  return { kind: 'empty' }
}

/* 链接分类：
   · key   —— 带 UI_… 前缀 / 裸代号（yatta 域名顺手记 alt）
   · file  —— 仓库图，slot 由链接里的文件夹决定
   · url   —— 既不是源、也不是仓库
   · invalid —— 认出了仓库文件夹，但当前分类没有这个槽位 / 清单里没这个文件
   codeFrom / slotForFolder / fileOk 由编辑器传进来，避免这里再抄一套规则。 */
export function classifyLink(input, { type, slot, codeFrom, slotForFolder, fileOk } = {}) {
  const s = String(input || '').trim()
  if (!s) return { kind: 'none' }

  /* 只有「带 UI_… 图标前缀」或「整串就是一个裸代号」才按 key；
     普通网址哪怕最后一段是 ASCII，也不能当代号 */
  const hasIconPrefix = /UI_[A-Za-z]+_/.test(s)
  const bareCode = !/[/.]/.test(s) && isCode(s)
  if (hasIconPrefix || bareCode) {
    const code = codeFrom ? codeFrom(s, type, slot) : ''
    if (code && isCode(code)) {
      return { kind: 'key', key: code, alt: /gi\.yatta\.moe/i.test(s) }
    }
  }

  const repo = repoFileOf(s)
  if (repo) {
    const target = slotForFolder ? slotForFolder(type, repo.folder) : null
    if (target == null) {
      return { kind: 'invalid', reason: `这是 ${repo.folder} 文件夹的图，当前分类没有这个槽位` }
    }
    if (fileOk && !fileOk(type, target, repo.file)) {
      return { kind: 'invalid', reason: `仓库里没有 images/gi/${repo.folder}/${repo.file}` }
    }
    return { kind: 'file', slot: target, file: repo.file }
  }

  if (/^https?:\/\//i.test(s) || s.startsWith('//')) return { kind: 'url', url: s }
  return { kind: 'none' }
}
