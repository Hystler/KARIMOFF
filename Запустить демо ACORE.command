#!/bin/zsh
set -euo pipefail
umask 077
cd "${0:A:h}"
export PATH="$HOME/.local/bin:/opt/homebrew/opt/postgresql@17/bin:/opt/homebrew/bin:$PATH"
export PGHOST="$HOME/Library/Application Support/ACORE" PGPORT=55437 PGUSER=postgres
export NEXT_TELEMETRY_DISABLED=1
state="$PGHOST/demo"
origin=http://localhost:3001
mkdir -p "$state"
if ! pg_ctl -D "$PGHOST/pg17" status >/dev/null; then
  pg_ctl -D "$PGHOST/pg17" -l "$PGHOST/pg.log" -w start
fi
if [[ "$(psql -X -qAt -d postgres -c "select 1 from pg_database where datname='acore_demo'")" != 1 ]]; then
  createdb -T template0 acore_demo
  psql -X -v ON_ERROR_STOP=1 -d postgres -c 'alter database acore_demo set jit=off'
fi
if [[ -z "$(psql -X -qAt -d acore_demo -c "select to_regclass('public.orders')")" ]]; then
  pg_dump --schema-only --no-owner -d karimoff_local | psql -X -1 -q -v ON_ERROR_STOP=1 -d acore_demo > "$state/schema.log"
fi
# A schema-only dump omits two pieces of migration history used by the startup verifier.
# Copy only the version row and the exact system migration event. No guest or staff data.
if [[ "$(psql -X -qAt -d acore_demo -c 'select count(*) from delivery_whitelist_release_version')" == 0 ]]; then
  routines="select proname, prosrc from pg_proc where pronamespace='public'::regnamespace and proname in ('create_site_order_from_whitelist','create_site_order_with_payment_from_whitelist') order by proname, pronargs"
  if cmp -s <(psql -X -qAt -v ON_ERROR_STOP=1 -d karimoff_local -c "$routines") <(psql -X -qAt -v ON_ERROR_STOP=1 -d acore_demo -c "$routines"); then
    psql -X -qAt -v ON_ERROR_STOP=1 -d karimoff_local -c 'copy (select version,pickup_rpc_initialized from delivery_whitelist_release_version where version=1) to stdout' |
      psql -X -1 -q -v ON_ERROR_STOP=1 -d acore_demo -c 'copy delivery_whitelist_release_version(version,pickup_rpc_initialized) from stdin'
  fi
fi
marker=schema_migration.20260828190000_refine_public_product_copy
if [[ -z "$(psql -X -qAt -d acore_demo -c "select 1 from audit_logs where action='$marker' limit 1")" ]]; then
  psql -X -qAt -v ON_ERROR_STOP=1 -d karimoff_local -c "copy (select created_at,actor_type,action,entity_type,'scripts/demo/schema-clone' from audit_logs where action='$marker' and actor_type='system' and entity_type='database_schema' order by created_at limit 1) to stdout" |
    psql -X -1 -q -v ON_ERROR_STOP=1 -d acore_demo -c 'copy audit_logs(created_at,actor_type,action,entity_type,source_path) from stdin'
fi
psql -X -q -v ON_ERROR_STOP=1 -d acore_demo -f scripts/demo/analytics.sql > "$state/history.log"
# An empty hostname selects this launcher's local Unix socket (PGHOST).
# Validate and upgrade the demo schema even when cloned after a new migration.
MIGRATION_DATABASE_URL=postgres:///acore_demo RUNTIME_MIGRATIONS_READ_ONLY=false \
  STAGING_UI_MODE=false STAGING_DATA_MODE=database \
  node scripts/apply-runtime-schema-migrations.mjs > "$state/migrations.log"
for seed in cost-history reservations visit-receipts production-plan losses bistro guest; do
  psql -X -q -v ON_ERROR_STOP=1 -d acore_demo -f "scripts/demo/$seed.sql" > "$state/$seed.log"
