import { ref } from "vue";
import campus from "../campus.json";        // запасной список новостей, если сайт СПК недоступен по каким-либо причинам
import * as net from "../network";
import { get, put } from "../utils/storage";

// загрузка и кэширование новостей с главной страницы СПК
export function useNews() {
    const news = ref(get("news", campus)),  // сначала берём сохранённые новости или встроенный кэш
        newsError = ref(false);             // флаг ошибки загрузки

    // подтянуть свежие заголовки с surpk.ru и сохранить локально
    async function refreshNews() {
        try {
            news.value = await net.news();
            put("news", news.value);
            newsError.value = false;
        } catch {
            newsError.value = true;
        }
    }

    return { news, newsError, refreshNews };
}
