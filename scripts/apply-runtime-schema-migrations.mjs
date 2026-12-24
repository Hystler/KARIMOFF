import { readFileSync } from "node:fs";
import postgres from "postgres";

const migrations = [
  {
    name: "20260811223000_same_day_orders_waste_evotor_analytics",
    applied: async (sql) => {
      const [column] = await sql`
        select 1
        from pg_attribute
        where attrelid = to_regclass('public.ingredients')
          and attname = 'waste_percent'
          and not attisdropped
        limit 1
      `;
      return Boolean(column);
    }
  },
  {
    name: "20260812153000_add_production_accounting",
    applied: async (sql) => {
      const [table] = await sql`
        select to_regclass('public.production_recipes') is not null as exists
      `;
      return Boolean(table?.exists);
    }
  },
  {
    name: "20260812190000_add_evotor_cloud_integration",
    applied: async (sql) => {
      const [table] = await sql`
        select to_regclass('public.evotor_connections') is not null as exists
      `;
      return Boolean(table?.exists);
    }
  },
  {
    name: "20260812213000_add_unified_sales_analytics",
    applied: async (sql) => {
      const [objects] = await sql`
        select
          to_regclass('public.analytics_sale_reconciliations') is not null as reconciliations,
          to_regclass('public.staff_location_access') is not null as staff_scope,
          to_regclass('public.analytics_sales') is not null as sales_view,
          to_regclass('public.analytics_sale_items') is not null as items_view,
          to_regclass('public.analytics_sale_payments') is not null as payments_view
      `;
      return Boolean(
        objects?.reconciliations &&
        objects?.staff_scope &&
        objects?.sales_view &&
        objects?.items_view &&
        objects?.payments_view
      );
    }
  },
  {
    name: "20260814120000_add_canonical_order_flow_kds",
    applied: async (sql) => {
      const [objects] = await sql`
        select
          to_regclass('public.order_locations') is not null as locations,
          to_regclass('public.order_status_events') is not null as status_events,
          to_regclass('public.order_outbox') is not null as outbox,
          to_regclass('public.evotor_sync_cursors') is not null as sync_cursors,
          to_regclass('public.canonical_analytics_sales') is not null as canonical_sales,
          to_regprocedure('public.create_pos_order_atomic(uuid,text,text,jsonb,uuid,uuid,text,text,timestamp with time zone)') is not null as create_pos,
          to_regprocedure('public.set_order_kitchen_status_atomic(uuid,text,uuid,text,text)') is not null as transition_order
      `;
      return Boolean(
        objects?.locations &&
        objects?.status_events &&
        objects?.outbox &&
        objects?.sync_cursors &&
        objects?.canonical_sales &&
        objects?.create_pos &&
        objects?.transition_order
      );
    }
  },
  {
    name: "20260815103000_refine_pos_kds_display_operations",
    applied: async (sql) => {
      const [objects] = await sql`
        select
          to_regclass('public.product_modifier_groups') is not null as modifier_groups,
          to_regclass('public.product_modifier_options') is not null as modifier_options,
          exists (
            select 1 from pg_attribute
            where attrelid = to_regclass('public.orders')
              and attname = 'is_operational' and not attisdropped
          ) as operational_orders,
          exists (
            select 1 from pg_attribute
            where attrelid = to_regclass('public.orders')
              and attname = 'is_test' and not attisdropped
          ) as test_orders,
          exists (
            select 1 from pg_attribute
            where attrelid = to_regclass('public.order_items')
              and attname = 'configuration_snapshot' and not attisdropped
          ) as item_snapshot,
          to_regprocedure('public.create_pos_order_atomic(uuid,text,text,jsonb,uuid,uuid,text,text,timestamp with time zone,boolean)') is not null as create_pos_test,
          to_regprocedure('public.create_site_order(uuid,text,text,text,jsonb,uuid,boolean,boolean,boolean,text,text,text,text,timestamp with time zone,boolean)') is not null as create_web_test
      `;
      return Boolean(
        objects?.modifier_groups &&
        objects?.modifier_options &&
        objects?.operational_orders &&
        objects?.test_orders &&
        objects?.item_snapshot &&
        objects?.create_pos_test &&
        objects?.create_web_test
      );
    }
  },
  {
    name: "20260818170000_add_social_identities_and_auth_hardening",
    applied: async (sql) => {
      const [objects] = await sql`
        select
          to_regclass('public.user_identities') is not null as identities,
          to_regclass('public.oauth_login_attempts') is not null as oauth_attempts,
          to_regclass('public.pending_social_identities') is not null as pending_identities,
          exists (
            select 1 from pg_attribute
            where attrelid = to_regclass('public.customers')
              and attname = 'phone_verified_at' and not attisdropped
          ) as verified_phone
      `;
      return Boolean(
        objects?.identities &&
        objects?.oauth_attempts &&
        objects?.pending_identities &&
        objects?.verified_phone
      );
    }
  },
  {
    name: "20260820190000_add_max_social_auth",
    applied: async (sql) => {
      const [objects] = await sql`
        select
          to_regclass('public.max_login_challenges') is not null as challenges,
          exists (
            select 1
            from pg_constraint
            where conrelid = 'public.user_identities'::regclass
              and conname = 'user_identities_provider_check'
              and pg_get_constraintdef(oid) like '%''max''%'
          ) as max_identity_provider,
          exists (
            select 1
            from pg_constraint
            where conrelid = 'public.pending_social_identities'::regclass
              and conname = 'pending_social_identities_provider_check'
              and pg_get_constraintdef(oid) like '%''max''%'
          ) as max_pending_provider,
          not exists (
            select 1
            from unnest(array[
              'max_login_challenges_pkey',
              'max_login_challenges_challenge_hash_key',
              'max_login_challenges_correlation_id_key',
              'max_login_challenges_provider_check',
              'max_login_challenges_hash_lengths_check',
              'max_login_challenges_intent_check',
              'max_login_challenges_link_check',
              'max_login_challenges_status_check',
              'max_login_challenges_redirect_check',
              'max_login_challenges_identity_size_check',
              'max_login_challenges_error_length_check'
            ]) as expected_constraint(name)
            where not exists (
              select 1
              from pg_constraint
              where conrelid = to_regclass('public.max_login_challenges')
                and conname = expected_constraint.name
                and convalidated
            )
          ) as constraints_valid,
          exists (
            select 1
            from pg_class
            where oid = to_regclass('public.max_login_challenges')
              and relrowsecurity
          ) as rls_enabled,
          to_regclass('public.max_login_challenges_pending_expiry_idx') is not null as expiry_index,
          to_regclass('public.max_login_challenges_linking_user_idx') is not null as linking_index,
          to_regclass('public.max_login_challenges_status_idx') is not null as status_index,
          exists (
            select 1
            from pg_policies
            where schemaname = 'public'
              and tablename = 'max_login_challenges'
              and policyname = 'max_login_challenges_app_all'
              and 'karimoff_app' = any (roles)
          ) as app_policy,
          case
            when to_regclass('public.max_login_challenges') is null then false
            else has_table_privilege(
              'karimoff_app',
              'public.max_login_challenges',
              'select,insert,update,delete'
            )
          end as app_privileges
      `;
      return Boolean(
        objects?.challenges &&
        objects?.max_identity_provider &&
        objects?.max_pending_provider &&
        objects?.constraints_valid &&
        objects?.rls_enabled &&
        objects?.expiry_index &&
        objects?.linking_index &&
        objects?.status_index &&
        objects?.app_policy &&
        objects?.app_privileges
      );
    }
  },
  {
    name: "20260824120000_add_telegram_browser_consume",
    applied: async (sql) => {
      const [objects] = await sql`
        select
          not exists (
            select 1
            from unnest(array[
              'status',
              'identity_ciphertext',
              'provider_verified_at',
              'completed_at',
              'processing_at',
              'browser_consumed_at',
              'completion_result',
              'resolved_user_id',
              'last_error_code'
            ]) as expected_column(name)
            where not exists (
              select 1
              from pg_attribute
              where attrelid = to_regclass('public.oauth_login_attempts')
                and attname = expected_column.name
                and not attisdropped
            )
          ) as lifecycle_columns,
          not exists (
            select 1
            from unnest(array[
              'oauth_login_attempts_status_check',
              'oauth_login_attempts_completion_result_check',
              'oauth_login_attempts_payload_size_check',
              'oauth_login_attempts_error_length_check',
              'oauth_login_attempts_resolved_user_fk'
            ]) as expected_constraint(name)
            where not exists (
              select 1
              from pg_constraint
              where conrelid = to_regclass('public.oauth_login_attempts')
                and conname = expected_constraint.name
                and convalidated
            )
          ) as constraints_valid,
          to_regclass('public.oauth_login_attempts_telegram_status_idx') is not null as status_index,
          exists (
            select 1
            from pg_class
            where oid = to_regclass('public.oauth_login_attempts')
              and relrowsecurity
          ) as rls_enabled,
          case
            when to_regclass('public.oauth_login_attempts') is null then false
            else has_table_privilege(
              'karimoff_app',
              'public.oauth_login_attempts',
              'select,insert,update,delete'
            )
          end as app_privileges
      `;
      return Boolean(
        objects?.lifecycle_columns &&
        objects?.constraints_valid &&
        objects?.status_index &&
        objects?.rls_enabled &&
        objects?.app_privileges
      );
    }
  },
  {
    name: "20260827120000_add_yookassa_payment_integration",
    applied: async (sql) => {
      const [objects] = await sql`
        select
          to_regclass('public.refund_items') is not null as refund_items,
          to_regclass('public.payments_yookassa_provider_payment_key') is not null as provider_payment_index,
          to_regclass('public.payments_yookassa_order_key') is not null as payment_order_index,
          to_regclass('public.payments_yookassa_reconcile_idx') is not null as payment_reconcile_index,
          to_regclass('public.refunds_yookassa_reconcile_idx') is not null as refund_reconcile_index,
          to_regclass('public.fiscal_receipts_yookassa_reconcile_idx') is not null as fiscal_reconcile_index,
          to_regprocedure('public.create_site_order_with_payment(uuid,text,text,text,jsonb,uuid,boolean,boolean,boolean,text,text,text,text,timestamp with time zone,text,text)') is not null as create_order_payment,
          to_regprocedure('public.refresh_yookassa_order_fiscal_status(uuid)') is not null as refresh_fiscal,
          to_regprocedure('public.apply_yookassa_payment_state(uuid,text,text,boolean,numeric,text,text,text,numeric,timestamp with time zone,timestamp with time zone)') is not null as apply_payment,
          to_regprocedure('public.apply_yookassa_refund_state(uuid,text,text,numeric,text,text)') is not null as apply_refund,
          exists (
            select 1 from pg_trigger
            where tgrelid = 'public.orders'::regclass
              and tgname = 'orders_online_payment_kitchen_guard'
              and not tgisinternal
          ) as kitchen_guard,
          exists (
            select 1 from pg_trigger
            where tgrelid = 'public.orders'::regclass
              and tgname = 'orders_queue_yookassa_prepayment_settlement'
              and not tgisinternal
          ) as settlement_trigger,
          not exists (
            select 1
            from unnest(array[
              'provider_status',
              'receipt_registration',
              'refundable_amount',
              'receipt_email',
              'request_fingerprint',
              'next_reconcile_at',
              'reconcile_locked_at'
            ]) as expected_column(name)
            where not exists (
              select 1 from pg_attribute
              where attrelid = 'public.payments'::regclass
                and attname = expected_column.name
                and not attisdropped
            )
          ) as payment_columns,
          not exists (
            select 1
            from unnest(array[
              'payments_yookassa_provider_status_check',
              'payments_yookassa_receipt_registration_check',
              'payments_yookassa_amount_currency_check',
              'refunds_yookassa_provider_status_check',
              'refunds_yookassa_actor_check',
              'refunds_yookassa_reason_check',
              'fiscal_receipts_yookassa_fingerprint_check',
              'fiscal_receipts_yookassa_status_check'
            ]) as expected_constraint(name)
            where not exists (
              select 1 from pg_constraint
              where conname = expected_constraint.name and convalidated
            )
          ) as constraints_valid,
          not exists (
            select 1
            from unnest(array[
              'payments',
              'payment_events',
              'refunds',
              'refund_items',
              'fiscal_receipts'
            ]) as expected_table(name)
            where not exists (
              select 1 from pg_class
              where oid = to_regclass('public.' || expected_table.name)
                and relrowsecurity
            )
          ) as rls_enabled,
          exists (
            select 1 from pg_attribute
            where attrelid = 'public.fiscal_receipts'::regclass
              and attname = 'request_fingerprint' and not attisdropped
          ) as fiscal_fingerprint,
          not exists (
            select 1
            from unnest(array[
              'payments',
              'payment_events',
              'refunds',
              'refund_items',
              'fiscal_receipts'
            ]) as expected_table(name)
            where not coalesce(
              has_table_privilege(
                'karimoff_app',
                to_regclass('public.' || expected_table.name),
                'select,insert,update,delete'
              ),
              false
            )
          ) as app_privileges,
          not exists (
            select 1
            from unnest(array[
              'payments_yookassa_app_all',
              'payment_events_yookassa_app_all',
              'refunds_yookassa_app_all',
              'refund_items_yookassa_app_all',
              'fiscal_receipts_yookassa_app_all'
            ]) as expected_policy(name)
            where not exists (
              select 1 from pg_policies
              where schemaname = 'public'
                and policyname = expected_policy.name
                and 'karimoff_app' = any (roles)
            )
          ) as app_policies
      `;
      return Boolean(
        objects?.refund_items &&
        objects?.provider_payment_index &&
        objects?.payment_order_index &&
        objects?.payment_reconcile_index &&
        objects?.refund_reconcile_index &&
        objects?.fiscal_reconcile_index &&
        objects?.create_order_payment &&
        objects?.refresh_fiscal &&
        objects?.apply_payment &&
        objects?.apply_refund &&
        objects?.kitchen_guard &&
        objects?.settlement_trigger &&
        objects?.payment_columns &&
        objects?.constraints_valid &&
        objects?.rls_enabled &&
        objects?.fiscal_fingerprint &&
        objects?.app_privileges &&
        objects?.app_policies
      );
    }
  },
  {
    name: "20260827143000_refine_yookassa_fiscal_operations",
    applied: async (sql) => {
      const [objects] = await sql`
        select
          exists (
            select 1 from pg_attribute
            where attrelid = 'public.customers'::regclass
              and attname = 'receipt_email' and not attisdropped
          ) as customer_receipt_email,
          exists (
            select 1 from pg_attribute
            where attrelid = 'public.payments'::regclass
              and attname = 'receipt_snapshot' and not attisdropped
          ) as payment_receipt_snapshot,
          exists (
            select 1 from pg_attribute
            where attrelid = 'public.canonical_analytics_sales'::regclass
              and attname = 'payment_provider' and not attisdropped
          ) as analytics_payment_provider,
          to_regprocedure('public.build_yookassa_order_receipt_snapshot(uuid)') is not null
            as snapshot_function,
          exists (
            select 1 from pg_trigger
            where tgrelid = 'public.payments'::regclass
              and tgname = 'payments_capture_yookassa_receipt_snapshot'
              and not tgisinternal
          ) as snapshot_trigger,
          exists (
            select 1 from pg_trigger
            where tgrelid = 'public.payments'::regclass
              and tgname = 'payments_yookassa_receipt_snapshot_immutable'
              and not tgisinternal
          ) as immutable_trigger,
          exists (
            select 1 from pg_trigger
            where tgrelid = 'public.payments'::regclass
              and tgname = 'payments_yookassa_request_immutable'
              and not tgisinternal
          ) as payment_request_immutable,
          exists (
            select 1 from pg_trigger
            where tgrelid = 'public.payments'::regclass
              and tgname = 'payments_remember_yookassa_receipt_email'
              and not tgisinternal
          ) as email_trigger,
          exists (
            select 1 from pg_trigger
            where tgrelid = 'public.order_items'::regclass
              and tgname = 'order_items_paid_yookassa_immutable'
              and not tgisinternal
          ) as order_items_immutable,
          exists (
            select 1 from pg_trigger
            where tgrelid = 'public.order_item_modifiers'::regclass
              and tgname = 'order_item_modifiers_paid_yookassa_immutable'
              and not tgisinternal
          ) as modifiers_immutable,
          exists (
            select 1 from pg_trigger
            where tgrelid = 'public.orders'::regclass
              and tgname = 'orders_yookassa_total_immutable'
              and not tgisinternal
          ) as order_total_immutable,
          exists (
            select 1 from pg_trigger
            where tgrelid = 'public.refunds'::regclass
              and tgname = 'refunds_refresh_yookassa_settlement_snapshot'
              and not tgisinternal
          ) as refund_snapshot_trigger,
          not exists (
            select 1
            from unnest(array[
              'customers_receipt_email_check',
              'payments_yookassa_receipt_snapshot_check'
            ]) as expected_constraint(name)
            where not exists (
              select 1 from pg_constraint
              where conname = expected_constraint.name and convalidated
            )
          ) as constraints_valid
      `;
      return Boolean(
        objects?.customer_receipt_email &&
        objects?.payment_receipt_snapshot &&
        objects?.analytics_payment_provider &&
        objects?.snapshot_function &&
        objects?.snapshot_trigger &&
        objects?.immutable_trigger &&
        objects?.payment_request_immutable &&
        objects?.email_trigger &&
        objects?.order_items_immutable &&
        objects?.modifiers_immutable &&
        objects?.order_total_immutable &&
        objects?.refund_snapshot_trigger &&
        objects?.constraints_valid
      );
    }
  },
  {
    name: "20260828190000_refine_public_product_copy",
    applied: async (sql) => {
      const [marker] = await sql`
        select exists (
          select 1
          from public.audit_logs
          where action = 'schema_migration.20260828190000_refine_public_product_copy'
        ) as exists
      `;
      return Boolean(marker?.exists);
    }
  },
  {
    name: "20260828220000_add_order_status_notifications",
    applied: async (sql) => {
      const [objects] = await sql`
        select
          to_regclass('public.order_notification_deliveries') is not null as deliveries,
          to_regclass('public.order_notification_due_idx') is not null as due_index,
          exists (
            select 1 from pg_trigger
            where tgrelid = to_regclass('public.order_status_events')
              and tgname = 'order_status_notification_enqueue'
              and not tgisinternal
          ) as enqueue_trigger,
          exists (
            select 1 from pg_class
            where oid = to_regclass('public.order_notification_deliveries')
              and relrowsecurity
          ) as rls_enabled
      `;
      return Boolean(
        objects?.deliveries &&
        objects?.due_index &&
        objects?.enqueue_trigger &&
        objects?.rls_enabled
      );
    }
  },
  {
    name: "20260901120000_add_ingredient_nutrition",
    applied: async (sql) => {
      const [objects] = await sql`
        select
          bool_and(attribute.attname is not null) as columns_present,
          exists (
            select 1
            from pg_constraint
            where conrelid = 'public.ingredients'::regclass
              and conname = 'ingredients_nutrition_values_check'
              and convalidated
          ) as constraint_valid
        from unnest(array[
          'nutrition_basis_quantity',
          'calories_kcal',
          'proteins_g',
          'fats_g',
          'carbohydrates_g'
        ]) expected(column_name)
        left join pg_attribute attribute
          on attribute.attrelid = 'public.ingredients'::regclass
         and attribute.attname = expected.column_name
         and not attribute.attisdropped
      `;
      return Boolean(objects?.columns_present && objects?.constraint_valid);
    }
  },
  {
    name: "20260901170000_add_loyalty_cards_and_audience",
    applied: async (sql) => {
      const [objects] = await sql`
        select
          to_regclass('public.loyalty_cards') is not null as cards,
          to_regclass('public.loyalty_cards_status_idx') is not null as status_index,
          to_regprocedure('public.create_pos_order_atomic(uuid,text,text,jsonb,uuid,uuid,text,text,timestamp with time zone,boolean,uuid)') is not null as customer_pos,
          exists (
            select 1 from pg_class
            where oid = to_regclass('public.loyalty_cards')
              and relrowsecurity
          ) as rls_enabled,
          case
            when to_regclass('public.loyalty_cards') is null then false
            else has_table_privilege('karimoff_app', 'public.loyalty_cards', 'select,insert,update,delete')
          end as app_privileges
      `;
      return Boolean(
        objects?.cards
        && objects?.status_index
        && objects?.customer_pos
        && objects?.rls_enabled
        && objects?.app_privileges
      );
    }
  }
];
migrations.push({
  name: "20260908181028_harden_yookassa_refund_idempotency",
  applied: async (sql) => {
    // The original functions have the same signatures; existence alone is insufficient.
    const [state] = await sql`
      select
        coalesce((select
          position('v_completed_refund' in prosrc) > 0
          and position('v_payment.status in (''refunded'', ''partially_refunded'')' in prosrc) > 0
          and position('p_provider_status is distinct from ''succeeded''' in prosrc) > 0
          from pg_proc where oid = to_regprocedure(
            'public.apply_yookassa_payment_state(uuid,text,text,boolean,numeric,text,text,text,numeric,timestamptz,timestamptz)'
          )), false) as payment_hardened,
        coalesce((select
          position('v_refund.status in (''completed'', ''failed'')' in prosrc) > 0
          and position('where id = v_payment_id for update' in prosrc) > 0
          and position('v_refund.receipt_registration in (''succeeded'', ''canceled'')' in prosrc) > 0
          from pg_proc where oid = to_regprocedure(
            'public.apply_yookassa_refund_state(uuid,text,text,numeric,text,text)'
          )), false) as refund_hardened
    `;
    return Boolean(state?.payment_hardened && state?.refund_hardened);
  }
});
migrations.push({
  name: "20260911163830_kitchen_stations_and_pilot_inventory_policy",
  applied: async (sql) => {
    const [objects] = await sql`
      select to_regclass('public.order_item_kitchen_state') is not null as line_state,
        to_regprocedure('public.set_order_kitchen_station_status_atomic(uuid,text,text,uuid,text,text)') is not null as station_transition,
        exists (select 1 from pg_attribute where attrelid = 'public.kitchen_sla_settings'::regclass
          and attname = 'inventory_shortage_policy' and not attisdropped) as inventory_policy,
        position('inventory_shortage_policy' in pg_get_functiondef('public.set_order_status_staff_atomic(uuid,text,uuid,text,text)'::regprocedure)) > 0 as policy_function,
        position('order_item_kitchen_state' in pg_get_functiondef('public.set_order_kitchen_status_atomic(uuid,text,uuid,text,text)'::regprocedure)) > 0 as ready_guard
    `;
    return Boolean(objects?.line_state && objects?.station_transition && objects?.inventory_policy && objects?.policy_function && objects?.ready_guard);
  }
});
migrations.push({
  name: "20260921193000_add_evotor_terminal_bridge",
  applied: async (sql) => {
    const [objects] = await sql`
      select
        to_regclass('public.evotor_terminal_devices') is not null as devices,
        to_regclass('public.evotor_terminal_pairing_codes') is not null as pairing_codes,
        to_regclass('public.evotor_terminal_preview_jobs') is not null as preview_jobs,
        coalesce((
          select relrowsecurity
          from pg_class
          where oid = to_regclass('public.evotor_terminal_preview_jobs')
        ), false) as preview_jobs_rls
    `;
    return Boolean(
      objects?.devices &&
      objects?.pairing_codes &&
      objects?.preview_jobs &&
      objects?.preview_jobs_rls
    );
  }
});
migrations.push({
  name: "20260927000233_evotor_terminal_pos_payment_flow",
  applied: async (sql) => {
    const [objects] = await sql`
      select
        to_regclass('public.evotor_terminal_payment_intents') is not null as payment_intents,
        to_regclass('public.evotor_terminal_payment_queue_idx') is not null as queue_index,
        to_regclass('public.evotor_terminal_payment_one_active_per_device_idx') is not null as device_lock_index,
        coalesce((
          select relrowsecurity
          from pg_class
          where oid = to_regclass('public.evotor_terminal_payment_intents')
        ), false) as rls_enabled
    `;
    return Boolean(
      objects?.payment_intents
      && objects?.queue_index
      && objects?.device_lock_index
      && objects?.rls_enabled
    );
  }
});
migrations.push({
  name: "20260929150000_add_delivery_checkout_and_courier_status",
  applied: async (sql) => {
    const [objects] = await sql`
      select
        exists (select 1 from pg_attribute where attrelid = to_regclass('public.site_settings')
          and attname = 'delivery_coverage_enabled' and not attisdropped) as coverage_flag,
        exists (select 1 from pg_attribute where attrelid = to_regclass('public.orders')
          and attname = 'delivery_fee' and not attisdropped) as order_fee,
        exists (select 1 from pg_attribute where attrelid = to_regclass('public.orders')
          and attname = 'courier_handed_at' and not attisdropped) as courier_timestamp,
        exists (select 1 from pg_attribute where attrelid = to_regclass('public.order_items')
          and attname = 'item_type' and not attisdropped) as item_type,
        to_regprocedure('public.set_order_delivery_status_atomic(uuid,text,uuid,text,text)') is not null as delivery_transition,
        to_regprocedure('public.build_yookassa_order_receipt_snapshot(uuid)') is not null as receipt_snapshot
    `;
    return Boolean(
      objects?.coverage_flag && objects?.order_fee && objects?.courier_timestamp
      && objects?.item_type && objects?.delivery_transition && objects?.receipt_snapshot
    );
  }
});
migrations.push({
  name: "20260930120000_delivery_release_hardening",
  applied: async (sql) => {
    const [objects] = await sql`
      select
        to_regclass('public.delivery_location_settings') is not null as location_settings,
        exists (select 1 from pg_attribute where attrelid = to_regclass('public.orders')
          and attname = 'delivery_address_snapshot' and not attisdropped) as address_snapshot,
        to_regprocedure('public.create_site_order_with_payment(uuid,text,text,text,jsonb,uuid,boolean,boolean,boolean,text,text,text,text,timestamptz,text,text,jsonb)') is not null as delivery_checkout,
        exists (select 1 from pg_trigger where tgrelid = to_regclass('public.orders')
          and tgname = 'orders_protect_delivery_address_snapshot' and not tgisinternal) as snapshot_protection,
        exists (select 1 from pg_trigger where tgrelid = to_regclass('public.orders')
          and tgname = 'orders_require_delivery_refund_before_cancel' and not tgisinternal) as refund_guard,
        coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.delivery_location_settings')), false) as settings_rls
    `;
    return Boolean(
      objects?.location_settings && objects?.address_snapshot && objects?.delivery_checkout
      && objects?.snapshot_protection && objects?.refund_guard && objects?.settings_rls
    );
  }
});
migrations.push({
  name: "20261003070000_runtime_role_permissions",
  applied: async (sql) => {
    const [state] = await sql`
      select to_regclass('public.runtime_role_grants_version') is not null as installed
    `;
    return Boolean(state?.installed);
  }
});
migrations.push({
  name: "20261003120000_pos_fiscal_identity",
  applied: async (sql) => {
    const [state] = await sql`
      select
        to_regclass('public.evotor_receipt_fiscal_groups') is not null as fiscal_groups,
        to_regclass('public.evotor_receipt_fiscal_groups_identity_idx') is not null as fiscal_groups_index,
        exists (select 1 from pg_attribute where attrelid = to_regclass('public.evotor_terminal_payment_intents')
          and attname = 'local_receipt_uuid' and not attisdropped) as local_uuid,
        exists (select 1 from pg_attribute where attrelid = to_regclass('public.evotor_terminal_payment_intents')
          and attname = 'evotor_cloud_document_id' and not attisdropped) as cloud_document,
        exists (select 1 from pg_attribute where attrelid = to_regclass('public.evotor_receipts')
          and attname = 'pos_reconciliation_status' and not attisdropped) as reconciliation_status
    `;
    return Boolean(state?.fiscal_groups && state?.fiscal_groups_index && state?.local_uuid
      && state?.cloud_document && state?.reconciliation_status);
  }
});
for (const [name, table] of [
  ["20261003180000_delivery_address_whitelist", "delivery_addresses"],
  ["20261004120000_delivery_whitelist_release_integration", "delivery_whitelist_release_version"]
]) {
  migrations.push({
    name,
    applied: async (sql) => {
      const [state] = await sql`select to_regclass(${`public.${table}`}) is not null as installed`;
      return Boolean(state?.installed);
    }
  });
}
migrations.push({
  name: "20261004133000_whitelist_pickup_rpc_initialization",
  applied: async (sql) => {
    const [column] = await sql`select exists (select 1 from pg_attribute
      where attrelid=to_regclass('public.delivery_whitelist_release_version')
        and attname='pickup_rpc_initialized' and not attisdropped) as installed`;
    if (!column?.installed) return false;
    const [state] = await sql`select pickup_rpc_initialized as installed
      from public.delivery_whitelist_release_version where version=1`;
    return Boolean(state?.installed);
  }
});
migrations.push({
  name: "20261005174416_restore_checkout_pgcrypto_dependency",
  applied: async (sql) => {
    const [dependency] = await sql`
      select n.nspname as schema,
        has_schema_privilege('karimoff_app', n.oid, 'USAGE') as schema_usage,
        case when to_regprocedure(format('%I.digest(text,text)', n.nspname)) is null
          then false else has_function_privilege('karimoff_app',
            to_regprocedure(format('%I.digest(text,text)', n.nspname)), 'EXECUTE') end as executable,
        exists (select 1 from pg_proc p
          where p.oid = to_regprocedure('public.create_site_order_with_payment_from_whitelist(uuid,text,uuid,jsonb,text,jsonb,uuid,boolean,boolean,boolean,text,text,text,text,timestamptz,text,text)')
            and position(format('encode(%I.digest(jsonb_build_object(', n.nspname) in p.prosrc) > 0
        ) as qualified_rpc
      from pg_extension e join pg_namespace n on n.oid = e.extnamespace
      where e.extname = 'pgcrypto'
    `;
    if (!dependency?.schema_usage || !dependency?.executable || !dependency?.qualified_rpc) return false;
    const schema = dependency.schema.replaceAll('"', '""');
    const [probe] = await sql.unsafe(`select encode("${schema}".digest('probe', 'sha256'), 'hex') as hash`);
    return /^[0-9a-f]{64}$/.test(probe?.hash ?? "");
  }
});
migrations.push({
  name: "20261008100000_correct_checkout_consent_basis",
  applied: async (sql) => {
    const [objects] = await sql`
      select
        exists (select 1 from pg_attribute
          where attrelid = to_regclass('public.cookie_consents')
            and attname = 'document_version' and not attisdropped) as cookie_version,
        exists (select 1 from pg_attribute
          where attrelid = to_regclass('public.legal_consents')
            and attname = 'order_id' and not attisdropped) as offer_order_link,
        to_regprocedure('public.create_site_order(uuid,text,text,text,jsonb,uuid,boolean,boolean,boolean,text,text,text,text,timestamp with time zone)') is not null as order_rpc,
        to_regprocedure('public.create_lead_with_consents_atomic(text,text,text,text,text,text,text,text,text,boolean)') is not null as lead_rpc
    `;
    return Boolean(objects?.cookie_version && objects?.offer_order_link && objects?.order_rpc && objects?.lead_rpc);
  }
});
migrations.push({
  name: "20261008120000_minimize_social_identity_data",
  applied: async (sql) => {
    if (process.env.STAGING_UI_MODE === "true") {
      // This data-only compliance migration touches identity PII. The staging
      // read-only role must not receive SELECT on that table just for startup.
      const [objects] = await sql`
        select to_regclass('public.user_identities') is not null as identities
      `;
      return Boolean(objects?.identities);
    }
    const [objects] = await sql`
      select to_regclass('public.user_identities') is not null as identities,
        not exists (
          select 1 from public.user_identities
          where provider in ('telegram', 'max')
            and (username is not null or display_name is not null or avatar_url is not null
              or email is not null or phone is not null
              or metadata <> case when provider = 'telegram' and metadata ? 'telegramBotUserId'
                then jsonb_build_object('telegramBotUserId', metadata->'telegramBotUserId')
                else '{}'::jsonb end)
        ) as claims_removed
    `;
    return Boolean(objects?.identities && objects?.claims_removed);
  }
});
migrations.push({
  name: "20261216000100_acore_display_names",
  applied: async (sql) => {
    // The column default is set in the same transaction as the content updates.
    // An owner may change the actual site name at any time.
    const [row] = await sql`
      select pg_get_expr(d.adbin, d.adrelid) = quote_literal('ACORE') || '::text' as applied
      from pg_attrdef d
      join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
      where d.adrelid = to_regclass('public.site_settings') and a.attname = 'site_name'
    `;
    return Boolean(row?.applied);
  }
});
migrations.push({
  name: "20261217000100_add_production_recipe_portions",
  applied: async (sql) => {
    const [row] = await sql`
      select to_regprocedure(
        'public.save_portioned_production_recipe_atomic(uuid,text,uuid,text,numeric,text,integer,numeric,numeric,text,boolean,integer,jsonb,jsonb,integer)'
      ) is not null as save_recipe,
      exists (
        select 1 from pg_constraint
        where conrelid = to_regclass('public.production_recipes')
          and conname = 'production_recipes_portions_per_batch_check'
      ) as portions_check
    `;
    return Boolean(row?.save_recipe && row?.portions_check);
  }
});
migrations.push({
  name: "20261222000100_add_dining_reservations",
  applied: async (sql) => {
    const [row] = await sql`
      select to_regclass('public.dining_rooms') is not null
         and to_regclass('public.dining_tables') is not null
         and to_regclass('public.dining_reservations') is not null
         and exists (
           select 1 from pg_constraint
           where conrelid = to_regclass('public.dining_assignments')
             and conname = 'dining_no_double_booking'
         ) as ready
    `;
    return Boolean(row?.ready);
  }
});
migrations.push({
  name: "20261223000100_freeze_analytics_cost",
  applied: async (sql) => {
    const [objects] = await sql`
      select
        to_regclass('public.analytics_cost_history_start') is not null as history_start,
        to_regclass('public.analytics_food_cost_catalog_history') is not null as catalog_history,
        to_regclass('public.analytics_sale_food_costs') is not null as sale_snapshots,
        to_regprocedure('public.analytics_ingredient_cost_at(uuid,timestamptz)') is not null as ingredient_history,
        exists (select 1 from pg_trigger where tgrelid = to_regclass('public.order_items')
          and tgname = 'analytics_freeze_native_food_cost' and tgenabled = 'O') as native_trigger,
        exists (select 1 from pg_trigger where tgrelid = to_regclass('public.evotor_receipt_items')
          and tgname = 'analytics_freeze_evotor_food_cost' and tgenabled = 'O') as receipt_trigger
    `;
    if (!(objects?.history_start && objects?.catalog_history && objects?.sale_snapshots
      && objects?.ingredient_history && objects?.native_trigger && objects?.receipt_trigger)) return false;
    // The optional public-only staging role cannot read sales/cost evidence.
    if (process.env.STAGING_UI_MODE === "true") return true;
    const [state] = await sql`
      select exists(select 1 from public.analytics_cost_history_start) as activated,
        (select count(distinct (parent_key, entity_key)) >= 41
          from public.analytics_food_cost_catalog_history where kind = 'evotor_identity') as rules
    `;
    return Boolean(state?.activated && state?.rules);
  }
});
migrations.push({
  name: "20261223000200_visit_receipts",
  applied: async (sql) => {
    const [row] = await sql`
      select to_regclass('public.dining_visit_receipts') is not null
         and to_regclass('public.dining_visit_sales') is not null
         and to_regclass('public.dining_paid_sales') is not null
         and to_regclass('public.dining_linked_receipts') is not null
         and exists (select 1 from pg_trigger where tgrelid = to_regclass('public.dining_visit_receipts')
           and tgname = 'dining_visit_receipt_validate' and tgenabled = 'O') as ready
    `;
    return Boolean(row?.ready);
  }
});
migrations.push({
  name: "20261223000300_forecast_goals",
  applied: async (sql) => {
    const [row] = await sql`
      select count(*) = 3 as ready from pg_attribute
      where attrelid = to_regclass('public.analytics_profit_goals') and not attisdropped
        and attname in ('month_start','target_profit','updated_at')
    `;
    return Boolean(row?.ready);
  }
});
migrations.push({
  name: "20261223000400_menu_availability_history",
  applied: async (sql) => {
    const [row] = await sql`
      select to_regclass('public.analytics_menu_pauses') is not null
         and to_regclass('public.analytics_menu_pauses_open') is not null
         and exists (select 1 from pg_trigger where tgrelid = to_regclass('public.products')
           and tgname = 'analytics_record_menu_pause' and tgenabled = 'O') as ready
    `;
    return Boolean(row?.ready);
  }
});
migrations.push({
  name: "20261223000500_analytics_purchase_scenarios",
  applied: async (sql) => {
    const [row] = await sql`
      select to_regclass('public.analytics_purchase_scenarios') is not null
        and (select count(*) = 6 from pg_attribute
          where attrelid = to_regclass('public.analytics_purchase_scenarios') and not attisdropped
            and attname in ('actor_key','location_key','ingredient_id','price','unit','updated_at'))
        and exists (select 1 from pg_class where oid = to_regclass('public.analytics_purchase_scenarios')
          and relrowsecurity) as ready
    `;
    return Boolean(row?.ready);
  }
});
migrations.push({
  name: "20261223000600_customer_favourites",
  applied: async (sql) => {
    const [row] = await sql`
      select to_regclass('public.customer_favourites_product_idx') is not null
        and (select count(*) = 3 from pg_attribute
          where attrelid = to_regclass('public.customer_favourites') and not attisdropped
            and attname in ('customer_id','product_id','created_at'))
        and exists (select 1 from pg_class where oid = to_regclass('public.customer_favourites')
          and relrowsecurity) as ready
    `;
    return Boolean(row?.ready);
  }
});
migrations.push({
  name: "20261224000100_inventory_purchase_cost_and_recipe_units",
  applied: async (sql) => {
    const [row] = await sql`
      select to_regprocedure('public.apply_inventory_movement_atomic(uuid,text,numeric,numeric,text,text,text,numeric,boolean)') is not null
        and exists (select 1 from pg_trigger where tgrelid = to_regclass('public.product_ingredients')
          and tgname = 'check_product_ingredient_unit' and tgenabled = 'O')
        and exists (select 1 from pg_trigger where tgrelid = to_regclass('public.ingredients')
          and tgname = 'check_ingredient_unit_change' and tgenabled = 'O') as ready
    `;
    return Boolean(row?.ready);
  }
});
migrations.push({
  name: "20261224000200_delivery_active_default_location",
  applied: async (sql) => {
    const [row] = await sql`
      select count(distinct proname) = 3
        and bool_and(prosrc not like '%karimoff-main%') as ready
      from pg_proc where pronamespace = 'public'::regnamespace
        and proname in ('create_site_order_from_whitelist',
          'create_site_order_with_payment_from_whitelist', 'create_site_order_with_payment')
    `;
    return Boolean(row?.ready);
  }
});
const readOnly = process.env.RUNTIME_MIGRATIONS_READ_ONLY === "true";
if (process.env.STAGING_DATA_MODE === "fixture") {
  if (process.env.STAGING_UI_MODE !== "true") {
    console.error("STAGING_DATA_MODE=fixture requires STAGING_UI_MODE=true.");
    process.exit(1);
  }
  console.log("Schema migrations skipped: autonomous staging fixtures; PostgreSQL disabled.");
  process.exit(0);
}
const databaseUrl = readOnly ? process.env.DATABASE_URL : process.env.MIGRATION_DATABASE_URL;

