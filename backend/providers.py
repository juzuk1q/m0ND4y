"""Адаптеры отправки push-уведомлений (FCM напрямую и через Yandex CNS). Ответ означает принятие провайдером."""
import json
import os
from functools import lru_cache


# исключение: в backend/.env не заполнена нужная переменная (API вернёт HTTP 503)
class MissingConfig(Exception):
    pass


# чтение обязательной переменной окружения из .env
def require(key: str) -> str:
    value = os.getenv(key)
    if not value:
        raise MissingConfig(key)
    return value


# сборка полезной нагрузки: видимая часть (title/body) и скрытые data-поля для клиента
def content(notice: dict, event_id: str, provider: str, route: str):
    # data-поля клиент разбирает в payload.ts, чтобы открыть нужное объявление и подтвердить доставку
    data = dict(
        noticeId=str(notice["id"]),
        eventId=event_id,
        provider=provider,
        route=route,
    )
    return {"title": notice["title"], "body": notice["summary"]}, data


# однократная инициализация Firebase Admin SDK по сервисному файлу JSON (кэшируется через lru_cache)
@lru_cache
def firebase_app():
    import firebase_admin
    from firebase_admin import credentials

    return firebase_admin.initialize_app(
        credentials.Certificate(require("FCM_CREDENTIALS")),
        options={"httpTimeout": 15},
    )


# 1. Прямая отправка через Google Firebase Cloud Messaging (FCM)
def fcm(token: str, notification: dict, data: dict) -> str:
    from firebase_admin import messaging

    # high priority нужен, чтобы Android доставлял уведомление без задержки в режиме сна (Doze)
    message = messaging.Message(
        token=token,
        notification=messaging.Notification(**notification),
        data=data,
        android=messaging.AndroidConfig(priority="high"),
    )
    # возвращает message_id от Firebase (означает принятие запроса провайдером)
    return messaging.send(message, app=firebase_app())


# 2. Отправка через Yandex Cloud Notification Service (SNS-совместимое API)
def cns(token: str, notification: dict, data: dict) -> str:
    import boto3
    from botocore.config import Config

    # в SNS/CNS для Firebase используется ключ платформы "GCM"
    platform = "GCM"
    arn = require("CNS_GCM_ARN")  # ARN канала мобильного приложения в Yandex Cloud

    # подключаемся к эндпоинту Yandex CNS статическим ключом сервисного аккаунта
    client = boto3.client(
        "sns",
        region_name="ru-central1",
        endpoint_url="https://notifications.yandexcloud.net/",
        aws_access_key_id=require("CNS_KEY_ID"),
        aws_secret_access_key=require("CNS_SECRET"),
        config=Config(connect_timeout=5, read_timeout=15, retries={"max_attempts": 0}),
    )

    # регистрируем токен телефона как Platform Endpoint (если уже есть - CNS вернёт существующий ARN)
    endpoint = client.create_platform_endpoint(PlatformApplicationArn=arn, Token=token)

    # собираем JSON-конверт: ключ GCM содержит строку JSON с notification и data
    payload = {"notification": notification, "data": data}
    envelope = {"default": notification["body"], platform: json.dumps(payload)}

    # публикуем сообщение в endpoint; в ответ приходит MessageId от Yandex CNS
    return client.publish(
        TargetArn=endpoint["EndpointArn"],
        MessageStructure="json",
        Message=json.dumps(envelope),
    )["MessageId"]


# единая точка входа: выбирает прямую отправку FCM или через Yandex CNS
def send(token: str, notice: dict, event_id: str, provider: str, route: str) -> str:
    adapter = cns if route == "cns" else fcm
    return adapter(token, *content(notice, event_id, provider, route))
