import { Capacitor, CapacitorHttp } from "@capacitor/core";
import { normalize, midnight, forecasts, type SpkBase, type SpkDay, type ForecastRow } from "./school";

const native = Capacitor.getPlatform() === "android";
const college = "https://surpk.ru/";                                  // сайт и API расписания СПК
const city = "https://bus.admsurgut.ru/php/apiRequest.php?";          // городское табло Сургута

// универсальный HTTP-запрос на Android через CapacitorHttp
async function load(url: string, post: object | null = null, html = false): Promise<unknown> {
  const method = post ? "POST" : "GET",
    headers: Record<string, string> = post ? { "Content-Type": "application/json" } : {};
  if (native) {
    const result = await CapacitorHttp.request({
      url,
      method,
      headers,
      ...(post ? { data: post } : {}),
      responseType: html ? "text" : "json",
      connectTimeout: 10000,
      readTimeout: 18000,
    });
    if (result.status !== 200) throw Error("HTTP " + result.status);
    return !html && typeof result.data === "string"
      ? JSON.parse(result.data)
      : result.data;
  }
  const response = await fetch(url, {
    method,
    headers,
    body: post ? JSON.stringify(post) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw Error(String(response.status));
  return html ? response.text() : response.json();
}

// загрузка справочников и расписания СПК на выбранную неделю
export async function schedule(day: string) {
  const [a, b] = (await Promise.all([
    load(college + "api/schedule/index"),
    load(college + "api/schedule/schedule?date=" + midnight(day)),
  ])) as [{ baseInfo: { data: SpkBase } }, { schedule: { data: { schedule: SpkDay[] } } }];
  return normalize(a.baseInfo.data, b.schedule.data.schedule);
}

// парсинг заголовков новостей с главной HTML-страницы surpk.ru
export async function news() {
  const html = (await load(college, null, true)) as string;
  const doc = new DOMParser().parseFromString(html, "text/html");
  const list = [...doc.querySelectorAll('a[href^="/news/view?id="]')]
    .map((a) => {
      const id = Number(
        new URL(a.getAttribute("href") ?? "", college).searchParams.get("id"),
      );
      const card = a.parentElement?.parentElement;
      return {
        id,
        title: card?.querySelector('[class$="-title"]')?.textContent?.trim() ?? "",
        date: card?.querySelector('[class$="-date"]')?.textContent?.trim() ?? "",
      };
    })
    .filter((n) => n.id && n.title);
  if (!list.length) throw Error("Нет публикаций");
  return list;
}

// анонимный экран для общественного транспорта; данные устройства не передаются
const wuid = Math.floor(Math.random() * 1e12);
async function transport<T>(operation: string, id?: number): Promise<T[]> {
  const cd = operation + ".php";
  const result = (await load(city + cd, {
    ct: 26,
    reg: 86002,
    w: -1,
    t: "11111111-50b3-4fec-b922-8a50a1d38366",
    cd,
    data: { wuid, ...(id ? { sid: id } : {}) },
  })) as { r?: string; data?: unknown };
  if (result.r !== "ok" || !Array.isArray(result.data))
    throw Error("Городское табло недоступно");
  return result.data as T[];
}

// активные маршруты выбранной остановки
export const routes = async (id: number) =>
  [
    ...new Set(
      (await transport<{ isActive?: number; number?: string | number | null }>("getStationRoutes", id))
        .filter((l) => l.isActive !== 0 && l.number != null)
        .map((l) => String(l.number)),
    ),
  ].sort((a, b) => a.localeCompare(b, "ru", { numeric: true }));

// прогноз прибытия автобусов на остановку
export const busTimes = async (id: number) => {
  const at = Date.now();
  return {
    at,
    board: forecasts(await transport<ForecastRow>("getStationForecasts", id), id, at),
  };
};
