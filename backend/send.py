"""Консольная утилита отправки push с ПК: одному устройству, группе, СП или всем (ADMIN_KEY из .env)."""
from argparse import ArgumentParser
import json
import os
from pathlib import Path
import sys
from uuid import UUID

import httpx
from dotenv import load_dotenv

import main


# перевод номера группы (например "419") в её UUID по справочнику initial.json; если уже UUID - возвращает как есть
def resolve_group(value: str) -> str:
    try:
        return str(UUID(value))
    except ValueError:
        pass
    catalog = Path(__file__).parent.parent / "app" / "app" / "initial.json"
    if catalog.exists():
        groups = json.loads(catalog.read_text(encoding="utf-8")).get("groups", [])
        matches = [g["id"] for g in groups if g.get("name", "").lower() == value.strip().lower()]
        if len(matches) == 1:
            return matches[0]
    sys.exit(f"Группа '{value}' не найдена. Укажи точный номер или UUID группы.")


# выбор списка UUID получателей из БД по фильтрам (группа / СП / все / единственное тестовое устройство)
def select_devices(
    provider: str,
    device: UUID | None,
    group: str | None,
    unit: str | None,
    send_all: bool,
) -> list[str]:
    if device:
        return [str(device)]

    with main.db() as conn:
        if send_all:
            rows = conn.execute(
                "select device from monday.tokens where provider=%s order by device",
                (provider,),
            ).fetchall()
        elif unit:
            rows = conn.execute(
                """select d.id from monday.devices d
                   join monday.tokens t on t.device=d.id and t.provider=%s
                   where d.prefs->>'unit'=%s order by d.id""",
                (provider, unit.strip()),
            ).fetchall()
        elif group:
            group_id = resolve_group(group)
            rows = conn.execute(
                """select d.id from monday.devices d
                   join monday.tokens t on t.device=d.id and t.provider=%s
                   where d.prefs->>'group'=%s order by d.id""",
                (provider, group_id),
            ).fetchall()
        else:
            # без фильтров - безопасный режим: отправляем только если в базе ровно одно тестовое устройство
            rows = conn.execute(
                "select device from monday.tokens where provider=%s order by device",
                (provider,),
            ).fetchall()
            if len(rows) != 1:
                sys.exit(
                    f"Найдено устройств с токеном {provider}: {len(rows)}. "
                    "Укажи UUID устройства или фильтр (--group / --unit / --all)."
                )
    return [str(r[0]) for r in rows]


if __name__ == "__main__":
    # подгружаем ADMIN_KEY и DATABASE_URL из backend/.env
    load_dotenv()

    # примеры:
    #   python send.py -t "Проверка" -b "Свёрнутое приложение"
    #   python send.py -t "Тест CNS" -b "Через Яндекс" -r cns
    #   python send.py --group 419 -t "Замена" -b "3 пара в 204"
    #   python send.py --unit СП-4 -t "СП-4" -b "Собрание в 14:00"
    #   python send.py --all -t "Объявление" -b "Всем студентам"
    #   python send.py <device_uuid> 1 fcm direct
    parser = ArgumentParser(description="monday • отправка push с ПК")
    parser.add_argument("device", nargs="?", type=UUID, help="UUID конкретного устройства")
    parser.add_argument("notice", nargs="?", type=int, help="ID готового объявления (1–6)")
    parser.add_argument("provider", nargs="?", choices=("fcm",))
    parser.add_argument("route", nargs="?", choices=("direct", "cns"))
    parser.add_argument("-t", "--title", help="Свой заголовок уведомления")
    parser.add_argument("-b", "--body", help="Свой текст уведомления")
    parser.add_argument("-p", "--provider", dest="opt_provider", choices=("fcm",), help="Провайдер (fcm)")
    parser.add_argument("-r", "--route", dest="opt_route", choices=("direct", "cns"), help="Маршрут (по умолчанию direct)")

    # фильтры массовой рассылки (взаимоисключающие)
    audience = parser.add_mutually_exclusive_group()
    audience.add_argument("--group", help="Отправить всем в группе (номер вроде 419 или UUID)")
    audience.add_argument("--unit", help="Отправить всему подразделению (например СП-4)")
    audience.add_argument("--all", dest="send_all", action="store_true", help="Отправить всем устройствам в БД")
    parser.add_argument("-y", "--yes", action="store_true", help="Без интерактивного подтверждения")
    args = parser.parse_args()

    if args.device and (args.group or args.unit or args.send_all):
        sys.exit("Нельзя указывать одновременно UUID устройства и фильтр (--group/--unit/--all).")

    provider = args.opt_provider or args.provider or "fcm"
    route = args.opt_route or args.route or "direct"
    recipients = select_devices(provider, args.device, args.group, args.unit, args.send_all)
    if not recipients:
        sys.exit("Нет получателей с токеном выбранного провайдера по заданному фильтру.")

    # собираем общую часть тела запроса: либо свой title + body, либо готовое объявление (по умолчанию №1)
    base_payload: dict[str, object] = {"provider": provider, "route": route}
    if args.title or args.body:
        if not (args.title and args.body):
            sys.exit("Укажи оба флага: --title и --body")
        base_payload["title"] = args.title
        base_payload["body"] = args.body
    else:
        base_payload["notice"] = args.notice or 1

    # для массовых режимов просим явное подтверждение, чтобы случайно не разослать всем
    is_broadcast = bool(args.group or args.unit or args.send_all)
    if is_broadcast and not args.yes:
        answer = input(f"Найдено получателей: {len(recipients)} ({provider}/{route}). Отправить? [y/N]: ")
        if answer.strip().lower() not in ("y", "yes", "д", "да"):
            sys.exit("Отменено.")

    # отправляем каждому получателю через локальный HTTP API /send
    headers = {"Authorization": "Bearer " + os.environ["ADMIN_KEY"]}
    failed = 0
    for device_id in recipients:
        response = httpx.post(
            "http://127.0.0.1:8000/send",
            headers=headers,
            json={**base_payload, "device": device_id},
            timeout=60,
        )
        print(device_id, response.status_code, response.text)
        if not response.is_success:
            failed += 1

    if failed:
        sys.exit(f"Ошибок отправки: {failed} из {len(recipients)}")
