#!/usr/bin/env node
/* 图片字典静态核查：每次 Reorg 在 CHECKS 里跑，不联网、不依赖 Vue。
 * 只查「数据本身是否自洽」，不查图源通不通。
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { isCode, isTravelerName } from '../src/lib/dict-core.js'

const ROOT = new URL('..', import.meta.url)
const fileOf = (rel) => new URL(rel, ROOT)
const read = (rel) => readFileSync(fileOf(rel), 'utf8')

const errors = []
const err = (m) => errors.push(m)

const window = {}
new Function('window', read('public/shared/image-dict.js'))(window)
const dict = window.IMAGE_DICT
if (!dict || typeof dict !== 'object') {
  console.error('字典没解析出 window.IMAGE_DICT')
  process.exit(1)
}

const FOLDERS = ['avatar', 'art', 'backgrounds', 'weekly']
const sets = {}
for (const folder of FOLDERS) {
  const dir = fileOf(`public/images/gi/${folder}`)
  sets[folder] = new Set(
    existsSync(dir) && statSync(dir).isDirectory() ? readdirSync(dir) : [],
  )
}

const folderFor = (type, slot) => {
  if (type === 'characters') return slot === '' ? 'avatar' : slot === 'art' ? 'art' : ''
  if (type === 'weekly') return slot === 'art' ? 'weekly' : slot === 'bg' ? 'backgrounds' : ''
  if (type === 'monsters') return slot === 'bg' ? 'backgrounds' : ''
  return ''
}

const FILE_RE = /^[^/\\]+\.(png|webp|jpg|jpeg|gif|avif)$/i
const types = ['characters', 'artifacts', 'weapons', 'monsters', 'weekly']
const counts = {}

for (const type of types) {
  const items = dict[type] || {}
  counts[type] = Object.keys(items).length

  for (const [id, item] of Object.entries(items)) {
    if (!item || typeof item !== 'object') {
      err(`${type}/${id}: 不是对象`)
      continue
    }
    const name = item.name || id
    const label = `${type}/${name}`

    for (const slot of ['', 'card', 'art', 'bg']) {
      const o = slot ? item[slot] : item
      if (!o || typeof o !== 'object') continue

      if (o.file) {
        if (!FILE_RE.test(o.file)) err(`${label} ${slot || '头像'}: file 只能是文件名+后缀 → ${o.file}`)
        const folder = folderFor(type, slot)
        if (!folder) err(`${label} ${slot || '头像'}: 这个分类/槽位没有仓库文件夹，不能写 file`)
        else if (!sets[folder].has(o.file)) err(`${label} ${slot || '头像'}: 仓库里没有 images/gi/${folder}/${o.file}`)
      }
      if (o.key && !isCode(o.key)) err(`${label} ${slot || '头像'}: key 必须是 ASCII 代号 → ${o.key}`)
      if (o.file && o.key) err(`${label} ${slot || '头像'}: file 和 key 只能留一个`)
    }

    if (isTravelerName(name)) {
      if (!item.file) err(`${label}: 旅行者头像必须用仓库图 file`)
      if (item.key) err(`${label}: 旅行者头像不能写 key`)
      if (item.file && item.file !== '旅行者.webp') err(`${label}: 旅行者头像统一用 旅行者.webp，现在是 ${item.file}`)
    }

    /* 怪物 / 周刷的头像代号就是字典键（item.key 通常不写） */
    const avatarKey = item.key || (type === 'monsters' || type === 'weekly' ? id : '')
    if (!item.file && !avatarKey && !item.url) err(`${label}: 头像既没有 file / key，也没有 url`)
  }
}

const MIN = { characters: 128, artifacts: 67, weapons: 262, monsters: 28, weekly: 15 }
for (const [type, min] of Object.entries(MIN)) {
  if (counts[type] < min) err(`${type}: 只有 ${counts[type]} 条，少于底线 ${min} 条`)
}

console.log('字典条目：', counts)
if (errors.length) {
  console.error(`\n发现 ${errors.length} 个问题：`)
  for (const e of errors.slice(0, 40)) console.error(' - ' + e)
  if (errors.length > 40) console.error(` - ……还有 ${errors.length - 40} 条`)
  process.exit(1)
}
console.log('字典核查通过')
