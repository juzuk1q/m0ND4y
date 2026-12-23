"""HTTP API приложения monday. Только сервер работает со схемой monday в PostgreSQL."""
import hashlib
import os
import secrets
from typing import Annotated, Literal
from uuid import UUID, uuid4

import psycopg
from psycopg.types.json import Jsonb
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

import providers

# загружаем переменные окружения из backend/.env (строка подключения к БД, ADMIN_KEY, ключи провайдеров)
load_dotenv()

# создаём HTTP-приложение FastAPI; схема документации доступна по адресу /docs
app = FastAPI(title="monday", version="1.0")

# разрешаем запросы с локального браузера и Capacitor WebView
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost",
        "https://localhost",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_methods=["GET", "POST", "PUT"],
    allow_headers=["Authorization", "Content-Type"],
)

# допустимый push-провайдер (Firebase FCM)
Provider = Literal["fcm"]


# подключение к локальной базе PostgreSQL (адрес берётся из DATABASE_URL в .env)
def db():
    url = os.getenv("DATABASE_URL")
    if not url:
        raise HTTPException(503, "DATABASE_URL не задан")
    # prepare_threshold=None отключает кэш prepared statements (безопасно для пулеров), timeout 7 сек
    return psycopg.connect(url, prepare_threshold=None, connect_timeout=7)


# --- Модели входящих JSON-запросов (FastAPI автоматически проверяет типы и ограничения) ---

class Device(BaseModel):
    # имя пользователя устройства: от 1 до 60 символов, не может состоять только из пробелов
    username: str = Field(min_length=1, max_length=60, pattern=r"\S")


class Token(BaseModel):
    # push-токен от FCM: без пробелов, от 10 до 4096 символов
    token: str = Field(min_length=10, max_length=4096, pattern=r"^\S+$")


class Delivery(BaseModel):
    # задание на адресную отправку одного объявления одному устройству
    # можно передать либо готовый notice (ID 1..6), либо свой title + body
    device: UUID                      # ID устройства из monday.devices
    notice: int | None = Field(default=None, gt=0)
    title: str | None = Field(default=None, min_length=1, max_length=120, pattern=r"\S")
    body: str | None = Field(default=None, min_length=1, max_length=1000, pattern=r"\S")
    provider: Provider                # fcm
    route: Literal["direct", "cns"]   # direct (напрямую) или cns (через Yandex CNS)


class PanelSend(BaseModel):
    # форма отправки из скрытой панели в приложении
    target: Literal["self", "group", "unit", "all"] = "self"  # кому слать: себе, группе, СП или всем
    group: UUID | None = None                                 # UUID группы (нужен при target="group")
    unit: str | None = Field(default=None, max_length=32)     # название СП, например "СП-4" (при target="unit")
    title: str = Field(min_length=1, max_length=120, pattern=r"\S")
    body: str = Field(min_length=1, max_length=1000, pattern=r"\S")
    provider: Provider
    route: Literal["direct", "cns"]


# --- Авторизация запросов ---

# достаём токен из HTTP-заголовка "Authorization: Bearer <секрет>"
def credentials(authorization: Annotated[str, Header()] = "") -> str:
    if not authorization.startswith("Bearer "):
        raise HTTPException(401, "Нет авторизации")
    return authorization[7:]


# определяем устройство по его секрету: в базе хранится только SHA-256 хэш, а не сам секрет
def identify(token: str = Depends(credentials)) -> UUID:
    digest = hashlib.sha256(token.encode()).hexdigest()
    with db() as conn:
        row = conn.execute(
            "select id from monday.devices where secret_hash=%s", (digest,)
        ).fetchone()
    if not row:
        raise HTTPException(401, "Устройство не зарегистрировано")
    return row[0]


# проверка административного ключа ADMIN_KEY (ключ лежит только в backend/.env, в APK не попадает)
def require_admin(key: str = Depends(credentials)) -> None:
    admin = os.getenv("ADMIN_KEY")
    # compare_digest сравнивает строки за постоянное время (защита от подбора по времени)
    if not admin or not secrets.compare_digest(key.encode(), admin.encode()):
        raise HTTPException(403, "Требуется ключ отправителя")


# --- регистрация устройства и привязка push-токена ---

# POST /devices - создаёт новое устройство и один раз возвращает секрет (access)
@app.post("/devices", status_code=201)
def register(device: Device):
    secret = secrets.token_urlsafe(32)  # случайный криптостойкий секрет устройства
    uid = uuid4()                       # уникальный UUID устройства
    with db() as conn:
        # сохраняем в БД только SHA-256 от секрета
        conn.execute(
            "insert into monday.devices(id,username,secret_hash) values(%s,%s,%s)",
            (uid, device.username.strip(), hashlib.sha256(secret.encode()).hexdigest()),
        )
    return {"id": uid, "access": secret}


