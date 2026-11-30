#!/usr/bin/env bash
# Copy every row from the existing Postgres database into a Supabase database,
# prove the copy is exact (row counts + per-table checksums), then bring the target
# up to this code's schema.
#
#   SOURCE_DATABASE_URL  the current database (read-only use: pg_dump only)
#   TARGET_DATABASE_URL  Supabase *direct or session-pooler* URL (port 5432), not the
#                        transaction pooler (6543)
#
# Needs pg_dump/pg_restore/psql >= the target's major version (Supabase: 17).
# On macOS: brew install libpq && export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
#
# Why it runs in two stages: not every migration is additive. The rbac_roles migration,
# for example, replaces "User"."role" (an enum) with "User"."roleId", so a data-only dump
# of a source that predates it cannot be loaded into a fully migrated target. Instead:
#   1. the target gets exactly the migrations the source already has (same schema),
#   2. the data is loaded and verified table by table against the source,
#   3. `prisma migrate deploy` applies the remaining migrations, which convert the
#      loaded data in place exactly as they would on the original database.
#
# Safe to re-run: it refuses to load into a target that already holds app data.
set -euo pipefail

: "${SOURCE_DATABASE_URL:?set SOURCE_DATABASE_URL}"
: "${TARGET_DATABASE_URL:?set TARGET_DATABASE_URL}"
export PGTZ=UTC PGDATESTYLE=ISO
cd "$(dirname "$0")/.."

for tool in pg_dump pg_restore psql; do
  command -v "$tool" >/dev/null || { echo "Missing $tool (brew install libpq)"; exit 1; }
done

q() { psql "$1" -X -q -A -t -v ON_ERROR_STOP=1 -c "$2"; }

work_dir="$(mktemp -d "${TMPDIR:-/tmp}/mig-payments-migrate.XXXXXX")"
trap 'rm -rf "$work_dir"' EXIT

echo "1/7 Checking the source schema against this code"
source_migrations=$(q "$SOURCE_DATABASE_URL" "select migration_name from _prisma_migrations where finished_at is not null and rolled_back_at is null order by 1")
local_migrations=$(ls prisma/migrations | grep -v '\.toml$' | sort)
if [ -z "$source_migrations" ]; then
  echo "The source has no applied migrations. Nothing to copy."; exit 1
fi
unknown=$(comm -13 <(echo "$local_migrations") <(echo "$source_migrations") || true)
if [ -n "$unknown" ]; then
  echo "The source has migrations this code does not know about:"; echo "$unknown"
  echo "Check out the matching code before migrating."; exit 1
fi
# Migrations must be a prefix: a source that skipped one in the middle is not a state
# any deploy produces, and stage 1 would not reproduce it.
expected_prefix=$(echo "$local_migrations" | head -n "$(echo "$source_migrations" | wc -l)")
if [ "$expected_prefix" != "$source_migrations" ]; then
  echo "The source's applied migrations are not a prefix of this code's migrations:"
  diff <(echo "$expected_prefix") <(echo "$source_migrations") || true
  exit 1
fi
later_migrations=$(comm -23 <(echo "$local_migrations") <(echo "$source_migrations") || true)

echo "2/7 Checking the target is empty"
target_users=$(q "$TARGET_DATABASE_URL" "select to_regclass('public.\"User\"') is not null")
if [ "$target_users" = "t" ] && [ "$(q "$TARGET_DATABASE_URL" 'select count(*) from "User"')" != "0" ]; then
  echo "The target already has users. Refusing to load data twice."; exit 1
fi
target_migrations=""
if [ "$(q "$TARGET_DATABASE_URL" "select to_regclass('public._prisma_migrations') is not null")" = "t" ]; then
  target_migrations=$(q "$TARGET_DATABASE_URL" "select migration_name from _prisma_migrations where finished_at is not null and rolled_back_at is null order by 1")
fi
if [ -n "$target_migrations" ] && [ -n "$(comm -13 <(echo "$source_migrations") <(echo "$target_migrations"))" ]; then
  echo "The target already has migrations the source does not, so its schema cannot match the source:"
  comm -13 <(echo "$source_migrations") <(echo "$target_migrations")
  echo "Use an empty target database."; exit 1
fi

