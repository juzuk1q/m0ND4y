"""Автотесты бэкенда. Используют только временную БД (TEST_DATABASE_URL) и подменяют провайдеров (без реальных пушей)."""
import json
import os
from pathlib import Path
import unittest
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient
import main
import providers


# --- 1. Тесты адаптеров (providers.py) без реальных запросов в Google / Яндекс ---
class AdapterTests(unittest.TestCase):
    def test_cns(self):
        # подменяем переменные окружения и boto3.client на фейковые объекты (patch)
        env = dict(CNS_GCM_ARN="google", CNS_KEY_ID="test", CNS_SECRET="test")
        with patch.dict(os.environ, env), patch("boto3.client") as factory:
            sns = factory.return_value
            sns.create_platform_endpoint.return_value = {"EndpointArn": "endpoint"}
            sns.publish.return_value = {"MessageId": "accepted"}
            # проверяем, что для fcm конверт кладётся под ключ "GCM"
            providers.cns("token", {"body": "hello"}, {"provider": "fcm", "noticeId": "3"})
            message = json.loads(sns.publish.call_args.kwargs["Message"])
            self.assertEqual(json.loads(message["GCM"])["data"]["noticeId"], "3")

    def test_fcm(self):
        # подменяем инициализацию Firebase и отправку messaging.send
        with patch("providers.firebase_app"), patch("firebase_admin.messaging.send") as send:
            providers.fcm("token", {"body": "body", "title": "title"}, {"noticeId": "2"})
            # проверяем, что в data-полях сообщения ушёл noticeId = "2"
            self.assertEqual(send.call_args.args[0].data["noticeId"], "2")


