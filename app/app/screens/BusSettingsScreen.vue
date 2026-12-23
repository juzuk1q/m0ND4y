<script setup lang="ts">
import { mdiMapMarkerOutline, mdiChevronRight, mdiCheck } from "@mdi/js";
import type { useTransport } from "../logic/useTransport";

// экран настройки автобусов: выбор остановки возле СП-1 - СП-4 и нужных маршрутов
const props = defineProps<{ transport: ReturnType<typeof useTransport> }>();
const { q, sp, spFilter, draft, selectedLines, options, loadingLines, lineError,
    matching, draftStop, chooseStop, toggleLine, saveBus } = props.transport;
</script>

<template>
    <section>
        <h2>Остановка и направление</h2>

        <!-- карточка уже выбранной остановки (клик сбрасывает выбор и открывает список) -->
        <button v-if="draftStop" class="card flex stop" @click="draft = null; q = '';">
            <Icon :path="mdiMapMarkerOutline" />
            <div class="grow">
                <!-- название остановки и направление -->
                <strong>{{ draftStop.name }}</strong>
                <p>{{ draftStop.side }}</p>
            </div>
            <span class="link">Изменить</span>
        </button>

        <!-- режим выбора остановки: фильтр по СП, поиск и список остановок -->
        <template v-if="!draftStop">
            <!-- кнопки СП-1 - СП-4 в один ряд (повторный клик снимает фильтр) -->
            <div class="choices units">
                <button
                    v-for="u in sp"
                    :key="u"
                    :class="{ active: spFilter === u }"
                    @click="spFilter = spFilter === u ? '' : u"
                >
                    {{ u }}
                </button>
            </div>
            <input
                v-model="q"
                placeholder="Поиск остановки рядом с СПК"
                type="search"
            />
            <!-- список остановок возле корпусов СПК -->
            <div class="picker">
                <button
                    class="flex"
                    v-for="o in matching"
                    :key="o.id"
                    @click="chooseStop(o.id)"
                >
                    <Icon :path="mdiMapMarkerOutline" />
                    <div class="grow">
                        <strong>{{ o.name }}</strong>
                        <p>{{ o.side }} · {{ o.units.join(", ") }}</p>
                    </div>
                    <Icon :path="mdiChevronRight" />
                </button>
                <p v-if="!matching.length">Нет совпадений</p>
            </div>
        </template>

        <!-- режим выбора номеров маршрутов для выбранной остановки -->
        <template v-else>
            <h2>Какие автобусы показывать?</h2>
            <p>Выбери один или несколько маршрутов этой остановки.</p>
            <p v-if="loadingLines">Обновляем список...</p>
            <p v-if="lineError">
                Нет связи с табло.
                {{ options.length ? "Сохранённые маршруты." : "" }}
                <button class="link" @click="draft !== null && chooseStop(draft)">
                    Повторить
                </button>
            </p>
            <!-- плитки номеров автобусов (можно выбрать несколько) -->
            <div class="choices">
                <button
                    v-for="l in options"
                    :key="l"
                    :class="{ active: selectedLines.includes(l) }"
                    :aria-pressed="selectedLines.includes(l)"
                    @click="toggleLine(l)"
                >
                    <Icon
                        v-if="selectedLines.includes(l)"
                        :path="mdiCheck"
                    />{{ l }}
                </button>
            </div>
            <p v-if="!options.length && !loadingLines && !lineError">
                Для остановки нет активных маршрутов.
            </p>
            <v-btn
                block
                color="primary"
                :disabled="!selectedLines.length || loadingLines"
                @click="saveBus"
                >Сохранить</v-btn
            >
        </template>
    </section>
</template>
