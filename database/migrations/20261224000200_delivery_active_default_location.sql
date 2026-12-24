-- The active default is unique (order_locations_one_default_idx). A location
-- rename must not disconnect the address book from either checkout path.
-- Keep the existing signatures, permissions, pricing and address validation.
do $migration$
declare
  routine record;
  definition text;
  updated text;
begin
  for routine in
    select p.oid::regprocedure as signature, pg_get_functiondef(p.oid) as body
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in (
        'create_site_order_from_whitelist',
        'create_site_order_with_payment_from_whitelist',
        'create_site_order_with_payment'
      )
      and p.prosrc like '%karimoff-main%'
  loop
    definition := replace(
      routine.body,
      'location_key = ''karimoff-main'' and is_default and is_active',
      'is_default and is_active'
    );
    updated := replace(
      definition,
      'location.location_key = ''karimoff-main'' and location.is_active',
      'location.is_default and location.is_active'
    );
    if updated like '%karimoff-main%' then
      raise exception 'Unrecognized default delivery lookup in %', routine.signature;
    end if;
    execute updated;
  end loop;
end;
$migration$;
