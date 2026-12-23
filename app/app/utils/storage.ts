import { useFeed } from "../store";

// чтение JSON из localStorage с префиксом "mon:" (если ключа нет - возвращаем fallback)
export function get<T>(key: string, fallback: T): T {
    return JSON.parse(localStorage.getItem("mon:" + key) || "null") ?? fallback;
}

// запись JSON в localStorage с защитой от переполнения памяти
export function put(key: string, value: unknown) {
    try {
        localStorage.setItem("mon:" + key, JSON.stringify(value));
    } catch {
        useFeed().info = "Недостаточно места для сохранения";
    }
}
