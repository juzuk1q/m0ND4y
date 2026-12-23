import { ref, shallowRef, computed, type Ref } from "vue";
import { dayKey, shift, forGroup, periodStart } from "../school";
import initial from "../initial.json"; // встроенный запасной снимок расписания
import * as net from "../network";
import { get, put } from "../utils/storage";
import type { Settings } from "./useSettings";

type Calendar = Omit<typeof initial, "days"> & {
    days: Awaited<ReturnType<typeof net.schedule>>["days"];
};

// логика расписания: выбранный день, рабочая неделя (пн-сб), фильтрация пар и загрузка с СПК
export function useSchedule(settings: Settings, now: Ref<number>) {
    const today = computed(() => dayKey(now.value)), // сегодняшняя дата по Сургуту (YYYY-MM-DD)
        day = ref(today.value);                      // дата, которую сейчас смотрим

    const cal = shallowRef<Calendar>(get("calendar", initial)), // весь снимок групп и дней из кэша
        group = computed(() =>
            cal.value.groups.find((g) => g.id === settings.group),
        ); // объект текущей группы (id, name, unit)

    // пары на указанную дату с учётом выбранной группы и подгруппы
    const rows = (k: string): Calendar["days"][string] =>
        forGroup(cal.value.days[k], settings.group, settings.part);

    const lessons = computed(() => rows(day.value)), // пары на выбранный день
        last = computed(() => lessons.value.at(-1)); // последняя пара дня (для карточки и времени автобусов)

    // 6 дней рабочей недели (пн–сб) без воскресенья
    const week = computed(() => {
        const dow = new Date(day.value).getUTCDay();
        const monday = dow === 0
            ? shift(day.value, 1)            // если сегодня вс - берём следующий пн
            : shift(day.value, -((dow + 6) % 7));
        return Array.from({ length: 6 }, (_, i) => shift(monday, i));
    });

    // индекс ближайшей пары, которая ещё не началась (для оранжевой полоски слева)
    const indexNext = computed(() =>
        lessons.value.findIndex(
            (l: { number: number }) => (periodStart(day.value, l.number) ?? 0) > now.value,
        ),
    );

    const realToday = computed(() => day.value === today.value); // смотрим ли именно сегодняшний день
    const loading = ref(false),
        calendarError = ref(false);

    // счётчик запросов, чтобы старый медленный ответ не перезаписал новый
    let run = 0;

    // загрузка свежего расписания с surpk.ru и сохранение в кэш
    async function syncCalendar() {
        const ticket = ++run;
        loading.value = true;
        try {
            const fresh = await net.schedule(day.value);
            if (ticket !== run) return; // устаревший ответ игнорируем
            cal.value = fresh;
            calendarError.value = false;
            put("calendar", fresh);
        } catch {
            if (ticket === run) calendarError.value = true;
        } finally {
            if (ticket === run) loading.value = false;
        }
    }

    // смена дня: если этого дня нет в кэше (и это не вс) - догружаем с СПК
    function selectDay(k: string) {
        day.value = k;
        if (!cal.value.days[k] && new Date(k).getUTCDay() !== 0) syncCalendar();
    }

    return { today, day, cal, group, lessons, last, week, indexNext, realToday,
        loading, calendarError, syncCalendar, selectDay };
}
