<script setup lang="ts">
import { computed, ref, watch } from "vue";
import type { Group } from "../school";

// экран первого запуска: пошаговый выбор подразделения (СП), группы и подгруппы
const props = defineProps<{ groups: Group[] }>();
const notify = defineEmits<{ done: [group: string, part: number] }>();

// список подразделений СП-1 - СП-4, отсортированный по номеру
const units = computed(() =>
    [...new Set(props.groups.map((g) => g.unit).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, "ru", { numeric: true }),
    ),
);

const unit = ref("");  // выбранное подразделение
const group = ref(""); // выбранная группа
const part = ref(0);   // подгруппа (0 = вся группа по умолчанию)

// группы только выбранного подразделения
const unitGroups = computed(() =>
    props.groups
        .filter((g) => !unit.value || g.unit === unit.value)
        .sort((a, b) => a.name.localeCompare(b.name, "ru", { numeric: true })),
);

// при смене СП сбрасываем группу, если её нет в новом СП
watch(unit, () => {
    if (!unitGroups.value.some((g) => g.id === group.value)) {
        group.value = "";
    }
});

// подтверждение выбора и переход в основное приложение
function submit() {
    if (!group.value) return;
    notify("done", group.value, part.value);
}
</script>

<template>
    <section class="onboard">
        <!-- приветственная шапка -->
        <div class="onboard-hero">
            <span class="brand-word">понедельник</span>
            <p>Выбери своё подразделение и группу, чтобы видеть расписание и получать уведомления.</p>
        </div>

        <!-- выбор подразделения в один ряд -->
        <div class="card">
            <strong>1. Подразделение</strong>
            <div class="choices units">
                <button
                    v-for="u in units"
                    :key="u"
                    :class="{ active: unit === u }"
                    @click="unit = u"
                >
                    {{ u }}
                </button>
            </div>
        </div>

        <!-- выбор группы из выбранного СП -->
        <div v-if="unit" class="card">
            <strong>2. Группа · {{ unit }}</strong>
            <select v-model="group" aria-label="Группа">
                <option value="" disabled>Выбери группу</option>
                <option v-for="g in unitGroups" :key="g.id" :value="g.id">
                    {{ g.name }}
                </option>
            </select>
        </div>

        <!-- необязательный шаг: выбор подгруппы и кнопка продолжения -->
        <div v-if="group" class="card">
            <strong>3. Подгруппа (необязательно)</strong>
            <p>По умолчанию показываются пары всей группы.</p>
            <div class="switch">
                <button
                    v-for="(label, i) in ['Вся группа', '1П', '2П']"
                    :key="i"
                    :class="{ on: part === i }"
                    @click="part = i"
                >
                    {{ label }}
                </button>
            </div>
            <v-btn block color="primary" @click="submit">Продолжить</v-btn>
        </div>
    </section>
</template>
