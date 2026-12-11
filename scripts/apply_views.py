"""Aplica sql/00_views.sql no banco local"""
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DB_PATH = ROOT / "local" / "contoso.db"
SQL_FILE = ROOT / "sql" / "00_views.sql"

conn = sqlite3.connect(DB_PATH)
try:
  conn.executescript(SQL_FILE.read_text(encoding="utf-8"))
  conn.commit()
  views = [r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type = 'view'")]
finally:
  conn.close()
