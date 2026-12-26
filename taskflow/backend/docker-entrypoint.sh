#!/bin/sh
set -eu

echo "Waiting for database to become available..."
python - <<'PY'
import os
import sys
import time

from sqlalchemy import create_engine, text

url = os.environ.get("DATABASE_URL")
if not url:
    print("DATABASE_URL is not set", file=sys.stderr)
    sys.exit(1)

max_attempts = int(os.environ.get("DB_WAIT_ATTEMPTS", "60"))
delay = float(os.environ.get("DB_WAIT_DELAY", "2"))

last_error = None
for attempt in range(1, max_attempts + 1):
    try:
        engine = create_engine(url, pool_pre_ping=True)
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
        engine.dispose()
        print(f"Database is ready (attempt {attempt}/{max_attempts}).")
        break
    except Exception as exc:  # noqa: BLE001 - retry on any connection error
        last_error = exc
        print(
            f"Database is unavailable (attempt {attempt}/{max_attempts}): {exc}",
            file=sys.stderr,
        )
        if attempt < max_attempts:
            time.sleep(delay)
else:
    print(f"Database did not become ready: {last_error}", file=sys.stderr)
    sys.exit(1)
PY

echo "Running database migrations..."
alembic upgrade head

seed_flag="${SEED_DEMO_DATA:-true}"
case "$seed_flag" in
  true|TRUE|True|1|yes|YES|on|ON)
    echo "Seeding demo data (SEED_DEMO_DATA=${seed_flag})..."
    python -m app.seed
    ;;
  *)
    echo "Skipping demo seed (SEED_DEMO_DATA=${seed_flag})."
    ;;
esac

echo "Starting TaskFlow API..."
exec uvicorn app.main:app --host 0.0.0.0 --port 8000
