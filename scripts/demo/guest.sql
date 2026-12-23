-- Seed the public careers page once. An editor can change, hide or delete any role afterwards.
begin;
do $$
begin
  if current_database() <> 'acore_demo' or to_regclass('demo.history') is null then
    raise exception 'Expected the ACORE demo database';
  end if;
  perform pg_advisory_xact_lock(hashtext('acore_demo.guest'));
end $$;

create table if not exists demo.guest_examples (
  name text primary key,
  created_at timestamptz not null default now()
);

with first_run as (
  insert into demo.guest_examples(name) values ('vacancies-v1')
  on conflict do nothing returning name
)
insert into public.vacancies (title, slug, department, schedule, description, requirements, responsibilities, benefits, sort_order)
select jobs.* from first_run cross join (values
  ('Повар', 'acore-cook', 'Кухня', 'Смены 2/2',
   'Готовить завтраки и горячие блюда, собирать заказы и следить за подачей.',
   'Ждём тех, кто умеет работать по техкарте и любит разбираться во вкусах.',
   'Перед сменой проверить заготовки. Во время сервиса согласовывать время подачи с командой зала.',
   'Первые смены пройдут рядом с наставником.', 10),
  ('Официант', 'acore-service', 'Зал', 'Полные или вечерние смены',
   'Встречать гостей, помогать с выбором и передавать на кухню пожелания к блюдам.',
   'Важны внимание к деталям и умение слушать. Можно без опыта.',
   'Рассказать о составе блюд, принять заказ и позаботиться о гостях до конца визита.',
   'На знакомстве с меню пробуем блюда вместе с командой.', 20),
  ('Бариста', 'acore-barista', 'Кофейня', 'Утренние или дневные смены',
   'Варить эспрессо, взбивать молоко для капучино и смешивать сезонные лимонады.',
   'Пригодятся опыт работы с кофемашиной или желание освоить профессию.',
   'Настроить помол к открытию, следить за вкусом напитков и порядком за стойкой.',
   'Обучение у старшего бариста.', 30),
  ('Менеджер смены', 'acore-manager', 'Управление', 'Смены 2/2',
   'Собирать команду на смену, распределять задачи и помогать в часы пик.',
   'Ждём кандидатов с опытом работы в зале и руководства сменой.',
   'Открывать и закрывать бистро, координировать зал и кухню, разбирать отзывы гостей.',
   'Знакомим со всеми участками бистро и учим работать с отчётами.', 40)
) as jobs
where not exists (select from public.vacancies)
on conflict (slug) do nothing;
-- Only the artificial, non-routable example account created by analytics.sql.
-- These fixtures are inserted once, so removing a bookmark or opting out survives restarts.
do $$
declare
  guest_id uuid;
begin
  select c.id into guest_id
    from public.customers c join public.user_identities u on u.user_id = c.id
    where c.id = md5('guest:regular-36')::uuid and c.phone ~ '^7000[0-9]{7}$'
      and u.provider = 'phone' and u.provider_user_id = 'demo-' || c.id::text;
  if guest_id is not null and not exists (select from demo.guest_examples where name = 'guest-v1') then
    insert into public.customer_favourites (customer_id, product_id)
      select guest_id, id from public.products where is_active and slug in ('demo-56', 'demo-32', 'demo-38', 'demo-71')
      on conflict do nothing;
    insert into public.legal_consents(subject_type, subject_id, consent_type, document_version, granted, source_path)
      select 'customer', guest_id, 'loyalty_rules', '2026-12-16.acore-v1', true, '/demo'
      where not exists (select from public.legal_consents where subject_id = guest_id and consent_type = 'loyalty_rules');
    insert into demo.guest_examples(name) values ('guest-v1');
  end if;
end $$;
commit;
