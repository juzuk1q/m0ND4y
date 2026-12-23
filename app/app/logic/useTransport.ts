import { computed, ref, type Ref } from "vue";
import { searchStops, arrivalGroups } from "../school"; // поиск остановок и группировка прибытий по минутам
import stations from "../stations.json";                // список остановок возле СП-1..СП-4
import * as net from "../network";
import { get, put } from "../utils/storage";
import type { Settings } from "./useSettings";
import type { useNavigation } from "./useNavigation";

const spN = ["СП-1", "СП-2", "СП-3", "СП-4"] as const;

// логика транспорта: выбор остановки возле СП, выбор маршрутов и живой прогноз прибытия с табло Сургута
export function useTransport(
    settings: Settings,
    now: Ref<number>,
    navigation: ReturnType<typeof useNavigation>,
    currentUnit: Ref<string>,
) {
    const { navigate, show } = navigation;
    const allStops = stations,
        sp = spN,
        spFilter = ref<string>(""),         // выбранный фильтр СП на экране настройки автобусов
        q = ref(""),                        // строка поиска остановки
        draft = ref<number | null>(settings.stop), // временная остановка, пока пользователь настраивает
        selectedLines = ref<string[]>([]),  // отмеченные номера маршрутов на выбранной остановке
        options = ref<string[]>([]),        // все доступные маршруты этой остановки с табло
        loadingLines = ref(false),          // загрузка списка маршрутов
        lineError = ref(false);             // ошибка загрузки маршрутов

    // текущая сохранённая остановка и её выбранные маршруты
    const stop = computed(() => allStops.find((x) => x.id === settings.stop) ?? allStops[0]);
    const lines = computed(() => settings.lines[settings.stop] || []);

    // отфильтрованный список остановок (сначала по СП, затем по строке поиска)
    const matching = computed(() => {
        const scoped = spFilter.value
            ? allStops.filter((x) => x.units.includes(spFilter.value))
            : allStops;
        return q.value.trim() ? searchStops(scoped, q.value) : scoped;
    });
    const draftStop = computed(() =>
        allStops.find((x) => x.id === draft.value),
    );

    // данные живого табло прибытия для главной страницы
    const board = ref<{ line: string; to: string; time: number }[]>([]), // сырой прогноз
        stamp = ref(0),         // время последнего успешного ответа табло
        busBusy = ref(false),
        busError = ref(false);

    // сгруппированные ближайшие прибытия; если данные старше 2 минут - скрываем
    const incoming = computed(() =>
        stamp.value && now.value - stamp.value < 120000
            ? arrivalGroups(board.value, lines.value, now.value)
            : [],
    );

    // счётчики запросов для защиты от гонки ответов
    let lineRequest = 0,
        busRequest = 0;

    // открыть экран настройки автобусов и подставить СП текущей группы
    function editBus() {
        show("Мои автобусы");
        q.value = "";
        spFilter.value = currentUnit.value || "";
        chooseStop(allStops.some((x) => x.id === settings.stop) ? settings.stop : allStops[0]!.id);
    }

    // выбрать остановку в черновике и подгрузить её активные маршруты с табло
    async function chooseStop(id: number) {
        const request = ++lineRequest;
        draft.value = id;
        window.scrollTo(0, 0);
        options.value = get("routes-" + id, id === 46 ? ["18", "32", "37"] : []);
        selectedLines.value = [...(settings.lines[id] || [])];
        loadingLines.value = true;
        lineError.value = false;
        try {
            const result = await net.routes(id);
            if (request !== lineRequest) return;
            options.value = result;
            put("routes-" + id, result);
            selectedLines.value = selectedLines.value.filter((l) =>
                result.includes(l),
            );
        } catch {
            if (request === lineRequest) lineError.value = true;
        } finally {
            if (request === lineRequest) loadingLines.value = false;
        }
    }

    // добавить или убрать номер маршрута из выбранных
    function toggleLine(v: string) {
        selectedLines.value = selectedLines.value.includes(v)
            ? selectedLines.value.filter((x) => x !== v)
            : [...selectedLines.value, v];
    }

    // сохранить выбранную остановку и маршруты, вернуться на «Сегодня» и запросить прогноз
    function saveBus() {
        if (draft.value === null) return;
        settings.lines[draft.value] = [...selectedLines.value];
        settings.stop = draft.value;
        board.value = [];
        stamp.value = 0;
        navigate("Сегодня");
        refreshBus();
    }

    // запросить свежий прогноз прибытия автобусов для текущей остановки
    async function refreshBus() {
        const id = allStops.some((x) => x.id === settings.stop) ? settings.stop : allStops[0]!.id,
            request = ++busRequest;
        busBusy.value = true;
        try {
            const result = await net.busTimes(id);
            if (request !== busRequest) return;
            board.value = result.board;
            stamp.value = result.at;
            busError.value = false;
            now.value = Date.now();
        } catch {
            if (request === busRequest) {
                busError.value = true;
                board.value = [];
                stamp.value = 0;
            }
        } finally {
            if (request === busRequest) busBusy.value = false;
        }
    }

    return { q, sp, spFilter, draft, selectedLines, options, loadingLines, lineError, stop, lines,
        matching, draftStop, stamp, busBusy, busError, incoming, editBus, chooseStop,
        toggleLine, saveBus, refreshBus };
}