if (!databaseUrl) {
  if (process.env.NODE_ENV === "production" || process.env.DATABASE_URL || readOnly) {
    console.error(readOnly
      ? "Schema verification requires the runtime DATABASE_URL."
      : "Schema migrations require MIGRATION_DATABASE_URL. Runtime DATABASE_URL is never used for DDL. Set RUNTIME_MIGRATIONS_READ_ONLY=true only after migrations have been applied.");
    process.exit(1);
  }
  console.log("Schema migrations skipped: database is not configured.");
  process.exit(0);
}

const sql = postgres(databaseUrl, {
  connect_timeout: 10,
  idle_timeout: 5,
  max: 1,
  prepare: false,
  ...(readOnly ? { connection: { default_transaction_read_only: "on" } } : {})
});

let activeMigrationName = null;

try {
  for (const migration of migrations) {
    activeMigrationName = migration.name;
    if (await migration.applied(sql)) {
      console.log(`Runtime schema migration already applied: ${migration.name}.`);
      continue;
    }
    if (readOnly) {
      throw new Error(`required migration missing in read-only startup: ${migration.name}`);
    }
    const migrationPath = new URL(`../database/migrations/${migration.name}.sql`, import.meta.url);
    const migrationSql = readFileSync(migrationPath, "utf8");
    await sql.begin(async (transaction) => {
      await transaction`select pg_advisory_xact_lock(hashtext(${migration.name}))`;
      await transaction.unsafe(migrationSql);
      await transaction`
        insert into public.audit_logs (
          actor_type,
          action,
          entity_type,
          metadata,
          source_path
        )
        values (
          'system',
          ${`schema_migration.${migration.name}`},
          'database_schema',
          ${{ migration: migration.name }},
          'scripts/apply-runtime-schema-migrations.mjs'
        )
      `;
    });
    if (!(await migration.applied(sql))) {
      throw new Error(`postcondition check failed for ${migration.name}`);
    }
    console.log(`Runtime schema migration applied: ${migration.name}.`);
  }
} catch (error) {
  const message = error instanceof Error ? error.message : "unknown error";
  console.error(`Runtime schema migration failed: ${message}`);
  if (message.startsWith("must be owner of ")) {
    try {
      const [role] = await sql`select current_user as name`;
      const owners = await sql`
        select c.relname, pg_get_userbyid(c.relowner) as owner
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and c.relname in (
            'customers',
            'user_identities',
            'oauth_login_attempts',
            'pending_social_identities'
          )
        order by c.relname
      `;
      const summary = owners.map((row) => `${row.relname}:${row.owner}`).join(",");
      console.error(
        `Runtime schema migration ownership: migration=${activeMigrationName ?? "unknown"} current_role=${role?.name ?? "unknown"} tables=${summary}`
      );
    } catch {
      console.error("Runtime schema migration ownership diagnostic unavailable.");
    }
  }
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 2 });
}
