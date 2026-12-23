<script setup lang="ts">
import type { useNotifications } from "../logic/useNotifications";

// экран истории уведомлений (открывается по нажатию на колокольчик в шапке)
const props = defineProps<{ notifications: ReturnType<typeof useNotifications> }>();
const { events, statuses, noticeTitle, tap, isRead } = props.notifications;
</script>

<template>
    <section>
        <p v-if="!events.length" class="card">Уведомлений пока нет.</p>

        <!-- список всех уведомлений (клик открывает объявление и отмечает прочитанным) -->
        <button
            class="card"
            v-for="e in events"
            :key="e.eventId"
            @click="tap(e)"
        >
            <small
                >{{ new Date(e.at).toLocaleString("ru-RU") }} ·
                {{ isRead(e) ? "Прочитано" : statuses[e.status] }}</small
            ><strong>{{ e.title || noticeTitle(e.noticeId) }}</strong>
            <p>{{ e.text || [e.provider, e.route].join(" · ") }}</p>
        </button>
    </section>
</template>
