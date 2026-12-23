<script setup lang="ts">
import { starts, isPractice } from "../school"; // время начала пар и проверка на практику
import type { useSchedule } from "../logic/useSchedule";

// получаем объект расписания от родителя и достаём нужные поля
const props = defineProps<{ schedule: ReturnType<typeof useSchedule> }>();
const { lessons, loading, realToday, indexNext } = props.schedule;
</script>

<template>
    <!-- если пар нет - показываем загрузку или заглушку -->
    <p v-if="!lessons.length" class="card">
        {{loading
            ? "Загрузка…"
            : "Нет данных о занятиях на эту дату"
        }}
    </p>

    <!-- список пар на выбранный день -->
    <div class="card" v-if="lessons.length">
        <!-- перебираем пары; классом next подсвечиваем ближайшую пару сегодня -->
        <article
            v-for="(l, i) in lessons"
            :key="i"
            :class="{ next: realToday && i === indexNext }"
        >
            <!-- время начала и номер пары -->
            <div class="clock">
                <b>{{ starts[l.number - 1] }}</b><small
                    >{{ l.number }} пара</small
                >
            </div>

            <!-- название предмета, кабинет/подгруппа/корпус и преподаватель -->
            <div>
                <strong>{{
                    l.subject.charAt(0).toUpperCase() +
                    l.subject.slice(1)
                }}</strong>

                <!-- собираем строку через точку и выкидываем пустые поля -->
                <p>
                    {{ [isPractice(l)
                            ? "Место по направлению"
                            : l.room,
                          l.part ? l.part + "П" : "Вся группа",
                          l.place,
                        ].filter(Boolean).join(" · ")
                    }}
                </p>

                <!-- преподаватель, если указан -->
                <p v-if="l.teacher">{{ l.teacher }}</p>
            </div>
        </article>
    </div>
</template>
