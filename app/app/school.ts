// Чистые функции для дат, расписания и табло автобусов (покрыты тестами в app/test)
interface Named { id: string; name?: string | null }
export interface SpkBase {
  disciplines: Named[]; audithories: Named[]; teachers: Named[]; territories: Named[]; divisions: Named[]
  groups: { id: string; name: string; division: string }[]
}
interface SpkLesson {
  group: string; number_lesson: number; subgroup: number | null; discipline: string
  auditoria: string; teacher: string; territory: string; lesson_type?: string
}
export interface SpkDay { date: number; lessons: SpkLesson[] }
export interface Group { id: string; name: string; unit: string }
interface Lesson { group: string; number: number; part: number | null; subject: string; room: string; teacher: string; place: string }
interface Arrival { line: string; to: string; time: number }
interface ArrivalGroup extends Arrival { minutes: number[] }
export interface ForecastRow {
  stationId: number | string; arrivalTimeInSec?: number | string | null
  routeNumber?: number | string | null; whereGo?: string; lastStation?: string
}
interface Stop { id: number; name: string; side: string; units?: string[] }

// работа с датами и сеткой звонков СПК (часовой пояс Сургута UTC+5)
const dayMs = 86400000
export const dayKey = (ms: number = Date.now()) => new Date(Number(ms) + 18000000).toISOString().slice(0, 10)
export const midnight = (day: string) => Date.parse(day + 'T00:00:00+05:00')
export const shift = (key: string, n: number) => dayKey(midnight(key) + n * dayMs)
export const dateLabel = (day: string, options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long' }) =>
  new Date(midnight(day)).toLocaleDateString('ru-RU', { timeZone: 'Asia/Yekaterinburg', ...options })
export const starts = ['08:30', '10:00', '12:00', '13:30', '15:00', '16:30', '18:00', '19:30']
export function periodStart(day: string, index: number): number | null {
  const time = starts[index - 1]
  return time ? Date.parse(day + 'T' + time + ':00+05:00') : null
}

// сборка удобного расписания из сырых справочников и массива занятий СПК
export function normalize(base: SpkBase, calendar: SpkDay[]) {
  const byId = (k: Exclude<keyof SpkBase, 'groups'>): Record<string, string | undefined> =>
    Object.fromEntries(base[k].map(o => [o.id, o.name?.trim()]))
  const title = byId('disciplines'), room = byId('audithories'), teacher = byId('teachers'), place = byId('territories'), unit = byId('divisions')
  const groups: Group[] = base.groups.map(g => ({ id: g.id, name: g.name, unit: unit[g.division]?.split(' ')[0]?.replace(/[()]/g, '') || '' }))
  const days: Record<string, Lesson[]> = {}
  for (const d of calendar) days[dayKey(d.date)] = d.lessons.map(l => ({
    group: l.group, number: l.number_lesson, part: l.subgroup, subject: title[l.discipline] || 'Дисциплина не указана',
    room: room[l.auditoria] || '', teacher: teacher[l.teacher] || '', place: place[l.territory]?.split(' ')[0]?.replace(/[()]/g, '') || ''
  }))
  if (!groups.length || !Object.values(days).some(rows => rows.length)) throw Error('Пустой ответ СПК')
  return { groups, days, at: Date.now() }
}

// фильтрация пар дня по группе и подгруппе (общие пары с part=0/null попадают всем)
export const forGroup = (day: Lesson[] | undefined, group: string, part: number) =>
  day?.filter(l => l.group === group && (!part || !l.part || l.part === part)).sort((a, b) => a.number - b.number) ?? []
export const isPractice = (lesson?: Pick<Lesson, 'room' | 'subject'>) => /производственн.*практик/i.test(lesson?.room + ' ' + lesson?.subject)

// преобразование сырого ответа табло Сургута в список прибытий и группировка до 3 ближайших рейсов
export function forecasts(data: ForecastRow[], id: number, when: number): Arrival[] {
  return data.filter(r => Number(r.stationId) === id && r.arrivalTimeInSec != null && Number(r.arrivalTimeInSec) >= 0 && r.routeNumber != null)
    .map(r => ({ line: String(r.routeNumber), to: r.whereGo || r.lastStation || '', time: when + 1000 * Number(r.arrivalTimeInSec) }))
    .sort((a, b) => a.time - b.time)
}
export function arrivalGroups(board: Arrival[], chosen: string[], now: number): ArrivalGroup[] {
  const groups = new Map<string, ArrivalGroup>()
  for (const x of board) {
    if (!chosen.includes(x.line) || x.time < now - 15000) continue
    const key = x.line + ' ' + x.to
    let row = groups.get(key)
    if (!row) groups.set(key, row = { ...x, minutes: [] })
    if (row.minutes.length < 3) row.minutes.push(Math.max(0, Math.ceil((x.time - now) / 60000)))
  }
  return [...groups.values()]
}

// поиск остановки по названию, направлению или точному ID (без учёта регистра, №, точек и ё/е)
export function searchStops<T extends Stop>(stations: T[], query: string): T[] {
  const fold = (s: string) => s.toLowerCase().replace(/[№\s.]/g, '').replace(/ё/g, 'е')
  const term = fold(query)
  const names = stations.filter(x => fold(x.name).includes(term))
  if (names.length) return names
  const matches = stations.filter(x => fold(x.name + ' ' + x.side).includes(term))
  return matches.length ? matches : stations.filter(x => String(x.id) === term)
}
