#!/usr/bin/env bash
# Teste les migrations Supabase sur un Postgres local temporaire (pas de Docker).
set -euo pipefail
PGBIN=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)
[ -n "$PGBIN" ] || { echo "Postgres local introuvable"; exit 1; }
DIR=$(mktemp -d)
trap '"$PGBIN/pg_ctl" -D "$DIR/data" stop -m fast >/dev/null 2>&1 || true; rm -rf "$DIR"' EXIT
RUNAS=()
if [ "$(id -u)" = "0" ]; then chown -R postgres "$DIR"; RUNAS=(sudo -u postgres); fi
"${RUNAS[@]}" "$PGBIN/initdb" -D "$DIR/data" -A trust -U postgres >/dev/null
"${RUNAS[@]}" "$PGBIN/pg_ctl" -D "$DIR/data" -o "-k $DIR -p 54329 -c listen_addresses=''" -w start >/dev/null
PSQL=(psql -h "$DIR" -p 54329 -U postgres -v ON_ERROR_STOP=1 -q -X)
"${PSQL[@]}" -c "create database growth_test"
"${PSQL[@]}" -d growth_test -f supabase/tests/stub_supabase.sql
for f in supabase/migrations/*.sql; do "${PSQL[@]}" -d growth_test -f "$f"; done
"${PSQL[@]}" -d growth_test -t -f supabase/tests/rls_test.sql
"${PSQL[@]}" -d growth_test -t -f supabase/tests/collecte_test.sql
"${PSQL[@]}" -d growth_test -t -f supabase/tests/site_test.sql
"${PSQL[@]}" -d growth_test -t -f supabase/tests/scoring_test.sql
"${PSQL[@]}" -d growth_test -t -f supabase/tests/carally_sync_test.sql >/tmp/carally_sync_test.out
tail -1 /tmp/carally_sync_test.out
"${PSQL[@]}" -d growth_test -t -f supabase/tests/campagnes_test.sql
"${PSQL[@]}" -d growth_test -t -f supabase/tests/envoi_manuel_test.sql
"${PSQL[@]}" -d growth_test -t -f supabase/tests/envoi_auto_test.sql
"${PSQL[@]}" -d growth_test -t -f supabase/tests/gmail_test.sql
# Script côté CarAlly (S04) : base séparée, tables CarAlly minimales et fictives.
"${PSQL[@]}" -c "create database carally_test"
"${PSQL[@]}" -d carally_test -f supabase/tests/carally_side_stub.sql
"${PSQL[@]}" -d carally_test -t -f carally-side/growth_export.sql >/dev/null
"${PSQL[@]}" -d carally_test -t -f carally-side/growth_export.sql >/dev/null   # rejouable
"${PSQL[@]}" -d carally_test -t -f supabase/tests/carally_side_test.sql
"${PSQL[@]}" -d carally_test -t -c "set default_transaction_read_only=off" -f carally-side/retour-arriere.sql
"${PSQL[@]}" -d carally_test -t -c "select case when exists (select 1 from pg_roles where rolname='growth_reader') then 'retour arriere KO' else 'retour arriere OK' end"
