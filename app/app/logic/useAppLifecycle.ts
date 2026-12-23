import { watch, onMounted, onUnmounted, type Ref } from "vue";
import { useRuntimeConfig } from "#imports";
import { useFeed } from "../store";
import type { useSchedule } from "./useSchedule";
import type { useNavigation } from "./useNavigation";
import type { useTransport } from "./useTransport";
import type { useSettings } from "./useSettings";
import type { useNews } from "./useNews";

// жизненный цикл приложения: запуск при старте, автосинхронизация настроек и фоновый таймер обновлений
export function useAppLifecycle(
    now: Ref<number>,
    profile: ReturnType<typeof useSettings>,
    navigation: ReturnType<typeof useNavigation>,
    schedule: ReturnType<typeof useSchedule>,
    transport: ReturnType<typeof useTransport>,
    news: ReturnType<typeof useNews>,
) {
    const store = useFeed();
    const cfg = useRuntimeConfig().public; // публичная конфигурация сборки (apiBase, флаг fcm)
    const { settings, preferences } = profile;
    const { panel, back } = navigation;
    const { day, today, cal, group, loading, calendarError, syncCalendar } = schedule;
    const { refreshBus, busBusy, stamp } = transport;
    const { refreshNews } = news;

    // если сменилась группа, подгруппа, провайдер или аккаунт - отправляем настройки на сервер
    watch(
        () => [
            settings.group,
            settings.part,
            settings.provider,
            settings.route,
            store.account?.id,
        ],
        () => {
            preferences(group.value?.unit);
        },
    );

    // полное обновление всех данных (при старте и при возврате приложения из фона)
    function reload() {
        now.value = Date.now();
        if (store.tab === "Сегодня") day.value = today.value;
        syncCalendar();
        refreshBus();
        refreshNews();
        if (store.account) store.refresh();
    }

    let timer: ReturnType<typeof setInterval>; // ссылка на фоновый таймер (каждые 15 секунд)

    // при старте приложения подключаем push, грузим данные и запускаем таймер
    onMounted(() => {
        store.backHandler = back; // отдаём обработку кнопки «Назад» Android нашему контроллеру навигации
        store.init(cfg);          // инициализируем Capacitor-слушатели, FCM и регистрацию устройства
        reload();
        preferences(group.value?.unit);
        window.addEventListener("campus-resume", reload); // перезагрузка при возврате в приложение

        // каждые 15 сек пересчитываем минуты до автобуса; раз в минуту обновляем табло, раз в 15 мин - расписание
        timer = setInterval(() => {
            now.value = Date.now();
            if (document.hidden) return; // в фоне ничего не дёргаем
            if (store.tab === "Сегодня" && day.value !== today.value) reload();
            if (
                !loading.value &&
                ["Сегодня", "Пары"].includes(store.tab) &&
                now.value - cal.value.at >= 900000 &&
                !calendarError.value
            )
                syncCalendar();
            if (
                store.tab === "Сегодня" &&
                !panel.value &&
                !busBusy.value &&
                now.value - stamp.value >= 60000
            )
                refreshBus();
        }, 15000);
    });

    // чистим таймер и слушателя при закрытии приложения
    onUnmounted(() => {
        clearInterval(timer);
        window.removeEventListener("campus-resume", reload);
    });
}
