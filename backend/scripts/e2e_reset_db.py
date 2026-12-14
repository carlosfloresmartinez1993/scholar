"""Empties the end-to-end database and leaves it like a fresh install.

Run by the Playwright tests (frontend/e2e) before starting the backend:

    ENV_FILE=../frontend/e2e/.env.e2e uv run python -m scripts.e2e_reset_db

Refuses any database whose name does not end in "_e2e", so it can never empty
the real one.
"""
import asyncio
import subprocess
import sys

import asyncpg

from app.core.config import settings

DB = settings.POSTGRES_DB
if not DB.endswith("_e2e"):
    sys.exit(f"Me niego: la base «{DB}» no es de pruebas (_e2e)")


async def recreate() -> None:
    conn = await asyncpg.connect(
        host=settings.POSTGRES_SERVER, port=settings.POSTGRES_PORT,
        user=settings.POSTGRES_USER, password=settings.POSTGRES_PASSWORD, database="postgres",
    )
    try:
        await conn.execute(f'DROP DATABASE IF EXISTS "{DB}" WITH (FORCE)')
        await conn.execute(f'CREATE DATABASE "{DB}"')
    finally:
        await conn.close()


asyncio.run(recreate())
subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"], check=True)
subprocess.run([sys.executable, "-m", "app.initial_data"], check=True)
print(f"Base «{DB}» lista")
