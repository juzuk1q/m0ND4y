<script setup lang="ts">
// обёртка для SVG-иконок из пакета @mdi/js
defineProps<{ path: string }>()
</script>

<template>
    <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path :d="path"/></svg>
</template>
