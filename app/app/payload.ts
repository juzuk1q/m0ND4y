// данные, которые мы вытаскиваем из любого входящего уведомления
interface PushData {
  noticeId: number;
  eventId: string;
  provider?: string;
  route?: string;
}

const optional = (v: unknown) => (typeof v === "string" ? v : undefined);

// разбор конвертов от FCM, локальных уведомлений и deep-link monday://notice/...
export function payload(value: unknown, depth = 0): PushData | undefined {
  if (depth > 7 || !value) return; // защита от слишком глубокой вложенности

  // если пришла строка - пробуем распарсить как ссылку monday://notice/... или как JSON
  if (typeof value === "string") {
    if (value.startsWith("monday://notice/")) {
      try {
        const url = new URL(value);
        return payload(
          {
            noticeId: url.pathname.slice(1),
            eventId: url.searchParams.get("eventId"),
          },
          depth + 1,
        );
      } catch {
        return;
      }
    }
    try {
      return payload(JSON.parse(value), depth + 1);
    } catch {
      return;
    }
  }

  if (typeof value !== "object") return;
  const envelope = value as Record<string, unknown>;

  // если на текущем уровне уже есть корректный noticeId - возвращаем готовый объект
  const id = Number(envelope.noticeId);
  if (Number.isSafeInteger(id) && id > 0)
    return {
      noticeId: id,
      eventId: String(envelope.eventId || ""),
      provider: optional(envelope.provider),
      route: optional(envelope.route),
    };

  // иначе рекурсивно ищем данные внутри известных полей-обёрток разных плагинов
  for (const key of [
    "uriPage",
    "url",
    "notification",
    "extra",
    "data",
    "dataOfMap",
    "extras",
    "remoteMessage",
    "message",
    "msgData",
  ]) {
    const parsed = payload(envelope[key], depth + 1);
    if (parsed) return parsed;
  }
}
