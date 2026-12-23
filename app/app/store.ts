import { defineStore } from "pinia";
import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";
import { LocalNotifications as Local } from "@capacitor/local-notifications";
import { PushNotifications as FCM } from "@capacitor/push-notifications";
import { payload } from "./payload";
import type { HistoryItem } from "./logic/useNotifications";

// типы канала и статусов подтверждения уведомлений
export type Provider = "fcm";
export type Source = Provider | "local";
export type Route = "direct" | "cns";
type AckStatus = "received" | "opened";

// карточка объявления с сервера
interface Notice {
  id: number;
  title: string;
  summary: string;
  body?: string;
  screen?: string;
  day?: string;
}

// данные зарегистрированного устройства (выдаются POST /devices)
interface Account {
  url: string;
  username: string;
  id: string;
  access: string;
}

// настройки сборки из nuxt.config.ts (runtimeConfig.public)
interface PushConfig {
  apiBase?: string;
  fcmTest?: boolean;
  fcm?: boolean;
}

// встроенное тестовое объявление для локальной проверки без сервера
const samples: Notice[] = [
  {
    id: 900000000,
    title: "понедельник",
    summary: "Открыть расписание",
    screen: "schedule",
  },
];

const native = Capacitor.getPlatform() === "android"; // true только в Android-приложении
// ключи localStorage без префикса "mon:" оставлены для совместимости с ранее установленным APK
const get = <T>(key: string, fallback: T): T =>
  JSON.parse(localStorage.getItem(key) || "null") ?? fallback;
const put = (key: string, v: unknown) => localStorage.setItem(key, JSON.stringify(v));
let timer: ReturnType<typeof setTimeout> | undefined; // таймер скрытия верхнего баннера
// генератор случайного ID для локальных тестовых уведомлений
const nonce = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");

interface FeedState {
  tab: string;
  current: number;
  items: Notice[];
  account: Account | null;
  history: HistoryItem[];
  historyRevision: number;
  busy: boolean;
  info: string;
  banner: HistoryItem | null;
  backHandler: (() => boolean) | null;
  states: Record<Provider, string>;
  apiBase: string;
  fcmTest: boolean;
  testToken: string;
  flags: Record<Provider, boolean>;
  online: boolean;
}

