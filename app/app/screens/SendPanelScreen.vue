<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useFeed, type Provider, type Route } from "../store";
import type { Group } from "../school";

// ответы сервера для расчёта аудитории и отчёта после отправки
interface AudienceResponse {
    count: number;
    canBroadcast: boolean;
}
interface DeliveryResult {
    device: string;
    eventId?: string;
    status: string;
    detail?: string;
}
interface PanelSendResponse {
    noticeId: number;
    total: number;
    accepted: number;
    failed: number;
    results: DeliveryResult[];
}

// скрытая панель отправки push (открывается удержанием вкладки профиль 650 мс)
const store = useFeed();
const props = defineProps<{
    groups: Group[];
    defaultGroup: string;
    defaultProvider: Provider;
    defaultRoute: Route;
}>();

const units = computed(() =>
    [...new Set(props.groups.map((g) => g.unit).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, "ru", { numeric: true }),
    ),
);

// поля формы
const target = ref<"self" | "group" | "unit" | "all">("self");
const group = ref(props.defaultGroup);
const unit = ref(
    props.groups.find((g) => g.id === props.defaultGroup)?.unit ||
        units.value[0] ||
        "",
);
const title = ref("");
const body = ref("");
const provider = ref<Provider>(props.defaultProvider);
const route = ref<Route>(props.defaultRoute);

// состояние проверки аудитории и отправки
const audience = ref<number | null>(null);
const canBroadcast = ref(false); // есть ли у устройства серверное право can_broadcast
const checking = ref(false);
const sending = ref(false);
const error = ref("");
const report = ref<PanelSendResponse | null>(null);

const routes: { id: Route; label: string }[] = [
    { id: "direct", label: "Напрямую" },
    { id: "cns", label: "Yandex CNS" },
];

const sortedGroups = computed(() =>
    [...props.groups].sort((a, b) =>
        a.name.localeCompare(b.name, "ru", { numeric: true }),
    ),
);
const selectedGroupName = computed(
    () => props.groups.find((g) => g.id === group.value)?.name ?? "",
);

// запрос на сервер: сколько устройств получат уведомление
let audienceTicket = 0;
async function checkAudience() {
    if (!store.account) {
        audience.value = null;
        canBroadcast.value = false;
        return;
    }
    const ticket = ++audienceTicket;
    checking.value = true;
    error.value = "";
    try {
        const params = new URLSearchParams({
            target: target.value,
            provider: provider.value,
        });
        if (target.value === "group" && group.value) {
            params.set("group", group.value);
        } else if (target.value === "unit" && unit.value) {
            params.set("unit", unit.value);
        }
        const res = await store.api<AudienceResponse>("/panel/audience?" + params.toString());
        if (ticket !== audienceTicket) return;
        audience.value = res.count;
        canBroadcast.value = res.canBroadcast;
    } catch {
        if (ticket === audienceTicket) {
            audience.value = null;
            error.value = "Не удалось получить число адресатов с API";
        }
    } finally {
        if (ticket === audienceTicket) checking.value = false;
    }
}

// пересчитываем адресатов при любом изменении получателя или провайдера
watch([target, group, unit, provider, () => store.account?.id], checkAudience, { immediate: true });

// кнопка отправки активна только если есть текст, права и хотя бы 1 адресат
const canSubmit = computed(() => {
    if (!store.account || sending.value || checking.value) return false;
    if (!title.value.trim() || !body.value.trim()) return false;
    if (target.value !== "self" && !canBroadcast.value) return false;
    if (target.value === "group" && !group.value) return false;
    if (target.value === "unit" && !unit.value) return false;
    return (audience.value ?? 0) > 0;
});

// подтверждение диалогом и отправка POST /panel/send
async function submit() {
    if (!canSubmit.value) return;
    const channel = `${provider.value.toUpperCase()} · ${route.value === "cns" ? "Yandex CNS" : "Напрямую"}`;
    const who =
        target.value === "self"
            ? "только на это устройство (1 адресат)"
            : target.value === "all"
              ? `всем группам (${audience.value} адр.)`
              : target.value === "unit"
                ? `подразделению ${unit.value} (${audience.value} адр.)`
                : `группе ${selectedGroupName.value} (${audience.value} адр.)`;
    if (!window.confirm(`Отправить «${title.value.trim()}» ${who} через ${channel}?`)) {
        return;
    }
    sending.value = true;
    error.value = "";
    report.value = null;
    try {
        const res = await store.api<PanelSendResponse>("/panel/send", "POST", {
            target: target.value,
            ...(target.value === "group" ? { group: group.value } : {}),
            ...(target.value === "unit" ? { unit: unit.value } : {}),
            title: title.value.trim(),
            body: body.value.trim(),
            provider: provider.value,
            route: route.value,
        });
        report.value = res;
        store.info = res.failed
            ? `Принято: ${res.accepted}, ошибок: ${res.failed}`
            : `Принято провайдером: ${res.accepted}`;
        await store.refresh();
    } catch (e) {
        error.value = e instanceof Error ? e.message : "Ошибка отправки";
    } finally {
        sending.value = false;
    }
}
</script>

