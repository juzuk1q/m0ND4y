import { ref } from "vue";
import { useFeed } from "../store";

// управление навигацией: основная вкладка (store.tab), подэкран (panel) и открытое объявление (store.current)
export function useNavigation(onTab: (tab: string) => void) {
    const store = useFeed();
    const panel = ref("");      // название открытого подэкрана (например «Уведомления» или «Отправка»), пусто = главные вкладки

    // переключение на основную вкладку снизу
    function navigate(tab: string) {
        panel.value = "";       // закрываем подэкран
        store.current = 0;      // закрываем открытое объявление
        store.tab = tab;        // сохраняем выбранную вкладку
        onTab(tab);             // вызываем действие при переходе (например обновить новости/оценки)
        window.scrollTo(0, 0);  // прокрутка вверх
    }

    // кнопка «Назад» (в шапке и аппаратная на Android); возвращает true, если было что закрывать
    function back() {
        if (store.current) {
            store.current = 0;  // сначала закрываем открытое объявление
            return true;
        }
        if (panel.value) {
            panel.value = "";   // затем закрываем подэкран
            return true;
        }
        return false;           // дальше обрабатывает app/store (вернуться на «Сегодня» или свернуть)
    }

    // открыть подэкран поверх вкладок (автобусы, уведомления, импорт, панель отправки)
    function show(k: string) {
        store.current = 0;
        panel.value = k;
        window.scrollTo(0, 0);
        if (k === "Уведомления") store.refresh(); // при открытии истории подтягиваем свежие события с сервера
    }

    return { panel, navigate, back, show };
}
