<script setup lang="ts">
import { mdiRefresh, mdiOpenInNew } from "@mdi/js";

interface NewsItem {
    id: number;
    title: string;
    date?: string;
}

// заголовки публикаций с surpk.ru и кнопка обновления
defineProps<{ news: NewsItem[]; newsError: boolean }>();
const notify = defineEmits<{ refresh: [] }>();
</script>

<template>
    <section>
        <!-- заголовок и кнопка обновления -->
        <div class="line">
            <h1>Новости</h1>
            <button @click="notify('refresh')" aria-label="обновить новости">
                <Icon :path="mdiRefresh" />
            </button>
        </div>
        <p class="meta">Сургутский политехнический колледж</p>
        <p v-if="newsError" class="error">Показаны сохранённые заголовки</p>

        <!-- карточки публикаций (открываются в браузере на сайте СПК) -->
        <a
            v-for="item in news"
            :key="item.id"
            class="card flex news"
            :href="'https://surpk.ru/news/view?id=' + item.id"
            target="_blank"
            rel="noopener"
        >
            <div class="grow">
                <small>{{ item.date || "СПК" }}</small>
                <strong>{{ item.title }}</strong>
            </div>
            <Icon :path="mdiOpenInNew" />
        </a>
        <a
            class="secondary"
            href="https://surpk.ru/news/index"
            target="_blank"
            rel="noopener"
        >
            Все новости СПК
        </a>
    </section>
</template>
