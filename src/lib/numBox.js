/* 紧凑数字框的宽度（el-input-number 专用，配合 app.css 里的 .num-box）。
   为什么不在页面里写死 px：EP 的输入框内边距 + 步进按钮要固定占掉一截，
   写死 88px 时「0~100」这种三位数只剩十来像素，数字被挤出去看不见。

   算法：位数（min / max 里更长的那个，含负号）× 7px + 36px。
   36 = 左内边距 6 + 右内边距 26（.num-box 收紧后的值）+ 边框 2 + 余量 2。
   12px 字号下一个数字约 7px，所以三位数 57px、四位数 64px、五位数 71px。 */
export function numWidth(min, max) {
  const a = String(Math.floor(Number(min) || 0)).length
  const b = String(Math.floor(Number(max) || 0)).length
  return `${Math.max(a, b) * 7 + 36}px`
}
