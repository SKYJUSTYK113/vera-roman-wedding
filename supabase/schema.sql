-- Схема RSVP для свадебного приглашения Веры и Романа.
-- Перед самостоятельным применением замените CHANGE_ME_ADMIN_CODE на свой код.

create table if not exists public.rsvps (
  id uuid primary key default gen_random_uuid(),
  edit_token uuid not null default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 100),
  attendance text not null check (attendance in ('yes', 'no')),
  guests integer not null default 1 check (guests between 0 and 10),
  menu text not null default '',
  allergies text not null default '',
  message text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.private_settings (
  key text primary key,
  value text not null
);

alter table public.rsvps enable row level security;
alter table public.private_settings enable row level security;

revoke all on public.rsvps from anon, authenticated;
revoke all on public.private_settings from anon, authenticated;

insert into public.private_settings (key, value)
values ('admin_code', 'CHANGE_ME_ADMIN_CODE')
on conflict (key) do update set value = excluded.value;

create or replace function public.submit_rsvp(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  guest_name text;
  guest_attendance text;
  guest_count integer;
  guest_menu text;
  guest_allergies text;
  guest_message text;
  response_id text;
  response_edit_token text;
  existing_record public.rsvps;
  saved_record public.rsvps;
begin
  guest_name := btrim(coalesce(payload->>'name', ''));
  guest_attendance := coalesce(payload->>'attendance', '');
  guest_count := case when guest_attendance = 'yes' then coalesce((payload->>'guests')::integer, 1) else 0 end;
  guest_menu := case when guest_attendance = 'yes' then btrim(coalesce(payload->>'menu', '')) else '' end;
  guest_allergies := case when guest_attendance = 'yes' then btrim(coalesce(payload->>'allergies', '')) else '' end;
  guest_message := btrim(coalesce(payload->>'message', ''));
  response_id := nullif(btrim(coalesce(payload->>'id', '')), '');
  response_edit_token := nullif(btrim(coalesce(payload->>'editToken', '')), '');

  if char_length(guest_name) < 2 or char_length(guest_name) > 100 then
    raise exception 'Пожалуйста, укажите имя и фамилию.';
  end if;
  if guest_attendance not in ('yes', 'no') then
    raise exception 'Выберите, сможете ли вы прийти.';
  end if;
  if guest_attendance = 'yes' and (guest_count < 1 or guest_count > 10) then
    raise exception 'Укажите количество гостей от 1 до 10.';
  end if;
  if guest_attendance = 'yes' and guest_menu not in ('Без предпочтений', 'Мясное меню', 'Рыбное меню', 'Вегетарианское меню') then
    raise exception 'Выберите один из вариантов меню.';
  end if;
  if char_length(guest_allergies) > 500 or char_length(guest_message) > 1000 then
    raise exception 'Слишком длинный текст пожеланий или сообщения.';
  end if;

  if response_id is not null then
    select * into existing_record from public.rsvps where id = response_id::uuid for update;
    if not found then
      raise exception 'Прежний ответ не найден. Отправьте новый ответ.';
    end if;
    if response_edit_token is null or existing_record.edit_token::text <> response_edit_token then
      raise exception 'Не удалось подтвердить право на изменение ответа.';
    end if;

    update public.rsvps
    set name = guest_name,
        attendance = guest_attendance,
        guests = guest_count,
        menu = guest_menu,
        allergies = guest_allergies,
        message = guest_message,
        updated_at = now()
    where id = existing_record.id
    returning * into saved_record;
  else
    insert into public.rsvps (name, attendance, guests, menu, allergies, message)
    values (guest_name, guest_attendance, guest_count, guest_menu, guest_allergies, guest_message)
    returning * into saved_record;
  end if;

  return jsonb_build_object(
    'response', to_jsonb(saved_record) - 'edit_token',
    'editToken', saved_record.edit_token
  );
end;
$$;

create or replace function public.get_rsvps(admin_code text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  responses_json jsonb;
  stats_json jsonb;
  menu_json jsonb;
begin
  if admin_code is null or admin_code <> (select value from public.private_settings where key = 'admin_code') then
    raise exception 'Неверный код доступа.';
  end if;

  select coalesce(jsonb_agg(to_jsonb(r) - 'edit_token' order by r.updated_at desc), '[]'::jsonb)
  into responses_json
  from public.rsvps r;

  select coalesce(jsonb_object_agg(menu, total), '{}'::jsonb)
  into menu_json
  from (
    select menu, sum(guests) as total
    from public.rsvps
    where attendance = 'yes'
    group by menu
  ) menu_stats;

  select jsonb_build_object(
    'attendingGuests', coalesce(sum(guests) filter (where attendance = 'yes'), 0),
    'attendingResponses', count(*) filter (where attendance = 'yes'),
    'declinedResponses', count(*) filter (where attendance = 'no'),
    'totalResponses', count(*),
    'menu', menu_json,
    'lastUpdated', coalesce(max(updated_at)::text, '')
  ) into stats_json
  from public.rsvps;

  return jsonb_build_object('responses', responses_json, 'stats', stats_json);
end;
$$;

create or replace function public.delete_rsvp(admin_code text, response_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  deleted_count integer;
begin
  if admin_code is null or admin_code <> (select value from public.private_settings where key = 'admin_code') then
    raise exception 'Неверный код доступа.';
  end if;

  delete from public.rsvps where id = response_id;
  get diagnostics deleted_count = row_count;
  return deleted_count > 0;
end;
$$;

revoke all on function public.submit_rsvp(jsonb) from public;
revoke all on function public.get_rsvps(text) from public;
revoke all on function public.delete_rsvp(text, uuid) from public;

grant execute on function public.submit_rsvp(jsonb) to anon;
grant execute on function public.get_rsvps(text) to anon;
grant execute on function public.delete_rsvp(text, uuid) to anon;
