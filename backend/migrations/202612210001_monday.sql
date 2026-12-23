begin;
create schema if not exists monday;
revoke all on schema monday from public;
create table if not exists monday.notices (
 id integer primary key, content jsonb not null
);
create table if not exists monday.devices (
 id uuid primary key, username text not null, secret_hash text not null,
 updated_at timestamptz not null default now()
);
create table if not exists monday.tokens (
 device uuid not null references monday.devices on delete cascade,
 provider text not null check (provider in ('fcm','hms')),
 token text not null, primary key(device,provider), unique(provider,token)
);
create table if not exists monday.events (
 id uuid primary key, device uuid not null references monday.devices on delete cascade,
 notice integer not null references monday.notices,
 provider text not null check (provider in ('fcm','hms')),
 route text not null check (route in ('direct','cns')),
 status text not null check (status in ('pending','accepted','failed','received','opened')),
 created_at timestamptz not null default now(), external_id text
);
create index if not exists events_by_device on monday.events(device,created_at desc);
alter table monday.devices enable row level security;
alter table monday.tokens enable row level security;
alter table monday.notices enable row level security;
alter table monday.events enable row level security;
revoke all on all tables in schema monday from public;

alter table monday.devices add column if not exists prefs jsonb;
alter table monday.devices add column if not exists snapshot jsonb;
alter table monday.devices add column if not exists grades jsonb;
alter table monday.notices add column if not exists owner uuid references monday.devices on delete cascade;
create index if not exists notices_owner on monday.notices(owner);
create sequence if not exists monday.autonotice start 10000;
insert into monday.notices(id,content) values
(1, $json${"id":1,"title":"Расписание","summary":"Проверь свои занятия на этой неделе.","screen":"schedule"}$json$::jsonb),
(2, $json${"id":2,"title":"Успеваемость","summary":"Открой оценки за выбранный семестр.","screen":"grades"}$json$::jsonb),
(3, $json${"id":3,"title":"Подгруппа","summary":"На экране профиля выбери свою подгруппу, чтобы видеть только свои и общие пары."}$json$::jsonb),
(4, $json${"id":4,"title":"Дорога домой","summary":"Выбери остановку, направление и свои маршруты на экране «Сегодня»."}$json$::jsonb),
(5, $json${"id":5,"title":"Новости СПК","summary":"В разделе «Новости» доступны публикации колледжа."}$json$::jsonb),
(6, $json${"id":6,"title":"Зачётка","summary":"Семестровые оценки и результаты экзаменов доступны в зачётке.","screen":"grades","kind":"book"}$json$::jsonb)
on conflict(id) do nothing;
commit;