# PUT /tokens/{provider} - сохраняет или обновляет push-токен FCM/HMS текущего устройства
@app.put("/tokens/{provider}")
def bind(provider: Provider, value: Token, uid: UUID = Depends(identify)):
    with db() as conn:
        # если этот токен раньше был привязан к другому устройству (например после переустановки) - отвязываем
        conn.execute(
            "delete from monday.tokens where provider=%s and token=%s and device<>%s",
            (provider, value.token, uid),
        )
        # вставляем новый токен или перезаписываем старый у этого устройства (upsert)
        conn.execute(
            """insert into monday.tokens(device, provider, token) values(%s,%s,%s)
               on conflict(device,provider) do update set token=excluded.token""",
            (uid, provider, value.token),
        )
    return {"registered": True}


# --- лента объявлений и история уведомлений ---

# GET /notices - возвращает общие объявления (owner is null) и личные объявления этого устройства
@app.get("/notices")
def notices(uid: UUID = Depends(identify)):
    with db() as conn:
        rows = conn.execute(
            "select content from monday.notices where owner is null or owner=%s order by id",
            (uid,),
        ).fetchall()
    return [r[0] for r in rows]


# GET /history - возвращает до 100 последних событий доставки этого устройства (новые сверху)
@app.get("/history")
def history(uid: UUID = Depends(identify)):
    with db() as conn:
        # read=true, если нажали «Прочитать все» (is_read) либо открыли уведомление (status='opened')
        rows = conn.execute(
            """select id,notice,provider,route,status,created_at,(is_read or status='opened')
               from monday.events
               where device=%s order by created_at desc limit 100""",
            (uid,),
        ).fetchall()
    return [
        dict(zip(("eventId", "noticeId", "provider", "route", "status", "at", "read"), row))
        for row in rows
    ]


class HistoryBatch(BaseModel):
    # список UUID событий для массового прочтения или удаления (от 1 до 100 штук за запрос)
    ids: list[UUID] = Field(min_length=1, max_length=100)


# PUT /history/read - массовая отметка «Прочитать все» (только свои события)
@app.put("/history/read")
def read_events(batch: HistoryBatch, uid: UUID = Depends(identify)):
    with db() as conn:
        result = conn.execute(
            """update monday.events set is_read=true
               where device=%s and id=any(%s) and not is_read""",
            (uid, batch.ids),
        )
        return {"updated": result.rowcount}


# POST /history/delete-read - удаляет из истории только уже прочитанные/открытые события
@app.post("/history/delete-read")
def delete_read(batch: HistoryBatch, uid: UUID = Depends(identify)):
    with db() as conn:
        result = conn.execute(
            """delete from monday.events
               where device=%s and id=any(%s) and (is_read or status='opened')""",
            (uid, batch.ids),
        )
        return {"deleted": result.rowcount}


# PUT /history/{event_id}/{status} - клиент подтверждает получение (received) или открытие (opened)
@app.put("/history/{event_id}/{status}")
def ack(event_id: UUID, status: Literal["received", "opened"], uid: UUID = Depends(identify)):
    with db() as conn:
        # если статус уже 'opened', обратно на 'received' не откатываем
        result = conn.execute(
            """update monday.events
               set status=case when status='opened' then status else %s end
               where id=%s and device=%s""",
            (status, event_id, uid),
        )
        if not result.rowcount:
            raise HTTPException(404, "Событие не найдено")
    return {"ok": True}


# --- отправка push-уведомлений (админский /send и встроенная панель) ---

