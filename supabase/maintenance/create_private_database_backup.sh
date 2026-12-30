#!/usr/bin/env bash
# Scratch the City: private manual Supabase database export.
# Uses the Supabase CLI's documented backup workflow. No restore or migration.
# The backup can contain confidential account/auth/application data.
# Never paste the connection URI/password or upload the output to GitHub/chat.
set -Eeuo pipefail
umask 077

for cmd in npx python3 docker sha256sum tar; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Required command not available: $cmd"
    exit 1
  fi
done
if ! docker info >/dev/null 2>&1; then
  echo "A running Docker engine is required for the Supabase CLI dump."
  exit 1
fi
if [[ ! -t 0 ]]; then
  echo "Run interactively in your own Codespaces terminal."
  exit 1
fi

# Check the CLI before requesting a password.
npx --yes supabase@latest --version
echo "In Supabase, open Connect and copy a database URI (shared pooler or direct)."
echo "A shared pooler Transaction mode URI will use the same host in Session mode on port 5432."
echo "Leave its [YOUR-PASSWORD] or [YOUR-DATABASE-PASSWORD] placeholder intact."
read -r -s -p "Paste the connection URI template (hidden): " URI_TEMPLATE
printf '\n'
read -r -s -p "Enter your database password (hidden): " DB_PASSWORD
printf '\n'
if [[ -z "$URI_TEMPLATE" || -z "$DB_PASSWORD" ]]; then
  echo "A connection URI template and database password are required."
  exit 1
fi

# Encode the raw password without printing or passing it as a shell argument.
# This avoids errors with special characters such as @, : or /.
DB_URL="$(printf '%s\n%s' "$URI_TEMPLATE" "$DB_PASSWORD" | python3 -c '
import sys
from urllib.parse import quote, urlsplit, urlunsplit, parse_qsl, urlencode
template, password = sys.stdin.read().split("\n", 1)
markers = ("[YOUR-PASSWORD]", "[YOUR-DATABASE-PASSWORD]")
marker = next((m for m in markers if m in template), None)
if marker is None:
    sys.exit("Use a Supabase database URI with its database password placeholder intact.")
uri = template.replace(marker, quote(password, safe=""), 1)
try:
    parts = urlsplit(uri)
    host = parts.hostname or ""
    port = parts.port or 5432
    if parts.scheme not in ("postgresql", "postgres") or not parts.username or parts.password is None:
        sys.exit("Please use a Supabase PostgreSQL database URI.")
    shared_pooler = host.endswith(".pooler.supabase.com")
    direct = host.startswith("db.") and host.endswith(".supabase.co")
    netloc = parts.netloc
    if shared_pooler and port in (5432, 6543):
        if port == 6543:
            # Supabase shared pooler transaction and session modes use the
            # same host and credentials, distinguished by port. Backups use
            # session mode; never run this dump through transaction mode.
            userinfo, separator, _hostport = parts.netloc.rpartition("@")
            if not separator:
                sys.exit("The shared pooler URI must contain database credentials.")
            netloc = f"{userinfo}@{host}:5432"
            print("Using shared pooler session mode on port 5432 for the backup.", file=sys.stderr)
    elif direct and port == 5432:
        print("Using a direct connection; it may need IPv6 from Codespaces.", file=sys.stderr)
    else:
        sys.exit("Use a Supabase shared pooler URI (5432/6543) or direct connection (5432).")
    # The transaction-pooler setting must not be retained when using session
    # mode. Require SSL and preserve other supplied connection parameters.
    params = [(k,v) for k,v in parse_qsl(parts.query, keep_blank_values=True) if k.lower() not in ("sslmode", "pgbouncer")]
    params.append(("sslmode", "require"))
    sys.stdout.write(urlunsplit((parts.scheme, netloc, parts.path, urlencode(params), parts.fragment)))
except ValueError:
    sys.exit("The connection URI is invalid; copy a new database URI template.")
')"
unset URI_TEMPLATE DB_PASSWORD
trap 'unset DB_URL' EXIT

# Save outside the repository. Do not set a repo path as the backup location.
BACKUP_DIR="$(mktemp -d "$HOME/stc-private-backup-$(date -u +%Y%m%d-%H%M%S)-XXXXXX")"
echo "Exporting to a private directory outside GitHub."
echo "Keep the Codespace open until the export completes."

dump_file() {
  local out="$1"
  shift
  echo "Exporting $out..."
  # CLI errors/logs can contain connection details. Keep logs private and
  # report only stage failures; never ask the user to paste raw logs.
  if ! npx --yes supabase@latest db dump --remote="$DB_URL" \
      --file "$BACKUP_DIR/$out" "$@" >"$BACKUP_DIR/$out.log" 2>&1; then
    echo "Export failed at $out. Private log: $BACKUP_DIR/$out.log"
    echo "Do not post this log without removing credentials and connection details."
    exit 1
  fi
  if [[ ! -s "$BACKUP_DIR/$out" ]]; then
    echo "Export produced an empty $out. Stop and review."
    exit 1
  fi
}

# Official Supabase logical backup sequence.
dump_file roles.sql --role-only
dump_file schema.sql
dump_file data.sql --data-only --use-copy \
  -x "storage.buckets_vectors" -x "storage.vector_indexes"
unset DB_URL

(
  cd "$BACKUP_DIR"
  sha256sum roles.sql schema.sql data.sql > SHA256SUMS
  sha256sum -c SHA256SUMS
  tar -czf stc-database-backup.tar.gz roles.sql schema.sql data.sql SHA256SUMS
  tar -tzf stc-database-backup.tar.gz >/dev/null
  chmod 600 stc-database-backup.tar.gz
)
echo "PASS: database export files created and checksums verified."
echo "Private backup archive: $BACKUP_DIR/stc-database-backup.tar.gz"
echo "Download and keep it in a secure location independent of Codespaces."
echo "This archive is sensitive and unencrypted. Do not share or commit it."
echo "This is a logical database export, not a restore test."
echo "Storage file contents and some managed project settings are not included."