# --- 2. Полный сценарий работы HTTP API (main.py) на временной тестовой БД PostgreSQL ---
@unittest.skipUnless(os.getenv("TEST_DATABASE_URL"), "Set TEST_DATABASE_URL for a disposable PostgreSQL instance")
class ApiTests(unittest.TestCase):
    def test_flow(self):
        # направляем main.py на временную БД и накатываем все SQL-миграции из backend/migrations
        os.environ.update(DATABASE_URL=os.environ["TEST_DATABASE_URL"], ADMIN_KEY="test-admin")
        with main.db() as conn:
            conn.autocommit = True
            for sql in sorted((Path(__file__).parent / "migrations").glob("*.sql")):
                conn.execute(sql.read_text(encoding="utf-8"))

        # TestClient позволяет дергать эндпоинты FastAPI напрямую в памяти, без запуска uvicorn
        api = TestClient(main.app)

        # без токена авторизации /history должен вернуть 401
        self.assertEqual(api.get("/history").status_code, 401)

        # регистрируем двух тестовых пользователей («Анна» и «Борис»)
        a, b = [api.post("/devices", json={"username": name}).json() for name in ("Анна", "Борис")]

        def auth(key):
            return {"Authorization": "Bearer " + key}

        headers = auth(a["access"])
        # проверяем, что в БД создались 6 начальных объявлений из миграции
        self.assertEqual(len(api.get("/notices", headers=headers).json()), 6)

        # сохраняем FCM-токен дважды - второй должен перезаписать первый
        for i in range(2):
            response = api.put("/tokens/fcm", headers=headers, json={"token": "fcm-test-token-" + str(i)})
            self.assertTrue(response.json()["registered"])

        # проверяем отправку FCM по обоим маршрутам: напрямую (direct) и через Yandex CNS (cns)
        job = {}
        for route in ("direct", "cns"):
            job = dict(device=a["id"], provider="fcm", route=route, notice=2)
            # обычный клиент без ADMIN_KEY не может дергать /send (ожидаем 403)
            self.assertEqual(api.post("/send", headers=headers, json=job).status_code, 403)
            # подменяем providers.send на успешный ответ и отправляем от имени админа
            with patch("providers.send", return_value="accepted") as send:
                result = api.post("/send", headers=auth("test-admin"), json=job).json()
                # убеждаемся, что использовался именно последний токен ("...-1")
                self.assertTrue(send.call_args.args[0].endswith("-1"))

            # проверяем подтверждение статусов: чужой (Борис) получает 404, свой (Анна) - 200
            event = "/history/" + result["eventId"]
            self.assertEqual(api.put(event + "/opened", headers=auth(b["access"])).status_code, 404)
            # после opened повторный received не должен откатывать статус назад
            for status in ("received", "opened", "received"):
                self.assertEqual(api.put(event + "/" + status, headers=headers).status_code, 200)

        # у Анны оба события в статусе opened; у Бориса история пустая
        results = api.get("/history", headers=headers).json()
        self.assertEqual([x["status"] for x in results], ["opened"] * 2)
        self.assertEqual(api.get("/history", headers=auth(b["access"])).json(), [])

        # имитируем сбой провайдера: API должен вернуть 502 и записать в историю статус failed
        with patch("providers.send", side_effect=RuntimeError()):
            self.assertEqual(api.post("/send", headers=auth("test-admin"), json=job).status_code, 502)
        self.assertEqual(api.get("/history", headers=headers).json()[0]["status"], "failed")

        # проверяем «Прочитать все» (/history/read) и «Удалить прочитанные» (/history/delete-read)
        failed = api.get("/history", headers=headers).json()[0]
        batch = {"ids": [failed["eventId"]]}

        def remove(h):
            return api.post("/history/delete-read", headers=h, json=batch).json()["deleted"]

        # непрочитанное событие удалить нельзя (0), чужой пометить его прочитанным не может (0)
        self.assertEqual(remove(headers), 0)
        self.assertEqual(api.put("/history/read", headers=auth(b["access"]), json=batch).json()["updated"], 0)
        # сама Анна помечает его прочитанным - read=True, при этом статус остаётся failed
        self.assertEqual(api.put("/history/read", headers=headers, json=batch).json()["updated"], 1)
        marked = api.get("/history", headers=headers).json()[0]
        self.assertTrue(marked["read"])
        self.assertEqual(marked["status"], "failed")
        # после отметки прочитанным чужой всё равно не может удалить (0), а сама Анна удаляет (1)
        self.assertEqual(remove(auth(b["access"])), 0)
        self.assertEqual(remove(headers), 1)
        self.assertEqual(remove(headers), 0)
        self.assertEqual(len(api.get("/history", headers=headers).json()), 2)

        # сохраняем настройки группы и СП для Анны
        group = str(uuid4())
        pref = dict(group=group, part=2, provider="fcm", route="direct", unit="СП-4")
        self.assertEqual(api.put("/preferences", headers=headers, json=pref).status_code, 200)

        with patch("providers.send", return_value="accepted"):
            # отправка через /send со своим заголовком и текстом (без заранее созданного notice)
            custom_res = api.post("/send", headers=auth("test-admin"), json={
                "device": a["id"], "title": "Свой заголовок", "body": "Свой текст с ПК",
                "provider": "fcm", "route": "direct",
            })
            self.assertEqual(custom_res.status_code, 200)
            self.assertEqual(custom_res.json()["status"], "accepted")
            self.assertEqual(api.get("/notices", headers=headers).json()[-1]["title"], "Свой заголовок")

            # встроенная панель: режим "self" доступен сразу, а "group" без права can_broadcast даёт 403
            aud = api.get("/panel/audience", params={"target": "self", "provider": "fcm"}, headers=headers).json()
            self.assertEqual(aud, {"count": 1, "canBroadcast": False})
            self.assertEqual(
                api.post("/panel/send", headers=headers, json={
                    "target": "group", "group": group, "title": "Тест", "body": "Текст",
                    "provider": "fcm", "route": "direct",
                }).status_code,
                403,
            )
            self_res = api.post("/panel/send", headers=headers, json={
                "target": "self", "title": "Проверка", "body": "Только себе",
                "provider": "fcm", "route": "cns",
            })
            self.assertEqual(self_res.status_code, 200)
            self.assertEqual(self_res.json()["accepted"], 1)
            self.assertEqual(self_res.json()["failed"], 0)

            # выдача права can_broadcast: без ADMIN_KEY - 403, с ADMIN_KEY - 200
            self.assertEqual(
                api.put(f"/devices/{a['id']}/broadcast", headers=headers, json={"enabled": True}).status_code,
                403,
            )
            self.assertEqual(
                api.put(f"/devices/{a['id']}/broadcast", headers=auth("test-admin"), json={"enabled": True}).status_code,
                200,
            )

            # после выдачи права работают рассылки по группе и по СП (Борис в другой группе их не видит)
            aud_g = api.get("/panel/audience", params={"target": "group", "group": group, "provider": "fcm"}, headers=headers).json()
            self.assertEqual(aud_g, {"count": 1, "canBroadcast": True})
            aud_u = api.get("/panel/audience", params={"target": "unit", "unit": "СП-4", "provider": "fcm"}, headers=headers).json()
            self.assertEqual(aud_u, {"count": 1, "canBroadcast": True})
            unit_res = api.post("/panel/send", headers=headers, json={
                "target": "unit", "unit": "СП-4", "title": "СП-4", "body": "Собрание корпуса",
                "provider": "fcm", "route": "direct",
            })
            self.assertEqual(unit_res.status_code, 200)
            self.assertEqual(unit_res.json()["accepted"], 1)
            grp_res = api.post("/panel/send", headers=headers, json={
                "target": "group", "group": group, "title": "Группе", "body": "Пара перенесена",
                "provider": "fcm", "route": "direct",
            })
            self.assertEqual(grp_res.status_code, 200)
            self.assertEqual(grp_res.json()["total"], 1)
            self.assertEqual(grp_res.json()["accepted"], 1)
            self.assertEqual(len(api.get("/notices", headers=auth(b["access"])).json()), 6)

            # рассылка всем ("all"): регистрируем токен Борису; сам он слать всем не может (403),
            # а Анна (с can_broadcast=True) отправляет обоим, и у Бориса появляется 7-е объявление
            self.assertEqual(
                api.put("/tokens/fcm", headers=auth(b["access"]), json={"token": "fcm-device-b-token"}).status_code,
                200,
            )
            self.assertEqual(
                api.post("/panel/send", headers=auth(b["access"]), json={
                    "target": "all", "title": "Всем", "body": "Нет прав",
                    "provider": "fcm", "route": "direct",
                }).status_code,
                403,
            )
            aud_all = api.get("/panel/audience", params={"target": "all", "provider": "fcm"}, headers=headers).json()
            self.assertEqual(aud_all, {"count": 2, "canBroadcast": True})
            all_res = api.post("/panel/send", headers=headers, json={
                "target": "all", "title": "Объявление", "body": "Всем группам",
                "provider": "fcm", "route": "direct",
            })
            self.assertEqual(all_res.status_code, 200)
            self.assertEqual(all_res.json()["total"], 2)
            self.assertEqual(all_res.json()["accepted"], 2)
            self.assertEqual(len(api.get("/notices", headers=auth(b["access"])).json()), 7)
