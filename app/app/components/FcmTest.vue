<script setup lang="ts">
import { ref } from "vue";
import { PushNotifications } from "@capacitor/push-notifications";
import { useFeed } from "../store";

const store = useFeed();    // общее состояние push-уведомлений из store.ts
const field = ref<HTMLInputElement>(); // ссылка на поле с токеном (чтобы выделять текст)
const message = ref("");    // текст результата копирования

// спросим разрешение у Android и просим Firebase выдать FCM-токен
async function requestToken() {
    message.value = "";                     // сообщение
    store.testToken = "";                   // токен
    store.states.fcm = "Ожидание токена…";  // статус токена
    try {
        // открываем окно с разрешением
        const { receive } = await PushNotifications.requestPermissions();
        // если у нам не выдали разрешение, показываем инструкцию.
        if (receive !== "granted") {
            store.states.fcm = "Разрешите уведомления в настройках Android";
            return;
        }
        await PushNotifications.register(); // просим капаситора связаться с firebase
    } catch {
        store.states.fcm = "Проверьте интернет и сервисы Google!"; // ошибку выводим
    }
}

// копируем токен в буфер
async function copyToken() {
    try {
        // пытаемся скопировать токен в буфер
        await navigator.clipboard.writeText(store.testToken);
        message.value = "Токен скопирован";
    } catch {
        // выделяем поле и пробуем скопировать через execCommand
        field.value?.focus();
        field.value?.select();
        message.value = document.execCommand("copy")
            ? "Токен скопирован"
            : "долгим нажатием попробуй и скопируй вручную";
    }
}
</script>

<template>
    <div class="card">
        <strong>тест Firebase</strong>
        <!-- запрос разрешения и новый FCM-токена -->
        <v-btn block color="primary" @click="requestToken">FCM-токен</v-btn>
        <!-- показываем поле, кнопку копирования и статус копирования, если получили токен -->
        <template v-if="store.testToken">
            <input ref="field" readonly aria-label="FCM-токен" :value="store.testToken" @click="field?.select()" />
            <v-btn block variant="tonal" @click="copyToken">Скопировать токен</v-btn>
            <p role="status">{{ message }}</p>
        </template>
        <!-- иначе показываем статус подключения к Firebase -->
        <p v-else role="status">{{ store.states.fcm }}</p>
    </div>
</template>
