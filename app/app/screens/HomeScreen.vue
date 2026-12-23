<script setup lang="ts">
import ScheduleHeader from "../components/ScheduleHeader.vue";
import LessonList from "../components/LessonList.vue";
import { mdiCalendarMonthOutline, mdiBus, mdiRefresh, mdiTuneVariant, mdiArrowRight } from "@mdi/js";
import { isPractice, periodStart } from "../school";
import { viewTime } from "../utils/viewTime";
import type { useSchedule } from "../logic/useSchedule";
import type { useTransport } from "../logic/useTransport";

// главная вкладка «Сегодня»: карточка дня, прогноз автобусов и пары на сегодня
const props = defineProps<{
    schedule: ReturnType<typeof useSchedule>;
    transport: ReturnType<typeof useTransport>;
    part: number;
    now: number;
}>();
const { lessons, last, today, indexNext } = props.schedule;
const { editBus, stop, lines, refreshBus, busBusy, incoming, busError, stamp } = props.transport;
const notify = defineEmits<{ week: [] }>();
</script>

<template>
    <section>
        <!-- дата, СП и подгруппа -->
        <ScheduleHeader :schedule="schedule" :part="part" />

        <!-- синяя карточка ближайшей пары или практики; нажатие ведёт на расписание недели -->
        <button
            v-if="last"
            class="hero"
            @click="notify('week')"
        >
            <span class="heroTop">{{
                isPractice(last)
                    ? "Производственная практика"
                    : "Расписание на сегодня"
            }}</span>
            <strong>{{
                isPractice(last)
                    ? last.subject
                          .replace(/производственная практика/i, "")
                          .trim()
                    : lessons[indexNext]?.subject || last.subject
            }}</strong>
            <span class="heroBottom"
                ><Icon :path="mdiCalendarMonthOutline" />{{
                    isPractice(last)
                        ? "Пары " +
                          lessons.map((l) => l.number).join(" · ")
                        : "Последняя пара - " + last.number
                }}
                <Icon :path="mdiArrowRight"
            /></span>
        </button>

        <!-- заголовок блока транспорта (после начала последней пары пишем «Автобусы домой») -->
        <div class="line section">
            <h2>
                {{
                    last && (periodStart(today, last.number) ?? Infinity) <= now
                        ? "Автобусы домой"
                        : "Автобусы"
                }}
            </h2>
            <button class="link flex" @click="editBus">
                <Icon :path="mdiTuneVariant" />Настроить
            </button>
        </div>

        <!-- карточка выбранной остановки и прогноза прибытия автобусов -->
        <div class="card bus">
            <div class="flex">
                <span class="tile"><Icon :path="mdiBus" /></span>
                <button class="grow" @click="editBus">
                    <strong>{{
                        stop?.name || "Выбрать остановку"
                    }}</strong>
                    <p>{{ stop?.side }}</p>
                </button>
                <button
                    class="plain"
                    @click="refreshBus"
                    aria-label="Обновить прогноз"
                >
                    <Icon
                        :path="mdiRefresh"
                        :class="{ spin: busBusy }"
                    />
                </button>
            </div>

            <!-- строки ближайших автобусов по выбранным маршрутам -->
            <div
                v-for="r in incoming"
                :key="r.line + r.to"
                class="eta"
            >
                <b>{{ r.line }}</b><span>{{ r.to }}</span
                ><strong
                    >{{
                        r.minutes
                            .map((v) => v || "сейчас")
                            .join(", ")
                    }}
                    {{ r.minutes.at(-1) ? "мин" : "" }}</strong
                >
            </div>

            <!-- маршруты, по которым сейчас нет свежего прогноза -->
            <p
                v-for="l in lines.filter(
                    (l) => !incoming.some((r) => r.line === l),
                )"
                :key="l"
                class="missing"
            >
                № {{ l }} ·
                {{
                    busBusy
                        ? "запрос прогноза..."
                        : "нет свежего прогноза"
                }}
            </p>

            <!-- время последнего обновления прогноза и ссылка на ИТС Сургут -->
            <div class="foot">
                <small>{{
                    busError
                        ? "Нет связи с табло"
                        : stamp
                          ? "Обновлено в " + viewTime(stamp)
                          : "Городское табло"}}
                </small>
                <a href="https://bus.admsurgut.ru/#/search_station"
                    target="_blank"
                    rel="noopener"
                    >ИТС Сургут
                </a>
            </div>
        </div>

        <!-- список пар на сегодня -->
        <div class="line section">
            <h2>Пары сегодня</h2>
            <button class="link" @click="notify('week')">Неделя →</button>
        </div>
        <LessonList :schedule="schedule" />
    </section>
</template>
