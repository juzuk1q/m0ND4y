<script setup lang="ts">
import { onUnmounted } from 'vue'

// иконки
import {
  mdiHomeOutline, mdiCalendarMonthOutline, mdiSchoolOutline,
  mdiNewspaperVariantOutline, mdiAccountOutline } from '@mdi/js'

// табы в навбаре + иконки
const tabs = {
  'Сегодня': mdiHomeOutline,
  'Пары': mdiCalendarMonthOutline,
  'Оценки': mdiSchoolOutline,
  'Новости': mdiNewspaperVariantOutline,
  'Профиль': mdiAccountOutline
}

type Tab = keyof typeof tabs // ключи на строки

defineProps<{ activeTab: string }>()  // какая вкладка щас активная
const notify = defineEmits<{ select: [tab: Tab]; holdProfile: [] }>() // сигналы в app.vue

const HOLD_MS = 650     // таймер
const MOVE_LIMIT = 10   // лимит по пикселям (>10 == свайп)

// координаты куда палец коснулся
let startX = 0
let startY = 0

let holdTimer: ReturnType<typeof setTimeout> | undefined // ссылка на активный таймер
let activePointer: number | null = null // айди для пальца, чтобы второе касание не сбросило таймер
let suppressClick = false // флаг для менюшки

// функция для сброса времени и пальца
function cancelHold() {
  clearTimeout(holdTimer)
  holdTimer = undefined
  activePointer = null
}

// функция, когда палец коснулся вкладки
function onPointerDown(tab: Tab, e: PointerEvent) {

  // проверяем не держат ли пальцем "профиль"
  if (tab !== 'Профиль' || !e.isPrimary) return
  cancelHold()

  suppressClick = false
  activePointer = e.pointerId // запоминаем айди пальца
  startX = e.clientX // позиция пальца по Х
  startY = e.clientY // позиция пальца по Y

  // запускаем таймер
  holdTimer = setTimeout(() => {
    holdTimer = undefined
    activePointer = null
    suppressClick = true
    notify('holdProfile')
  }, HOLD_MS)
}

// функция для проверка на сдвиг пальца
function onPointerMove(e: PointerEvent) {
  if (activePointer !== e.pointerId || !holdTimer) return
  if (Math.hypot(e.clientX - startX, e.clientY - startY) > MOVE_LIMIT) {
    cancelHold()
  }
}

// проверяем отпустили палец или нет
function onPointerEnd(e: PointerEvent) {
  if (activePointer === e.pointerId) cancelHold()
}

// при обычном нажатии
function onClick(tab: Tab) {
  if (tab === 'Профиль' && suppressClick) {
    suppressClick = false
    return
  }
  notify('select', tab)
}

// чистим таймер, если закрыта страница для проверки уведомлений
onUnmounted(cancelHold)
</script>

<template>
  <nav>
    <!-- строим с помощью цикла нижнюю панель навигации:
         pointerdown - старт таймера, pointermove - сдвиг пальца,
         pointerup/cancel/leave - отмена таймера, click - переключение экрана -->
    <button
      v-for="(icon, tab) in tabs"
      :key="tab"
      :class="{ picked: activeTab === tab }"
      @pointerdown="onPointerDown(tab, $event)"
      @pointermove="onPointerMove"
      @pointerup="onPointerEnd"
      @pointercancel="onPointerEnd"
      @pointerleave="onPointerEnd"
      @contextmenu="tab === 'Профиль' && $event.preventDefault()"
      @click="onClick(tab)"
    >
      <Icon :path="icon" />
      {{ tab }}
    </button>
  </nav>
</template>
