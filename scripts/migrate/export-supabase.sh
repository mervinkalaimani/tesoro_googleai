#!/usr/bin/env bash
# One-off: export everything needed to move off Supabase into .migration/ (gitignored).
# Asks for the DB password; nothing is stored. Run: bash scripts/migrate/export-supabase.sh
set -euo pipefail
REF=matekrbcflojjooswoha
OUT=.migration; mkdir -p "$OUT/files"
read -rsp "Supabase database password: " PGPASSWORD; echo; export PGPASSWORD
# Direct host is IPv6-only; the session pooler works everywhere. Region from Supabase > Connect.
HOST=${SUPABASE_DB_HOST:-aws-0-ap-southeast-1.pooler.supabase.com}
URL="postgresql://postgres.$REF@$HOST:5432/postgres"

# 1. public schema + data, minus the dated backup/snapshot tables
pg_dump "$URL" --schema=public --no-owner --no-privileges \
  --exclude-table='public.*backup*' --exclude-table='public.*snapshot*' \
  --exclude-table=public.tesoro_raw_id_plan --exclude-table=public.tesoro_catalog_standalone_before_reset \
  -f "$OUT/public.sql"

# 2. users for the Clerk import (contains password hashes: keep local)
psql "$URL" -c "\copy (select u.id,u.email,u.phone,u.encrypted_password,u.email_confirmed_at,u.raw_user_meta_data,u.created_at,(select string_agg(provider,',') from auth.identities i where i.user_id=u.id) providers from auth.users u) to '$OUT/users.csv' csv header"

# 3. storage object list, then download the files (buckets are public-read)
psql "$URL" -c "\copy (select bucket_id,name from storage.objects) to '$OUT/objects.csv' csv header"
tail -n +2 "$OUT/objects.csv" | while IFS=, read -r b n; do
  n=${n%\"}; n=${n#\"}; mkdir -p "$OUT/files/$b/$(dirname "$n")"
  curl -sfL "https://$REF.supabase.co/storage/v1/object/public/$b/$n" -o "$OUT/files/$b/$n" || echo "MISSING $b/$n"
done
echo "Done: $(wc -l < "$OUT/objects.csv") objects listed, dumps in $OUT/"
