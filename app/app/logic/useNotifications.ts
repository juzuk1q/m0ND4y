import { ref, computed } from "vue";
import { useFeed, type Source } from "../store";
import { get, put } from "../utils/storage";
import type { useSchedule } from "./useSchedule";
import type { useNavigation } from "./useNavigation";

// одна запись в истории уведомлений (серверный push или локальное событие)
export interface HistoryItem {
    eventId: string;
    at: string;        // дата и время в ISO
    status: string;    // pending / scheduled / accepted / received / opened / failed
    read?: boolean;
    provider?: Source; // fcm / local
    noticeId?: number; // ID объявления на сервере
    route?: string;    // direct / cns
    title?: string;
    text?: string;
}

interface Notice {
    screen?: string;
    day?: string;
}

// логика истории уведомлений: объединение локальных и серверных событий, «Прочитать все», переходы по нажатию
export function useNotifications(
    navigation: ReturnType<typeof useNavigation>,
    schedule: ReturnType<typeof useSchedule>,
) {
    const store = useFeed();
    const { navigate } = navigation;
    const { day, today, syncCalendar } = schedule;

    // понятные русские подписи для статусов доставки
    const statuses: Record<string, string> = {
        pending: "Отправляется",
        scheduled: "Запланировано",
        received: "Получено",
        accepted: "Принято провайдером",
        failed: "Ошибка отправки",
        opened: "Открыто",
    };

    // локальная история событий
    const localHistory = ref(get<HistoryItem[]>("events", []));

    // общий список уведомлений (локальные + с сервера), отсортированный от новых к старым
    const events = computed<HistoryItem[]>(() =>
        [...localHistory.value, ...store.history].sort(
            (a, b) => Date.parse(b.at) - Date.parse(a.at),
        ),
    );

    const isRead = (e: HistoryItem) => e.read || e.status === "opened"; // считается ли прочитанным
    const readCount = computed(() => events.value.filter(isRead).length);
    const hasUnread = computed(() => events.value.some(e => !isRead(e) && e.status !== "scheduled"));

    // массовое действие в шапке истории: remove=false → «Прочитать все», remove=true → «Удалить прочитанные»
    function updateHistory(remove: boolean) {
        const selected = events.value.filter(e => remove ? isRead(e) : !isRead(e) && e.status !== "scheduled");
        if (!selected.length) return;
        if (remove && !window.confirm(`Удалить прочитанные уведомления (${selected.length})? Это действие нельзя отменить.`)) return;
        const ids = new Set(selected.map(e => e.eventId));
        if (remove) localHistory.value = localHistory.value.filter(e => !ids.has(e.eventId));
        else for (const e of localHistory.value) if (ids.has(e.eventId)) e.read = true;
        put("events", localHistory.value);
        store.updateHistory([...ids], remove); // синхронизируем удаление/прочтение с сервером
    }

    // достаём заголовок объявления по его ID
    const noticeTitle = (id?: number) =>
        store.items.find((n: { id: number; title: string }) => n.id === id)?.title || "Уведомление";

    // нажатие на карточку уведомления в истории или на всплывающий баннер
    function tap(e: HistoryItem) {
        if (["failed", "pending"].includes(e.status)) {
            // неотправленное/упавшее событие - просто открываем текст объявления без ack на сервер
            store.open(e.noticeId);
        } else {
            // обычный push - открываем объявление и подтверждаем статус "opened" серверу
            store.notify(e, "opened", e.provider);
        }
    }

    // переход из карточки объявления на вкладку «Пары» (с нужной датой)
    function openTarget(n: Notice) {
        navigate("Пары");
        day.value = n.day || today.value;
        syncCalendar();
    }

    return { events, readCount, hasUnread, updateHistory, isRead, noticeTitle, statuses, tap, openTarget };
}
