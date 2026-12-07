<script setup>
import { ref } from 'vue'

/* 预览框：画面 + 右上角浮动工具栏 + 点空白处淡出。
   一图流与两个封面工具共用，所以留在共享层。

   · ratio  画面比例（宽 / 高），默认 16:9 —— 一图流与两个封面都是 16:9；
            成就制作这类卡片把底图自己的比例传进来，上下就不再留空底。
   · 底纹   透明的地方露**白灰棋盘格**（原来是 --color-preview 的深底）：
            画面本身不透明时看不到它；没有内容、或者图里有透明区时，
            它就是「这里是透明的」那个标准记号。颜色走令牌，夜里自动变深。
   · 默认插槽 = 画面（canvas 或 svg），自己铺满
   · #toolbar  = 右上角浮动按钮组

   描边留在外框：不占内容盒，比例才是精确的比例。 */
defineProps({
  ratio: { type: Number, default: 16 / 9 },
})

const toolbarOn = ref(true)
</script>

<template>
  <div class="mx-auto w-full max-w-[720px] overflow-hidden rounded-panel border border-line">
    <div
      class="cb relative grid cursor-pointer"
      :style="{ aspectRatio: String(ratio) }"
      @click="toolbarOn = !toolbarOn"
    >
      <slot />

      <!-- 淡出后仍可用 Tab 聚焦，聚焦到里面就自动显形，键盘用户不会把它弄丢 -->
      <div
        v-if="$slots.toolbar"
        class="absolute right-2 top-2 flex gap-1.5 transition-opacity duration-200"
        :class="
          toolbarOn
            ? 'opacity-100'
            : 'pointer-events-none opacity-0 focus-within:pointer-events-auto focus-within:opacity-100'
        "
      >
        <slot name="toolbar" />
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 棋盘格：两个 45° 渐变错半格叠出来（16px 一格）。
   颜色走令牌 —— 白天是 near-white + 浅灰，夜里是深灰两档，不用第二套。 */
.cb {
  background-color: var(--color-surface);
  background-image:
    linear-gradient(
      45deg,
      var(--color-sunken) 25%,
      transparent 25%,
      transparent 75%,
      var(--color-sunken) 75%
    ),
    linear-gradient(
      45deg,
      var(--color-sunken) 25%,
      transparent 25%,
      transparent 75%,
      var(--color-sunken) 75%
    );
  background-size: 16px 16px;
  background-position: 0 0, 8px 8px;
}
</style>