// главное хранилище Pinia: регистрация устройства, токен FCM, API и входящие push
export const useFeed = defineStore("feed", {
  state: (): FeedState => ({
    tab: "Сегодня",                       // активная нижняя вкладка
    current: 0,                           // ID открытого объявления (0 = закрыто)
    items: get("college-items", samples), // список объявлений с сервера
    account: get("account", null),        // данные регистрации устройства в API
    history: get("history", []),          // история входящих уведомлений
    historyRevision: 0,                   // счётчик версий, чтобы старый refresh не перетёр новый
    busy: false,                          // идёт запрос регистрации
    info: "",                             // текст для всплывающего snackbar снизу
    banner: null,                         // верхний баннер прилетевшего пуша
    backHandler: null,                    // обработчик аппаратной кнопки «Назад» из useNavigation
    states: { fcm: "Не подключён" },      // текстовый статус подключения FCM
    apiBase: "",                          // адрес бэкенда из MONDAY_API_URL
    fcmTest: false,                       // показывать ли карточку «Проверка Firebase» в профиле
    testToken: "",                        // последний FCM-токен для копирования
    flags: { fcm: false },                // наличие google-services.json в сборке
    online: false,                        // удалось ли связаться с API
  }),
  getters: {
    selected: (s): Notice | undefined => s.items.find((n) => n.id === s.current), // текущее открытое объявление
  },
  actions: {
    // открыть карточку объявления по ID
    open(id?: number) {
      if (id === undefined || !this.items.some((n) => n.id === id)) {
        this.info = "Объявление недоступно";
        return;
      }
      this.current = id;
      this.banner = null;
      window.scrollTo(0, 0);
    },

    // общий HTTP-запрос к нашему бэкенду с заголовком Authorization: Bearer <access>
    async api<T = unknown>(path: string, method = "GET", body?: unknown): Promise<T> {
      if (!this.account) throw Error("Устройство не зарегистрировано");
      const { url, access } = this.account;
      const response = await fetch(url + path, {
        method,
        headers: {
          Authorization: "Bearer " + access,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw Error("Ошибка API · " + response.status);
      return response.json() as Promise<T>;
    },

    // первичная регистрация устройства (POST /devices) и сохранение выданного секрета
    async connect(username: string, url: string) {
      this.busy = true;
      try {
        url = url.trim().replace(/\/+$/, "");
        const host = new URL(url);
        // для внешних серверов требуем HTTPS; HTTP разрешаем только для локальной отладки
        if (
          host.protocol !== "https:" &&
          !(
            host.protocol === "http:" &&
            ["127.0.0.1", "localhost", "10.0.2.2"].includes(host.hostname)
          )
        )
          throw Error("Для внешнего API нужен HTTPS");
        if (!username.trim()) throw Error("Введите имя");
        const response = await fetch(url + "/devices", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: username.trim() }),
          signal: AbortSignal.timeout(10000),
        });
        if (!response.ok)
          throw Error("Ошибка регистрации · " + response.status);
        const { id, access } = (await response.json()) as Partial<Account>;
        if (!id || !access) throw Error("Проверьте адрес API");
        this.account = { url, username, id, access };
        put("account", this.account);
        await this.refresh();
        this.info = this.online
          ? "Устройство зарегистрировано"
          : "Регистрация прошла, лента недоступна";
      } catch (e) {
        this.info =
          e instanceof TypeError
            ? "Проверьте адрес и доступность API"
            : e instanceof Error
              ? e.message
              : String(e);
      } finally {
        this.busy = false;
      }
    },

    // массовое прочтение или удаление записей истории (сначала локально, затем очередь на сервер)
    updateHistory(ids: string[], remove: boolean) {
      this.historyRevision++;
      const selected = new Set(ids);
      const remote = this.history.filter(e => selected.has(e.eventId) && e.provider !== "local");
      if (this.account && remote.length) {
        const key = "pending-history:" + this.account.id;
        const pending = get<Record<string, "read" | "delete">>(key, {});
        for (const e of remote) pending[e.eventId] = remove ? "delete" : "read";
        put(key, pending);
      }
      if (remove) this.history = this.history.filter(e => !selected.has(e.eventId));
      else for (const e of this.history) if (selected.has(e.eventId)) e.read = true;
      if (this.banner && selected.has(this.banner.eventId)) this.banner = null;
      put("history", this.history);
      if (remote.length) this.refresh();
    },

    // отправка накопленных действий «прочитано/удалить» на сервер пачками по 100 штук
    async syncHistoryChanges() {
      if (!this.account) return;
      const key = "pending-history:" + this.account.id;
      const snapshot = get<Record<string, "read" | "delete">>(key, {});
      const all = Object.keys(snapshot);
      for (let i = 0; i < all.length; i += 100) {
        const ids = all.slice(i, i + 100);
        await this.api("/history/read", "PUT", { ids });
        const deleted = ids.filter(id => snapshot[id] === "delete");
        if (deleted.length) await this.api("/history/delete-read", "POST", { ids: deleted });
        const pending = get<Record<string, "read" | "delete">>(key, {});
        for (const id of ids) if (pending[id] === snapshot[id]) delete pending[id];
        put(key, pending);
      }
    },

    // синхронизация объявлений (/notices) и истории уведомлений (/history) с бэкендом
    async refresh() {
      if (!this.account) return;
      try {
        const revision = ++this.historyRevision;
        await this.syncHistoryChanges();
        const [notices, events] = await Promise.all([
          this.api<Notice[]>("/notices"),
          this.api<HistoryItem[]>("/history"),
        ]);
        if (revision !== this.historyRevision) return;
        this.items = [...notices, ...samples];
        put("college-items", this.items);
        // объединяем локальные записи с серверной историей без дублей
        const local = this.history.filter(
          (e) =>
            e.provider === "local" ||
            !events.some((x) => x.eventId === e.eventId),
        );
        this.history = [...local, ...events]
          .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
          .slice(0, 100);
        put("history", this.history);
        this.online = true;
      } catch {
        this.online = false;
        this.info = "Нет связи с API. Показаны сохранённые данные";
      }
    },

    // обработка любого входящего или нажатого уведомления (FCM или локального)
    async notify(raw: unknown, status: AckStatus | "scheduled", source?: Source) {
      const data = payload(raw);
      if (!data) {
        // если это простой тест из Firebase Console без наших data-полей - просто покажем текст
        if (this.fcmTest && source === "fcm") {
          type Shown = { title?: string; body?: string; notification?: Shown } | null;
          const envelope = raw as Shown;
          const message = envelope?.notification || envelope;
          this.info = [message?.title, message?.body].filter(Boolean).join(" · ") || "Получено сообщение Firebase";
        }
        return;
      }
      // проверяем, что eventId от сервера - валидный UUID
      if (
        source !== "local" &&
        !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(data.eventId)
      )
        return;
      const eventId = data.eventId || nonce();
      const previous = this.history.find((e) => e.eventId === eventId);
      if (previous?.status === "opened" && status !== "opened") return; // не откатываем "opened" назад
      const event: HistoryItem = {
        ...data,
        eventId,
        read: previous?.read || status === "opened",
        provider: source,
        route: data.route || previous?.route || "",
        at: previous?.at || new Date().toISOString(),
        status,
      };
      this.history = [
        event,
        ...this.history.filter((e) => e.eventId !== eventId),
      ].slice(0, 100);
      put("history", this.history);

      // если нажали на уведомление - открываем объявление; если просто пришло - показываем баннер на 9 сек
      if (
        status === "opened" &&
        this.items.some((n) => n.id === event.noticeId)
      )
        this.open(event.noticeId);
      else if (status === "received") {
        this.banner = event;
        clearTimeout(timer);
        timer = setTimeout(() => (this.banner = null), 9000);
      }

      // подтверждаем серверу статус received/opened и обновляем ленту (вдруг объявление новое)
      if (this.account && event.provider !== "local" && data.eventId) {
        try {
          await this.api(
            "/history/" + encodeURIComponent(eventId) + "/" + status,
            "PUT",
          );
        } catch {
          this.info = "Не удалось подтвердить событие серверу";
        }
        await this.refresh();
        if (status === "opened" && !this.current) this.open(event.noticeId);
      }
    },

    // локальное тестовое уведомление через 7 секунд (работает без сервера и интернета)
    async test() {
      const n = samples[0]!;
      if (!this.items.length) this.items.push(n);
      const extra = { noticeId: n.id, eventId: nonce(), provider: "local" };
      if (!native) {
        await this.notify(extra, "received", "local");
        return;
      }
      try {
        if ((await Local.requestPermissions()).display !== "granted")
          throw Error();
        await Local.schedule({
          notifications: [
            {
              id: Math.floor(Math.random() * 2000000000) + 1,
              title: n.title,
              body: "Локальный тест · " + n.summary,
              extra,
              schedule: { at: new Date(Date.now() + 7000) },
            },
          ],
        });
        await this.notify(extra, "scheduled", "local");
        this.info = "Тест запланирован. Можно свернуть приложение";
      } catch {
        this.info =
          "Не удалось запланировать тест. Проверьте разрешения Android";
      }
    },

    // привязка полученного токена FCM к устройству на сервере (PUT /tokens/fcm)
    async bind(provider: Provider, token?: string) {
      if (!token) return;
      if (this.fcmTest && provider === "fcm") this.testToken = token;
      if (!this.account) {
        this.states[provider] = this.apiBase
          ? "Токен получен, сервер недоступен. Повтори подключение."
          : "Токен получен";
        return;
      }
      try {
        await this.api("/tokens/" + provider, "PUT", { token });
        this.states[provider] = "Токен зарегистрирован";
      } catch {
        this.states[provider] = "Ошибка регистрации в API";
      }
    },

    // включение уведомлений: запрос прав Android, регистрация устройства и получение FCM-токена
    async enable(p: Provider = "fcm") {
      if (!native || !this.flags[p]) return;
      this.states[p] = "Ожидание токена…";
      try {
        if ((await FCM.requestPermissions()).receive !== "granted") {
          this.states[p] = "Уведомления запрещены";
          return;
        }
        put("enabled-" + p, true);
        if (!this.account && this.apiBase && !this.busy) {
          await this.connect("Студент", this.apiBase);
        }
        await FCM.register();
      } catch {
        this.states[p] = "Проверьте сервисы устройства";
      }
    },

    // однократная инициализация при запуске: вешаем все слушатели Capacitor и автоподключаем FCM
    async init(config: PushConfig) {
      this.apiBase = (config.apiBase || "").trim().replace(/\/+$/, "");
      // если адрес API в новой сборке поменялся - сбрасываем старый аккаунт
      if (this.apiBase && this.account && this.account.url !== this.apiBase) {
        this.account = null;
      }
      this.fcmTest = config.fcmTest === true;
      this.flags = { fcm: native && !!config.fcm };
      if (native) {
        // слушатели локальных уведомлений
        await Local.addListener("localNotificationActionPerformed", (r) =>
          this.notify(r, "opened", "local"),
        );
        await Local.addListener("localNotificationReceived", (r) =>
          this.notify(r, "received", "local"),
        );

        // аппаратная кнопка «Назад» на Android
        await App.addListener("backButton", () => {
          if (this.backHandler?.()) return;
          if (this.current) this.current = 0;
          else if (this.tab !== "Сегодня") {
            this.tab = "Сегодня";
            window.dispatchEvent(new Event("campus-resume"));
          } else App.minimizeApp();
        });

        // возврат приложения из фона - обновляем данные
        await App.addListener("appStateChange", (s) => {
          if (s.isActive) {
            this.refresh();
            window.dispatchEvent(new Event("campus-resume"));
          }
        });

        // слушатели Firebase Cloud Messaging
        if (this.flags.fcm) {
          await FCM.addListener("registration", (t) =>
            this.bind("fcm", t.value),
          );
          await FCM.addListener(
            "registrationError",
            () => (this.states.fcm = "Ошибка Google Play Services"),
          );
          await FCM.addListener("pushNotificationReceived", (r) =>
            this.notify(r, "received", "fcm"),
          );
          await FCM.addListener("pushNotificationActionPerformed", (r) =>
            this.notify(r, "opened", "fcm"),
          );

          // автопроверка разрешения при старте
          const asked = get("push-permission-asked", false);
          try {
            const permission = await FCM.checkPermissions();
            if (permission.receive === "granted" || (!asked && permission.receive !== "denied")) {
              put("push-permission-asked", true);
              await this.enable("fcm");
            } else {
              this.states.fcm = "Уведомления отключены. Разреши их в настройках Android.";
            }
          } catch {
            this.states.fcm = "Не удалось проверить разрешение";
          }
        }
      }
      await this.refresh();
    },
  },
});