done
if lsof -nP -iTCP:3001 -sTCP:LISTEN -t >/dev/null; then
  if [[ ! -s "$state/web.pid" ]] || ! lsof -a -p "$(cat "$state/web.pid")" -d cwd -Fn | grep -Fxq "n${state:A}/web"; then
    echo "Порт 3001 занят другим приложением." >&2
    exit 1
  fi
else
  if [[ ! -f "$state/web/server.js" || "${1:-}" == "--rebuild" ]]; then
    npm run build > "$state/build.log"
    stage=$(mktemp -d "$state/build.XXXXXXXX")
    ditto .next/standalone "$stage"
    ditto .next/static "$stage/.next/static"
    ditto public "$stage/public"
    if [[ -d "$state/web" ]]; then mv "$state/web" "$state/web-$(date +%s)"; fi
    mv "$stage" "$state/web"
  fi
  node --input-type=commonjs - "$state" "$origin" <<'NODE'
const fs = require("node:fs");
const { spawn } = require("node:child_process");
const { createHmac } = require("node:crypto");
const [, , state, origin] = process.argv;
require("@next/env").loadEnvConfig(process.cwd(), false, { info() {}, error() {} });
const db = new URL(process.env.DATABASE_URL);
if (db.hostname !== "127.0.0.1" || db.port !== "55437" || db.pathname !== "/karimoff_local" || db.search)
  throw new Error("Ожидался локальный PostgreSQL ACORE.");
db.pathname = "/acore_demo";
const secret = name => createHmac("sha256", process.env.SESSION_SECRET).update("acore-demo:"+name).digest("hex");
const log = fs.openSync(state + "/web.log", "a", 0o600);
const server = spawn(process.execPath, ["server.js"], {
  cwd: state + "/web", detached: true, stdio: ["ignore", log, log],
  env: {
    NODE_ENV: "production", HOSTNAME: "127.0.0.1", PORT: "3001", APP_ORIGIN: origin,
    DATABASE_URL: db.href, ACORE_DEMO: "1", NEXT_TELEMETRY_DISABLED: "1",
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    ACORE_ASSISTANT_MODEL: process.env.ACORE_ASSISTANT_MODEL,
    ACORE_OPENAI_KEY_FILE: state + "/../assistant/openai.key",
    ADMIN_PHONE: process.env.ADMIN_PHONE, ADMIN_PASSWORD_HASH: process.env.ADMIN_PASSWORD_HASH,
    SESSION_SECRET: secret("sessions"), AUTH_RATE_LIMIT_SECRET: secret("limits"),
    RUNTIME_MIGRATIONS_READ_ONLY: "true", TEST_ORDER_MODE: "false", MAINTENANCE_MODE: "false",
    PAYMENTS_ENABLED: "false", DELIVERY_ENABLED: "false", APPLE_WALLET_ENABLED: "false",
    ORDER_STATUS_NOTIFICATIONS_ENABLED: "false", TELEGRAM_ORDER_STATUS_NOTIFICATIONS_ENABLED: "false",
    MAX_ORDER_STATUS_NOTIFICATIONS_ENABLED: "false", EVOTOR_ENABLED: "false", EVOTOR_BACKGROUND_SYNC: "false",
    EVOTOR_TERMINAL_BRIDGE_ENABLED: "false", EVOTOR_POS_PAYMENTS_ENABLED: "false"
  }
});
fs.writeFileSync(state + "/web.pid", String(server.pid), {mode: 0o600});
server.unref();
NODE
fi
for attempt in {1..30}; do
  if curl -fsS --max-time 3 "$origin/api/health" 2>/dev/null | grep -q '"ok":true'; then
    echo "Демо ACORE  $origin/admin/analytics"
    echo "Вход с теми же данными, что и в локальную админку."
    if [[ "${1:-}" != "--no-open" ]]; then open "$origin/admin/analytics"; fi
    exit 0
  fi
  sleep 1
done
echo "Не удалось запустить демо. Журнал сохранён в $state/web.log" >&2
exit 1
