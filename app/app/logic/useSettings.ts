import { reactive, ref, watch } from "vue";
import initial from "../initial.json";
import stations from "../stations.json";
import { useFeed } from "../store";
import { get, put } from "../utils/storage";

// маршруты по умолчанию для главной остановки каждого СП (при первом запуске)
const DEFAULT_LINES: Record<number, string[]> = {
    77: ["28", "32", "61"], // СП-1: Профессиональный колледж
    42: ["17", "28", "37"], // СП-2: ДК Строитель
    9: ["37", "47"],        // СП-3: Гостиница Обь
    46: ["18", "32"],       // СП-4: Школа №15
};

// структура всех настроек пользователя
export interface Settings {
    group: string;                 // UUID выбранной группы
    part: number;                  // подгруппа: 0 - вся группа, 1 - 1П, 2 - 2П
    stop: number;                  // ID выбранной остановки
    lines: Record<number, string[]>; // выбранные номера автобусов отдельно для каждой остановки
    provider: "fcm";               // push-провайдер (Firebase FCM)
    route: "direct" | "cns";       // маршрут отправки: напрямую или Yandex CNS
}

// хранение настроек локально и синхронизация с сервером
export function useSettings() {
    const store = useFeed();
    const saved = get<Settings | null>("prefs", null);
    const onboarded = ref(saved !== null); // false при самом первом запуске - показываем выбор СП/группы

    // реактивный объект настроек (берём сохранённые или значения по умолчанию)
    const settings = reactive<Settings>({
        group: initial.groups.find((g) => g.name === "419")!.id,
        part: 0,
        stop: 46,
        lines: { 46: ["18", "32"] },
        route: "direct",
        ...saved,
        provider: "fcm",
    });

    // при любом изменении настроек автоматически сохраняем их в localStorage
    watch(
        settings,
        (v) => {
            if (onboarded.value) put("prefs", v);
        },
        { deep: true },
    );

    // завершение экрана первого запуска: ставим группу, подгруппу и ближайшую остановку её СП
    function finishOnboarding(group: string, part: number) {
        settings.group = group;
        settings.part = part;
        const unit = initial.groups.find((g) => g.id === group)?.unit;
        const nearest = unit ? stations.find((st) => st.units.includes(unit)) : undefined;
        if (nearest) {
            settings.stop = nearest.id;
            if (!settings.lines[nearest.id] && DEFAULT_LINES[nearest.id]) {
                settings.lines[nearest.id] = [...DEFAULT_LINES[nearest.id]!];
            }
        }
        onboarded.value = true;
        put("prefs", settings);
    }

    // отправка настроек на сервер (чтобы работали авторассылка по расписанию и рассылки по группе/СП)
    async function preferences(unit?: string) {
        if (!store.account || !onboarded.value) return;
        const resolvedUnit =
            unit ||
            initial.groups.find((g) => g.id === settings.group)?.unit ||
            undefined;
        try {
            await store.api("/preferences", "PUT", {
                group: settings.group,
                part: settings.part,
                provider: settings.provider,
                route: settings.route,
                ...(resolvedUnit ? { unit: resolvedUnit } : {}),
            });
        } catch {
            store.info = "Не удалось синхронизировать настройки с API";
        }
    }

    return { settings, onboarded, finishOnboarding, preferences };
}