echo "3/7 Creating the source's schema on the target (the $(echo "$source_migrations" | wc -l | tr -d ' ') migrations it has)"
mkdir -p "$work_dir/prisma/migrations"
cp prisma/schema.prisma "$work_dir/prisma/schema.prisma"
cp prisma/migrations/migration_lock.toml "$work_dir/prisma/migrations/"
for m in $source_migrations; do cp -R "prisma/migrations/$m" "$work_dir/prisma/migrations/"; done
DATABASE_URL="$TARGET_DATABASE_URL" DIRECT_URL="$TARGET_DATABASE_URL" \
  npx prisma migrate deploy --schema "$work_dir/prisma/schema.prisma"

tables=$(q "$SOURCE_DATABASE_URL" "select tablename from pg_tables where schemaname='public' and tablename <> '_prisma_migrations' order by 1")
target_tables=$(q "$TARGET_DATABASE_URL" "select tablename from pg_tables where schemaname='public' and tablename <> '_prisma_migrations' order by 1")
if [ "$tables" != "$target_tables" ]; then
  echo "Source and target tables differ after creating the schema:"; diff <(echo "$tables") <(echo "$target_tables") || true
  exit 1
fi
for t in $tables; do
  if [ "$(q "$TARGET_DATABASE_URL" "select count(*) from \"$t\"")" != "0" ]; then
    echo "Target table $t is not empty. Refusing to continue."; exit 1
  fi
done

dump="$work_dir/data.dump"
echo "4/7 Dumping data from the source"
pg_dump "$SOURCE_DATABASE_URL" --format=custom --data-only --schema=public --no-owner --no-privileges \
  --exclude-table=_prisma_migrations --file="$dump"

echo "5/7 Loading data into the target (single transaction: all or nothing)"
pg_restore --dbname="$TARGET_DATABASE_URL" --data-only --no-owner --no-privileges \
  --single-transaction --exit-on-error "$dump"

# Both databases have the same schema at this point, so rows compare exactly.
echo "6/7 Verifying every table (same schema on both sides)"
fail=0
counts="$work_dir/source-counts"; : > "$counts"
printf '%-14s %8s %8s  %s\n' TABLE SOURCE TARGET CHECKSUM
for t in $tables; do
  sql="select count(*) || ' ' || coalesce(md5(string_agg(x::text, E'\n' order by x::text)), '-') from \"$t\" x"
  read -r sc ss <<<"$(q "$SOURCE_DATABASE_URL" "$sql")"
  read -r tc ts <<<"$(q "$TARGET_DATABASE_URL" "$sql")"
  echo "$t $sc" >> "$counts"
  status=match; [ "$sc" = "$tc" ] && [ "$ss" = "$ts" ] || { status=MISMATCH; fail=1; }
  printf '%-14s %8s %8s  %s\n' "$t" "$sc" "$tc" "$status"
done
[ "$fail" = 0 ] || { echo "Verification failed. The source is untouched; investigate before switching over."; exit 1; }

echo "7/7 Applying this code's later migrations to the target"
if [ -z "$later_migrations" ]; then
  echo "None: the source was already up to date."
else
  echo "$later_migrations"
fi
DATABASE_URL="$TARGET_DATABASE_URL" DIRECT_URL="$TARGET_DATABASE_URL" npx prisma migrate deploy

# Later migrations transform rows in place but never add or drop rows in existing tables.
for t in $tables; do
  sc=$(awk -v t="$t" '$1 == t { print $2 }' "$counts")
  tc=$(q "$TARGET_DATABASE_URL" "select count(*) from \"$t\"")
  if [ "$tc" != "$sc" ]; then
    echo "Row count for $t changed during the later migrations ($sc -> $tc)."; fail=1
  fi
done
[ "$fail" = 0 ] || { echo "Investigate before switching over. The source is untouched."; exit 1; }
if [ "$(q "$TARGET_DATABASE_URL" "select to_regclass('public.\"Role\"') is not null")" = "t" ]; then
  echo "Users per role on the target:"
  psql "$TARGET_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -c \
    'select r."name" as role, count(u."id") as users from "Role" r left join "User" u on u."roleId" = r."id" group by r."name" order by 1'
fi
echo "All tables copied exactly and the target is on this code's schema. Next: node scripts/upload-proofs-to-supabase.mjs"
