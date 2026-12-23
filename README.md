# monday (понедельник). учебный прототип для Android

Версия 1.0 для Android. Пакет `io.juzuk1q.github.monday`. Прототип выполнен в рамках производственной практики (задание 6.14 "Мобильное Android-приложение на основе веб-технологий").

**[Скачать APK для Android · v1.0.0](https://github.com/juzuk1q/m0ND4y/releases/download/v1.0.0/monday-v1.0.0.apk)** · [Страница релиза](https://github.com/juzuk1q/m0ND4y/releases/tag/v1.0.0)

Для проверки push-уведомлений запустите [локальный бэкенд](#бэкенд) на компьютере и выполните `adb reverse tcp:8000 tcp:8000` для подключённого телефона. В APK задан адрес `http://127.0.0.1:8000`.

## 1. Цель проекта

Исследовать создание устанавливаемого Android-приложения на веб-стеке с поддержкой облачных push-уведомлений (напрямую через Firebase Cloud Messaging и через Yandex Cloud Notification Service) исключительно с помощью готовых плагинов Capacitor, без написания собственного нативного кода на Java/Kotlin.

## 2. Реализованный функционал

- **Первый запуск (онбординг):** пошаговый выбор подразделения (**СП-1 - СП-4**), группы и подгруппы.
- **Расписание СПК:** просмотр пар на сегодня и по рабочей неделе (Пн-Сб, без воскресенья), фильтрация по подгруппе, подсветка ближайшей пары, часовой пояс Сургута, офлайн-кэш.
- **Общественный транспорт:** живой прогноз прибытия с табло Сургута для 22 остановок рядом с корпусами **СП-1 - СП-4** с фильтром по СП и выбором маршрутов.
- **Новости СПК:** загрузка заголовков с главной страницы `surpk.ru` с запасным локальным снимком.
- **Оценки:** вкладка-заглушка (раздел заложен под дальнейшую разработку).
- **Регистрация устройства и push-уведомления:**
  - автоматическая регистрация устройства (`POST /devices`) с выдачей Bearer-секрета (в БД хранится только SHA-256 хэш)
  - получение FCM-токена через `@capacitor/push-notifications` и привязка на сервере (`PUT /tokens/fcm`)
  - отправка push-уведомлений **напрямую через Firebase (FCM)** и **через Yandex CNS** (`boto3 SNS API`)
  - приём уведомлений в открытом приложении, в свёрнутом и после закрытия процесса
  - переход к карточке объявления по нажатию и кнопкой "К расписанию" при привязке к парам, подтверждение статусов `received` / `opened`
  - экран истории уведомлений с кнопками **"Прочитать все"** и **"Удалить прочитанные"** (синхронизируются с сервером).
- **Встроенная панель отправки:** короткий тап на "Профиль" открывает профиль, удержание ~650 мс открывает экран "Отправка" (получатели: *Себе*, *Группа*, *СП*, *Всем*; маршрут: *Напрямую* / *Yandex CNS*; число адресатов, подтверждение и отчёт по статусам). Массовые режимы защищены серверным флагом `can_broadcast`, `ADMIN_KEY` и ключи провайдеров в APK не попадают.
- **Консольная утилита отправки с ПК (`backend/send.py`):** отправка одному устройству или по фильтрам `--group`, `--unit`, `--all` со своим заголовком и текстом.

## 3. Технологический стек

| Слой | Технологии |
| --- | --- |
| Клиент (SPA) | Nuxt 4, Vue 3, Vuetify 3, TypeScript, Pinia, шрифты Manrope + Unbounded |
| Мобильная обёртка | Capacitor 7 (`@capacitor/android`, `@capacitor/app`, `@capacitor/push-notifications`, `@capacitor/local-notifications`) |
| Бэкенд | Python 3.13, FastAPI, Pydantic, psycopg, firebase-admin, boto3 (Yandex CNS) |
| База данных | PostgreSQL (схема `monday`, SQL-миграции в `backend/migrations/`) |
| Тестирование | `vue-tsc`, `node --test`, `unittest` + FastAPI `TestClient` |

## 4. Архитектура

Проект построен как модульный монолит с чётким разделением слоёв:

- **`app/app/screens/`** - экраны приложения (`HomeScreen`, `ScheduleScreen`, `GradesScreen`, `NewsScreen`, `ProfileScreen`, `OnboardingScreen`, `BusSettingsScreen`, `NotificationsScreen`, `NoticeScreen`, `SendPanelScreen`).
- **`app/app/components/`** - переиспользуемые UI-компоненты (`AppHeader`, `BottomNavigation`, `LessonList`, `ScheduleHeader`, `FcmTest`, `Icon`).
- **`app/app/logic/`** - реактивная бизнес-логика (`useSettings`, `useSchedule`, `useTransport`, `useNews`, `useNavigation`, `useNotifications`, `useAppLifecycle`).
- **`app/app/store.ts`, `network.ts`, `payload.ts`, `school.ts`** - хранилище Pinia (API и push-события), HTTP-доступ (через `CapacitorHttp` на Android), разбор конвертов уведомлений и чистые функции расчёта.
- **`app/app/*.json`** - изменяемые справочники (`stations.json`, `initial.json`, `campus.json`).
- **`backend/main.py`, `providers.py`, `send.py`, `migrations/`** - REST API, адаптеры FCM и Yandex CNS, CLI-отправщик и схема БД PostgreSQL.

Собственный нативный код на Java/Kotlin отсутствует; `app/android/` генерируется стандартно через Capacitor.

## 5. Backend API и демонстрационные данные

После запуска сервера интерактивная OpenAPI-схема доступна на `http://127.0.0.1:8000/docs`. Начальные демонстрационные объявления (ID 1–6) загружаются миграцией `backend/migrations/202612210001_monday.sql`.

| Метод и путь | Авторизация | Назначение | Пример тела запроса |
| --- | --- | --- | --- |
| `POST /devices` | нет | Регистрация устройства, выдаёт `{id, access}` | `{"username":"Студент"}` |
| `PUT /tokens/fcm` | Bearer `access` | Сохранение FCM-токена устройства | `{"token":"<fcm_token>"}` |
| `PUT /preferences` | Bearer `access` | Сохранение группы, подгруппы, СП, маршрута | `{"group":"0c09b4f4-e75b-11ee-b9ad-929b492a72f2","part":2,"unit":"СП-4","provider":"fcm","route":"direct"}` |
| `GET /notices` | Bearer `access` | Общие и личные объявления устройства | - |
| `GET /history` | Bearer `access` | Последние 100 событий доставки | - |
| `PUT /history/{event_id}/{status}` | Bearer `access` | Подтверждение `received` или `opened` | - |
| `PUT /history/read` | Bearer `access` | Массовая отметка "Прочитать все" | `{"ids":["<event_uuid>"]}` |
| `POST /history/delete-read` | Bearer `access` | Удаление прочитанных событий | `{"ids":["<event_uuid>"]}` |
| `GET /panel/audience` | Bearer `access` | Число адресатов и флаг `canBroadcast` | query: `?target=self&provider=fcm` |
| `POST /panel/send` | Bearer `access` | Отправка из панели (`self`, `group`, `unit`, `all`) | `{"target":"self","title":"Проверка","body":"Тест","provider":"fcm","route":"cns"}` |
| `PUT /devices/{id}/broadcast` | Bearer `ADMIN_KEY` | Выдача/отзыв права массовой рассылки | `{"enabled":true}` |
| `POST /send` | Bearer `ADMIN_KEY` | Адресная отправка (готовый `notice` или `title`+`body`) | `{"device":"<uuid>","title":"Тест","body":"Текст","provider":"fcm","route":"direct"}` |

## 6. Сборка APK и локальный запуск

Требования: Node.js 24, JDK 21, Android SDK Platform 35, Build Tools 35, Python 3.11+, PostgreSQL.

### Бэкенд

1. Создайте БД PostgreSQL и выполните по порядку SQL-файлы из `backend/migrations/` (`202612210001_monday.sql`, `202612220001_history.sql`, `202612230001_sender.sql`).
2. Скопируйте `backend/.env.example` в `backend/.env` и заполните `DATABASE_URL`, `ADMIN_KEY`, `FCM_CREDENTIALS` (путь к сервисному JSON Firebase) и при использовании Yandex CNS - `CNS_GCM_ARN`, `CNS_KEY_ID`, `CNS_SECRET`.
3. Установите зависимости и запустите сервер (либо воспользуйтесь `backend\start-local.cmd` для локального стенда):

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
.\.venv\Scripts\python -m uvicorn main:app --host 127.0.0.1 --port 8000
```

4. Для отправки тестового push с ПК (когда приложение свёрнуто или закрыто):

```powershell
cd backend
.\.venv\Scripts\python send.py -t "Проверка" -b "FCM напрямую" -r direct
.\.venv\Scripts\python send.py -t "Проверка CNS" -b "Через Yandex CNS" -r cns
```

### Клиент и сборка Android APK

1. Положите клиентский файл Firebase `google-services.json` в `app/android/app/` (после первого `npx cap add android`). В `AndroidManifest.xml` должно быть разрешение `android.permission.POST_NOTIFICATIONS`.
2. Для локальной отладки с телефоном по ADB пробросьте порт: `adb reverse tcp:8000 tcp:8000`.
3. Соберите SPA и APK (или выполните `.\build.cmd` из корня репозитория):

```powershell
cd app
$env:MONDAY_API_URL="http://127.0.0.1:8000"
$env:MONDAY_FCM_TEST="1"
npm ci
npm run typecheck
npm test
npm run generate
npx cap add android        # только при первой сборке
npx cap sync android
cd android
.\gradlew.bat assembleDebug
```

Готовый APK: `app/android/app/build/outputs/apk/debug/app-debug.apk`.

### Автотесты

- Клиент: `cd app && npm run typecheck && npm test`
- Бэкенд (использует только отдельную временную БД `TEST_DATABASE_URL`, без реальных запросов к провайдерам): `cd backend && .\.venv\Scripts\python -m unittest -v test_api`

## 7. Выявленные возможности и ограничения

Подробная таблица фактических испытаний на физическом устройстве (POCO, порт ColorOS 17) приведена в [REPORT.md](./REPORT.md).

- **FCM напрямую и через Yandex CNS:** подтверждены регистрация токена, доставка в открытом, свёрнутом и закрытом приложении, переход по нажатию, история, "Прочитать все" и "Удалить прочитанные".
- **Huawei Push Kit (HMS):** не реализован и не проверялся из-за отсутствия тестового устройства со службами HMS Core / AppGallery и конфигурации `agconnect-services.json`.
- **Источники СПК и ИТС Сургут:** используются публичные веб-интерфейсы (`surpk.ru`, `bus.admsurgut.ru`), на Android запросы идут через `CapacitorHttp` (без ограничений CORS браузера).
