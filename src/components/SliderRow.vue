<script setup>
import { computed } from 'vue'

/* 滑杆行：标题一行，下面「滑杆 + 数值框 + 单位」。
   一图流 / 两个封面 / 立绘裁切都用它 —— 以前每个页面各写一遍，
   数值框还都写死 88px（比数字占的地方宽一大截）。

   · v-model 直接绑一个数字；缩放这类「界面 100、数据 1」的在外面自己换算
   · 数值框宽度按**这一行可能出现的最长数字**算（含负号），
     所以 -200 ~ 200 是四字宽、-2000 ~ 2000 是五字宽，不再一律 88px
   · 滑杆自己不带气泡：值就在旁边的框里，再浮一个反而挡手 */
const props = defineProps({
  label: { type: String, default: '' },
  min: { type: Number, default: 0 },
  max: { type: Number, default: 100 },
  step: { type: Number, default: 1 },
  unit: { type: String, default: '' },
  modelValue: { type: Number, default: 0 },
})
defineEmits(['update:modelValue'])

/* 8px 一个字 + 34px 给右侧步进按钮与内边距 */
const numWidth = computed(() => {
  const digits = Math.max(String(Math.floor(props.min)).length, String(Math.floor(props.max)).length)
  return `${digits * 8 + 34}px`
})
</script>

<template>
  <div class="grid gap-2">
    <el-text size="small" class="ah-text-muted">{{ label }}</el-text>
    <div class="flex items-center gap-2">
      <el-slider
        class="min-w-0 flex-1"
        :model-value="modelValue"
        :min="min"
        :max="max"
        :step="step"
        :show-tooltip="false"
        @update:model-value="$emit('update:modelValue', $event)"
      />
      <el-input-number
        :model-value="modelValue"
        :min="min"
        :max="max"
        :step="step"
        size="small"
        controls-position="right"
        :style="{ width: numWidth }"
        @update:model-value="$emit('update:modelValue', $event)"
      />
      <el-text v-if="unit" size="small" class="ah-text-muted shrink-0">{{ unit }}</el-text>
    </div>
  </div>
</template>
