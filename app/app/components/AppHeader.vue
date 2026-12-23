<script setup lang="ts">
import { mdiArrowLeft, mdiBellOutline } from "@mdi/js";

defineProps<{
    title: string;      // заголовок
    groupName?: string; // номер группы
    part: number;       // подгруппа : 0 - все; 1 - 1ПГ; 2 - 2ПГ
    hasUnread: boolean; // прочитано или нет
}>();

const notify = defineEmits<{
    back: [];           // назад
    navigate: [tab: "Сегодня" | "Профиль"]; // профиль
    notifications: [];  // уведомления
}>();
</script>

<template>
    <!-- доп. хеадер для уведомлений -->
    <header v-if="title">
        <button aria-label="назад" class="icon" @click="notify('back')">
            <Icon :path="mdiArrowLeft" />
        </button>
        <strong>{{ title }}</strong>
        <slot />
    </header>

    <!-- основной -->
    <header v-else>
        <button class="brand" @click="notify('navigate', 'Сегодня')">
            <span>понедельник</span>
        </button>
        <button class="pill" @click="notify('navigate', 'Профиль')">
            {{ groupName }} · {{ part ? part + "П" : "" }}
        </button>
        <button class="icon" aria-label="уведы" @click="notify('notifications')">
            <Icon :path="mdiBellOutline" />
            <b v-if="hasUnread" />
        </button>
    </header>
</template>