# POST /send - адресная отправка одного объявления одному устройству (доступна только по ADMIN_KEY)
@app.post("/send", dependencies=[Depends(require_admin)])
def send(job: Delivery):
    # нужно указать либо ID готового объявления (notice), либо свой текст (title + body)
    if job.notice is None and not (job.title and job.body):
        raise HTTPException(422, "Укажите notice или title и body")

    eid = uuid4()  # уникальный ID этого события доставки (передаётся в data-полях пуша)
    with db() as conn:
        notice_id = job.notice
        if notice_id is None:
            # проверяем токен до создания объявления, чтобы не плодить лишние записи при 404
            has_token = conn.execute(
                "select 1 from monday.tokens where device=%s and provider=%s",
                (job.device, job.provider),
            ).fetchone()
            if not has_token:
                raise HTTPException(404, "Нет объявления или токена выбранного провайдера")
            # создаём личное объявление с переданным заголовком и текстом
            assert job.title is not None and job.body is not None
            notice_id = next_notice_id(conn)
            text = job.body.strip()
            content = {
                "id": notice_id,
                "title": job.title.strip(),
                "summary": text[:160],
                "body": text,
            }
            conn.execute(
                "insert into monday.notices(id,owner,content) values(%s,%s,%s)",
                (notice_id, job.device, Jsonb(content)),
            )

        # проверяем, что у устройства есть токен нужного провайдера и доступ к этому объявлению
        row = conn.execute(
            """select t.token, n.content from monday.tokens t
               join monday.notices n on n.id=%s and (n.owner is null or n.owner=t.device)
               where t.device=%s and t.provider=%s""",
            (notice_id, job.device, job.provider),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Нет объявления или токена выбранного провайдера")
        # заранее фиксируем событие в истории со статусом 'pending' (до сетевого вызова провайдера)
        conn.execute(
            """insert into monday.events(id,device,notice,provider,route,status)
               values(%s,%s,%s,%s,%s,'pending')""",
            (eid, job.device, notice_id, job.provider, job.route),
        )

    # отправляем push через выбранный адаптер (FCM/HMS напрямую или через Yandex CNS)
    error = None
    remote_id = None
    try:
        remote_id = providers.send(row[0], row[1], str(eid), job.provider, job.route)
    except providers.MissingConfig as exc:
        # не задан параметр в .env (например FCM_CREDENTIALS или CNS_KEY_ID)
        error = HTTPException(503, f"Не задан параметр {exc}")
    except Exception as exc:
        # сетевая ошибка или отказ со стороны Firebase / Huawei / Yandex CNS
        error = HTTPException(502, "Ошибка провайдера: " + type(exc).__name__)

    # переводим статус из 'pending' в 'accepted' (принято провайдером) или 'failed'
    # если клиент успел мгновенно подтвердить received/opened - его статус не затираем
    state = "failed" if error else "accepted"
    with db() as conn:
        conn.execute(
            """update monday.events set external_id=%s,
               status=case when status='pending' then %s else status end where id=%s""",
            (remote_id, state, eid),
        )
    if error:
        raise error
    return {"eventId": eid, "noticeId": notice_id, "status": state, "providerId": remote_id}


# подбор списка получателей для панели отправки и проверка серверного права can_broadcast
def panel_recipients(
    conn,
    uid: UUID,
    target: Literal["self", "group", "unit", "all"],
    group: UUID | None,
    unit: str | None,
    provider: Provider,
) -> list[UUID]:
    # режим «Себе» доступен любому устройству, у которого зарегистрирован токен провайдера
    if target == "self":
        has = conn.execute(
            "select 1 from monday.tokens where device=%s and provider=%s",
            (uid, provider),
        ).fetchone()
        return [uid] if has else []

    # для массовых режимов (group / unit / all) проверяем флаг can_broadcast в базе
    allowed = conn.execute(
        "select can_broadcast from monday.devices where id=%s", (uid,)
    ).fetchone()
    if not allowed or not allowed[0]:
        raise HTTPException(403, "Массовая рассылка требует права отправителя на сервере")

    # режим «Всем» - все устройства, у которых есть токен выбранного провайдера
    if target == "all":
        rows = conn.execute(
            """select d.id from monday.devices d
               join monday.tokens t on t.device=d.id and t.provider=%s
               order by d.id""",
            (provider,),
        ).fetchall()
        return [r[0] for r in rows]

    # режим «СП» - все устройства с выбранным подразделением (prefs->>'unit', например 'СП-4')
    if target == "unit":
        clean_unit = (unit or "").strip()
        if not clean_unit:
            raise HTTPException(422, "Выберите подразделение")
        rows = conn.execute(
            """select d.id from monday.devices d
               join monday.tokens t on t.device=d.id and t.provider=%s
               where d.prefs->>'unit'=%s order by d.id""",
            (provider, clean_unit),
        ).fetchall()
        return [r[0] for r in rows]

    # режим «Группа» - все устройства, у которых в настройках выбрана указанная группа
    if not group:
        raise HTTPException(422, "Выберите группу")
    rows = conn.execute(
        """select d.id from monday.devices d
           join monday.tokens t on t.device=d.id and t.provider=%s
           where d.prefs->>'group'=%s order by d.id""",
        (provider, str(group)),
    ).fetchall()
    return [r[0] for r in rows]


# GET /panel/audience - возвращает число адресатов и флаг canBroadcast до отправки
@app.get("/panel/audience")
def panel_audience(
    target: Literal["self", "group", "unit", "all"] = "self",
    provider: Provider = "fcm",
    group: UUID | None = None,
    unit: str | None = None,
    uid: UUID = Depends(identify),
):
    with db() as conn:
        row = conn.execute(
            "select can_broadcast from monday.devices where id=%s", (uid,)
        ).fetchone()
        can = bool(row and row[0])
        # если права на массовую рассылку нет - возвращаем 0 вместо ошибки, чтобы панель показала подсказку
        if target != "self" and not can:
            return {"count": 0, "canBroadcast": False}
        if (target == "group" and not group) or (target == "unit" and not (unit or "").strip()):
            return {"count": 0, "canBroadcast": can}
        recipients = panel_recipients(conn, uid, target, group, unit, provider)
    return {"count": len(recipients), "canBroadcast": can}


class BroadcastRole(BaseModel):
    enabled: bool


# PUT /devices/{device_id}/broadcast - выдача или отзыв права массовой рассылки (только по ADMIN_KEY)
@app.put("/devices/{device_id}/broadcast", dependencies=[Depends(require_admin)])
def set_broadcast(device_id: UUID, role: BroadcastRole):
    with db() as conn:
        result = conn.execute(
            "update monday.devices set can_broadcast=%s where id=%s",
            (role.enabled, device_id),
        )
        if not result.rowcount:
            raise HTTPException(404, "Нет устройства")
    return {"id": device_id, "canBroadcast": role.enabled}


# берёт следующий автономер объявления из последовательности monday.autonotice (начинается с 10000)
def next_notice_id(conn) -> int:
    row = conn.execute("select nextval('monday.autonotice')").fetchone()
    if row is None:
        raise HTTPException(500, "Не удалось получить ID объявления")
    return int(row[0])


# POST /panel/send - отправка уведомления из встроенной панели (себе, группе, СП или всем)
@app.post("/panel/send")
def panel_send(req: PanelSend, uid: UUID = Depends(identify)):
    title = req.title.strip()
    text = req.body.strip()
    summary = text[:160]  # короткий текст для шторки уведомления (полный хранится в body)

    with db() as conn:
        recipients = panel_recipients(conn, uid, req.target, req.group, req.unit, req.provider)
        if not recipients:
            raise HTTPException(404, "Нет получателей с токеном выбранного провайдера")

        nid = next_notice_id(conn)
        content = {"id": nid, "title": title, "summary": summary, "body": text}

        if req.target == "self":
            # тест себе: одно личное объявление с owner = текущее устройство
            conn.execute(
                "insert into monday.notices(id,owner,content) values(%s,%s,%s)",
                (nid, uid, Jsonb(content)),
            )
            jobs = [Delivery(device=uid, notice=nid, provider=req.provider, route=req.route)]
        elif req.target == "all":
            # рассылка всем: одно общее объявление (owner = null), задания всем получателям
            conn.execute(
                "insert into monday.notices(id,owner,content) values(%s,null,%s)",
                (nid, Jsonb(content)),
            )
            jobs = [
                Delivery(device=d, notice=nid, provider=req.provider, route=req.route)
                for d in recipients
            ]
        else:
            # рассылка группе или СП: персональные копии, чтобы другие группы не видели их в /notices
            jobs = []
            for i, device_id in enumerate(recipients):
                dnid = nid if i == 0 else next_notice_id(conn)
                dcontent = {**content, "id": dnid}
                conn.execute(
                    "insert into monday.notices(id,owner,content) values(%s,%s,%s)",
                    (dnid, device_id, Jsonb(dcontent)),
                )
                jobs.append(Delivery(device=device_id, notice=dnid, provider=req.provider, route=req.route))

    # рассылаем задания по очереди и собираем итоги по каждому устройству
    results = []
    for job in jobs:
        try:
            res = send(job)
            results.append({
                "device": str(job.device),
                "eventId": str(res["eventId"]),
                "status": res["status"],
            })
        except HTTPException as exc:
            results.append({"device": str(job.device), "status": "failed", "detail": exc.detail})

    accepted = sum(1 for r in results if r["status"] == "accepted")
    failed = len(results) - accepted
    return {
        "noticeId": nid,
        "total": len(results),
        "accepted": accepted,
        "failed": failed,
        "results": results,
    }


# --- 4. Настройки студента ---

class Preferences(BaseModel):
    group: UUID
    part: Literal[0, 1, 2]
    provider: Provider
    route: Literal["direct", "cns"]
    unit: str | None = Field(default=None, max_length=32)


# PUT /preferences - сохраняет выбранные группу, подгруппу, СП, провайдер и маршрут
@app.put("/preferences")
def preferences(data: Preferences, uid: UUID = Depends(identify)):
    with db() as conn:
        conn.execute(
            "update monday.devices set prefs=%s where id=%s",
            (Jsonb(data.model_dump(mode="json")), uid),
        )
    return {"ok": True}
