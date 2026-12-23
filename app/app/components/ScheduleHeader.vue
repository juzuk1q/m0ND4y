<script setup lang="ts">
import { mdiChevronLeft, mdiChevronRight } from "@mdi/js"; // стрелки переключения недель
import { dateLabel, shift } from "../school"; // форматирование даты
import type { useSchedule } from "../logic/useSchedule";

// получаем расписание, подгруппу и флаг weekly (режим недели на вкладке «Пары»)
const props = defineProps<{
    schedule: ReturnType<typeof useSchedule>;
    part: number;
    weekly?: boolean;
}>();
const { day, today, group, week, calendarError, selectDay } = props.schedule;
</script>

<template>
    <!-- заголовок страницы + кнопка "Сегодня" (если сегодня вс - перекинет на пн) -->
    <div class="line">
        <h1>{{weekly ? "Расписание" : dateLabel(day)}}</h1>
        <button
            class="link"
            v-if="weekly"
            @click="selectDay(new Date(today).getUTCDay() === 0 ? shift(today, 1) : today)"
        >
            Сегодня
        </button>
    </div>

    <!-- полоса выбора дня недели (пн - сб) -->
    <div v-if="weekly" class="week">
        <!-- прошлая неделя -->
        <button
            @click="selectDay(shift(new Date(day).getUTCDay() === 0 ? week[0]! : day, -7))"
            aria-label="Предыдущая неделя"
        >
            <Icon :path="mdiChevronLeft" />
        </button>

        <!-- кнопки дней недели: сверху короткий день (пн - сб), снизу число месяца -->
        <button
            v-for="d in week"
            :key="d"
            :class="{ chosen: d === day }"
            @click="selectDay(d)"
        >
            <small>{{ dateLabel(d, { weekday: "short" }) }}</small>
            {{ +d.slice(8) }}
        </button>

        <!-- следующая неделя -->
        <button
            @click="selectDay(shift(new Date(day).getUTCDay() === 0 ? week[0]! : day, 7))"
            aria-label="Следующая неделя"
        >
            <Icon :path="mdiChevronRight" />
        </button>
    </div>

    <!-- день недели (+ дата в режиме недели), СП и подгруппа -->
    <p class="meta">{{
            dateLabel(day, {
                weekday: "long",
                ...(weekly
                    ? { day: "numeric", month: "long" }
                    : {}),
            })
        }} · {{ group?.unit }} · {{
            part
                ? part + " подгруппа"
                : "вся группа"
        }}
    </p>

    <!-- ошибка загрузки расписания с СПК -->
    <p v-if="calendarError" class="error">Ошибка!</p>
</template>
