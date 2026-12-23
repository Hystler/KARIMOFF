-- Only replace original display defaults. Preserve custom content, historical
-- transactions, consent records and identifiers shared with existing clients.
alter table public.site_settings alter column site_name set default 'ACORE';

update public.site_settings set site_name = 'ACORE'
where id = 'main' and upper(btrim(site_name)) in ('KARIMOFF', 'KARIMOV', 'КАРИМОВ');

update public.order_locations set name = 'ACORE'
where location_key = 'karimoff-main' and upper(btrim(name)) in ('KARIMOFF', 'KARIMOV', 'КАРИМОВ');

update public.avatar_assets set name = 'Куртка ACORE'
where type = 'clothes' and value = 'varsity_orange' and name = 'Куртка KARIMOFF';

update public.product_modifier_groups set name = 'Допы ACORE'
where name = 'Допы KARIMOFF';

update public.products set description = 'Классика ACORE: сочная курочка, свежие овощи и фирменный чесночный соус.'
where slug = 'shaurma-kurinaya'
  and description = 'Классика KARIMOFF: сочная курочка, свежие овощи и фирменный чесночный соус.';

update public.products set description = 'Сливочный соус с ярким чесночным вкусом — фирменное дополнение ACORE.'
where slug = 'chesnochnyy'
  and description = 'Сливочный соус с ярким чесночным вкусом — фирменное дополнение KARIMOFF.';

update public.vacancies set location = 'Точка ACORE'
where location = 'Точка KARIMOFF';

update public.vacancies set description = 'Готовить фирменные позиции ACORE по стандартам и поддерживать порядок на рабочем месте.'
where slug = 'cook' and description = 'Готовить фирменные позиции KARIMOFF по стандартам и поддерживать порядок на рабочем месте.';
