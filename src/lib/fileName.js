/* 文件名安全化：字典里的角色名可以被手动改，不能直接当文件名 / URL 路径。 */
export function safeFileName(name, fallback = '未命名') {
  const s = String(name ?? '')
    .trim()
    .replace(/[\\/:*?"<>|#%]/g, '_')
  return s || fallback
}
