<script setup lang="ts">
import { computed } from "vue";
import { mdiBus, mdiChevronRight } from "@mdi/js";
import { useFeed } from "../store";

// вкладка «Профиль»: настройки учёбы, автобусов и подключения push-уведомлений
const store = useFeed();
const props = defineProps<{
    groups: { id: string; name: string; unit: string }[];
    stopName?: string;
    lines: string[];
}>();

// двусторонние привязки к settings из app.vue
const group = defineModel<string>("group", { required: true });
const part = defineModel<number>("part", { required: true });
const provider = defineModel<"fcm">("provider", { required: true });
const route = defineModel<"direct" | "cns">("route", { required: true });
const notify = defineEmits<{ syncCalendar: []; editBus: [] }>();

const routes = ["direct", "cns"] as const;
const sortedGroups = computed(() =>
    [...props.groups].sort((a, b) =>
        a.name.localeCompare(b.name, "ru", { numeric: true }),
    ),
);

// выделение UUID устройства по клику для удобного копирования
function selectId(event: Event) {
    if (event.target instanceof HTMLInputElement) event.target.select();
}
</script>

<template>
    <section>
        <h1>Профиль</h1>

        <!-- блок учёбы: группа, подгруппа и переход к настройке автобусов -->
        <h2>Моя учёба</h2>
        <label
            >Группа<select
                v-model="group"
                aria-label="Группа"
                @change="notify('syncCalendar')"
            >
                <option v-for="g in sortedGroups" :key="g.id" :value="g.id">
                    {{ g.name }} · {{ g.unit }}
                </option>
            </select></label
        >
        <div class="switch">
            <button
                v-for="(v, i) in ['Вся группа', '1П', '2П']"
                :key="i"
                :class="{ on: part === i }"
                @click="part = i"
            >
                {{ v }}
            </button>
        </div>
        <button class="card flex" @click="notify('editBus')">
            <Icon :path="mdiBus" />
            <div class="grow">
                <strong>Мои автобусы</strong>
                <p>{{ stopName }} · {{ lines.join(", ") }}</p>
            </div>
            <Icon :path="mdiChevronRight" />
        </button>

        <!-- блок push-уведомлений: Firebase FCM, маршрут (напрямую / Yandex CNS) и регистрация -->
        <h2>Уведомления</h2>
        <div class="card">
            <strong>Push-уведомления (Firebase FCM)</strong>
            <p v-if="!store.apiBase && !store.account">Доступна проверка доставки через Firebase. Авторассылка по группе пока не подключена.</p>
            <div class="switch">
                <button
                    v-for="r in routes"
                    :key="r"
                    :class="{ on: route === r }"
                    @click="route = r"
                >
                    {{ r === "cns" ? "Yandex CNS" : "Напрямую" }}
                </button>
            </div>
            <p>
                {{
                    store.flags[provider]
                        ? store.states[provider]
                        : "Для этой сборки нет конфигурации google-services.json"
                }}
            </p>
            <v-btn
                v-if="store.flags[provider]"
                @click="store.enable(provider)"
                block
                color="primary"
                >Включить уведомления</v-btn
            >
        </div>

        <!-- отладочная карточка для копирования FCM-токена и ID устройства -->
        <details v-if="store.fcmTest && store.flags.fcm">
            <summary>Проверка Firebase</summary>
            <FcmTest />
            <template v-if="store.account">
                <label>ID устройства<input readonly :value="store.account.id" @click="selectId" /></label>
            </template>
        </details>

        <!-- локальное тестовое уведомление через 7 сек без сервера -->
        <v-btn block color="primary" variant="tonal" @click="store.test"
            >Локальный тест уведомлений</v-btn
        >
    </section>
</template>
