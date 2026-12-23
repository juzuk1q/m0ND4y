<script setup lang="ts">
import { useFeed } from "../store";

// экран просмотра одного объявления (открывается при нажатии на push или из истории)
const store = useFeed();
const notify = defineEmits<{ open: [notice: { screen?: string; day?: string }] }>();
</script>

<template>
    <section>
        <h1>{{ store.selected?.title }}</h1>
        <p class="body">
            {{ store.selected?.body || store.selected?.summary }}
        </p>

        <!-- кнопка быстрого перехода к расписанию, если объявление связано с парами -->
        <v-btn
            v-if="store.selected?.screen === 'schedule'"
            block
            color="primary"
            @click="notify('open', store.selected)"
            >К расписанию</v-btn
        >
    </section>
</template>
