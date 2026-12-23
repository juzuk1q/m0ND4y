// форматирование времени (ЧЧ:ММ) в часовом поясе Сургута (UTC+5)
export const viewTime = (t: number) =>
    new Date(t).toLocaleTimeString("ru-RU", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Yekaterinburg",
    });
