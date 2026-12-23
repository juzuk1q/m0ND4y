<script setup lang="ts">
import ScheduleHeader from "../components/ScheduleHeader.vue";
import LessonList from "../components/LessonList.vue";
import type { useSchedule } from "../logic/useSchedule";

// расписание по дням недели (пн - сб)
defineProps<{ schedule: ReturnType<typeof useSchedule>; part: number }>();
</script>

<template>
    <section>
        <ScheduleHeader :schedule="schedule" :part="part" weekly />
        <div class="line section"><h2>Занятия</h2></div>
        <LessonList :schedule="schedule" />
    </section>
</template>