<template>
    <section>
        <h1>Отправка</h1>

        <!-- если устройство ещё не зарегистрировано на сервере -->
        <div v-if="!store.account" class="card">
            <strong>Устройство не подключено к API</strong>
            <p>Открой «Профиль» и включи уведомления, чтобы зарегистрировать устройство.</p>
        </div>

        <template v-else>
            <!-- кому отправлять (Себе / Группа / СП / Всем) и число адресатов -->
            <div class="card">
                <strong>Получатель</strong>
                <div class="switch">
                    <button
                        :class="{ on: target === 'self' }"
                        @click="target = 'self'"
                    >
                        Себе
                    </button>
                    <button
                        :class="{ on: target === 'group' }"
                        @click="target = 'group'"
                    >
                        Группа
                    </button>
                    <button
                        :class="{ on: target === 'unit' }"
                        @click="target = 'unit'"
                    >
                        СП
                    </button>
                    <button
                        :class="{ on: target === 'all' }"
                        @click="target = 'all'"
                    >
                        Всем
                    </button>
                </div>
                <label v-if="target === 'group'">
                    Группа
                    <select v-model="group" aria-label="Группа получателей">
                        <option v-for="g in sortedGroups" :key="g.id" :value="g.id">
                            {{ g.name }} · {{ g.unit }}
                        </option>
                    </select>
                </label>
                <div v-else-if="target === 'unit'" class="choices units">
                    <button
                        v-for="u in units"
                        :key="u"
                        :class="{ active: unit === u }"
                        @click="unit = u"
                    >
                        {{ u }}
                    </button>
                </div>
                <p v-if="target !== 'self' && !checking && !canBroadcast" class="error">
                    у вас нет прав
                </p>
                <p>
                    Адресатов с токеном {{ provider.toUpperCase() }}:
                    <strong>{{ checking ? "проверка…" : audience ?? "-" }}</strong>
                </p>
            </div>

            <!-- выбор маршрута доставки (FCM напрямую / Yandex CNS) -->
            <div class="card">
                <strong>Канал доставки · Firebase FCM</strong>
                <div class="switch">
                    <button
                        v-for="r in routes"
                        :key="r.id"
                        :class="{ on: route === r.id }"
                        @click="route = r.id"
                    >
                        {{ r.label }}
                    </button>
                </div>
            </div>

            <!-- заголовок, текст и кнопка отправки -->
            <div class="card">
                <strong>Сообщение</strong>
                <label>
                    Заголовок
                    <input
                        v-model="title"
                        maxlength="120"
                        placeholder="Заголовок уведомления"
                    />
                </label>
                <label>
                    Текст
                    <textarea
                        v-model="body"
                        rows="4"
                        maxlength="1000"
                        placeholder="Текст уведомления"
                    />
                </label>
                <p v-if="error" class="error">{{ error }}</p>
                <v-btn
                    block
                    color="primary"
                    :loading="sending"
                    :disabled="!canSubmit"
                    @click="submit"
                >
                    Отправить ({{ audience ?? 0 }})
                </v-btn>
            </div>

            <!-- отчёт по статусам после отправки -->
            <div v-if="report" class="card">
                <strong>Итог отправки объявление #{{ report.noticeId }}</strong>
                <p>
                    Всего: {{ report.total }}; Принято провайдером: {{ report.accepted }}; Ошибок: {{ report.failed }}
                </p>
                <div v-for="r in report.results" :key="r.device" class="eta">
                    <span>{{ r.device.slice(0, 8) }}…</span>
                    <strong>{{ r.status === "accepted" ? "accepted" : r.detail || "failed" }}</strong>
                </div>
            </div>
        </template>
    </section>
</template>
