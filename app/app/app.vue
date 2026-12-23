<script setup lang="ts">
import { computed, ref } from "vue";
import AppHeader from "./components/AppHeader.vue";
import ProfileView from "./screens/ProfileScreen.vue";
import NewsView from "./screens/NewsScreen.vue";
import BottomNavigation from "./components/BottomNavigation.vue";
import BusSettingsView from "./screens/BusSettingsScreen.vue";
import NotificationsView from "./screens/NotificationsScreen.vue";
import NoticeView from "./screens/NoticeScreen.vue";
import GradesView from "./screens/GradesScreen.vue";
import ScheduleView from "./screens/ScheduleScreen.vue";
import HomeView from "./screens/HomeScreen.vue";
import SendPanelView from "./screens/SendPanelScreen.vue";
import OnboardingView from "./screens/OnboardingScreen.vue";
import { mdiBellOutline, mdiCheckAll, mdiTrashCanOutline } from "@mdi/js";
import { shift } from "./school";
import { useFeed } from "./store";
import { useSettings } from "./logic/useSettings";
import { useSchedule } from "./logic/useSchedule";
import { useNews } from "./logic/useNews";
import { useNavigation } from "./logic/useNavigation";
import { useTransport } from "./logic/useTransport";
import { useNotifications } from "./logic/useNotifications";
import { useAppLifecycle } from "./logic/useAppLifecycle";

// корневой компонент приложения: здесь создаются и связываются все контроллеры
const store = useFeed();        // хранилище push, аккаунта и объявлений
const now = ref(Date.now());    // текущее время (обновляется по таймеру)
const profile = useSettings();  //
const { settings, onboarded, finishOnboarding, preferences } = profile;

// завершение первого запуска (выбор СП, группы и подгруппы)
function completeOnboarding(groupId: string, part: number) {
    finishOnboarding(groupId, part);
    syncCalendar();
    preferences(group.value?.unit);
}

// контроллеры вкладок: расписание, новости, навигация
const schedule = useSchedule(settings, now);
const { today, day, cal, group, syncCalendar, selectDay } = schedule;

const newsFeed = useNews();
const { news, newsError, refreshNews } = newsFeed;

const navigation = useNavigation((tab) => {
    if (tab === "Сегодня") selectDay(today.value);
    if (tab === "Пары" && new Date(day.value).getUTCDay() === 0) selectDay(shift(day.value, 1));
    if (tab === "Новости") refreshNews();
});
const { panel, navigate, show, back } = navigation;

// контроллеры автобусов, оценок и истории уведомлений
const currentUnit = computed(() => group.value?.unit ?? "");
const transport = useTransport(settings, now, navigation, currentUnit);
const { stop, lines, editBus } = transport;

const notifications = useNotifications(navigation, schedule);
const { readCount, hasUnread, updateHistory, noticeTitle, tap, openTarget } = notifications;

// запуск приложения, фоновый таймер и синхронизация при возврате из фона
useAppLifecycle(
    now, profile, navigation, schedule, transport, newsFeed,
);
</script>

<template>
    <v-app>
        <!-- первый запуск: пока группа не выбрана, показываем экран приветствия -->
        <main v-if="!onboarded">
            <OnboardingView :groups="cal.groups" @done="completeOnboarding" />
        </main>

        <!-- основной интерфейс после первичной настройки -->
        <template v-else>
        <main>
            <!-- верхняя шапка (главная или с кнопкой «Назад» для подэкранов) -->
            <AppHeader
                :title="store.current ? 'Уведомление' : panel"
                :group-name="group?.name"
                :part="settings.part"
                :has-unread="hasUnread"
                @back="back"
                @navigate="navigate"
                @notifications="show('Уведомления')"
            >
                <!-- кнопки «Прочитать все» и «Удалить прочитанные» на экране истории -->
                <div v-if="panel === 'Уведомления' && !store.current" class="history-tools">
                    <button class="icon" aria-label="Прочитать все" title="Прочитать все"
                        :disabled="!hasUnread" @click="updateHistory(false)">
                        <Icon :path="mdiCheckAll" />
                    </button>
                    <button class="icon" aria-label="Удалить прочитанные" title="Удалить прочитанные"
                        :disabled="!readCount" @click="updateHistory(true)">
                        <Icon :path="mdiTrashCanOutline" />
                    </button>
                </div>
            </AppHeader>

            <!-- подэкраны (показываются поверх основных вкладок) -->
            <NoticeView v-if="store.current" @open="openTarget" />
            <BusSettingsView v-else-if="panel === 'Мои автобусы'" :transport="transport" />
            <NotificationsView v-else-if="panel === 'Уведомления'" :notifications="notifications" />
            <SendPanelView
                v-else-if="panel === 'Отправка'"
                :groups="cal.groups"
                :default-group="settings.group"
                :default-provider="settings.provider"
                :default-route="settings.route"
            />

            <!-- основные вкладки нижнего меню -->
            <HomeView
                v-else-if="store.tab === 'Сегодня'"
                :schedule="schedule"
                :transport="transport"
                :part="settings.part"
                :now="now"
                @week="navigate('Пары')"
            />
            <ScheduleView
                v-else-if="store.tab === 'Пары'"
                :schedule="schedule"
                :part="settings.part"
            />
            <GradesView v-else-if="store.tab === 'Оценки'" />
            <NewsView
                v-else-if="store.tab === 'Новости'"
                :news="news"
                :news-error="newsError"
                @refresh="refreshNews"
            />
            <ProfileView
                v-else
                v-model:group="settings.group"
                v-model:part="settings.part"
                v-model:provider="settings.provider"
                v-model:route="settings.route"
                :groups="cal.groups"
                :stop-name="stop?.name"
                :lines="lines"
                @sync-calendar="syncCalendar"
                @edit-bus="editBus"
            />
        </main>

        <!-- нижняя навигация; долгое нажатие на «Профиль» открывает панель отправки -->
        <BottomNavigation
            :active-tab="panel ? '' : store.tab"
            @select="navigate"
            @hold-profile="show('Отправка')"
        />
        </template>

        <!-- всплывающий баннер, когда push приходит при открытом приложении -->
        <button v-if="store.banner" class="banner flex" @click="tap(store.banner)">
            <Icon :path="mdiBellOutline" />{{ noticeTitle(store.banner.noticeId) }}
        </button>

        <!-- нижнее всплывающее сообщение о статусах и ошибках -->
        <v-snackbar
            :model-value="!!store.info"
            @update:model-value="store.info = ''"
            :timeout="3500"
            style="bottom: 90px"
            >{{ store.info }}</v-snackbar
        >
    </v-app>
</template>
