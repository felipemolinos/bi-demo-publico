"""Roda as consultas de sql/queries/*.sql e grava um JSON por consulta em dist/data/.

Uso: python scripts/extract.py
Em caso de falha numa consulta, mantém o último JSON bom e marca o erro no meta.json.
"""
import json
import os
import time
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd
from sqlalchemy import create_engine, text

ROOT = Path(__file__).resolve().parent.parent
QUERIES = ROOT / "sql" / "queries"
OUT = ROOT / "dist" / "data"
DB_URL = os.environ.get("DB_URL", f"sqlite:///{(ROOT / 'local' / 'contoso.db').as_posix()}")

def main():
    OUT.mkdir(parents=True, exist_ok=True)
    engine = create_engine(DB_URL)
    meta = {"updadet_at": datetime.now(timezone.utc).isoformat(), "status": "ok", "queries": {}}

    for sql_file in sorted(QUERIES.glob("*.sql")):
        name = sql_file.stem
        t0 = time.time()
        try:
            df = pd.read_sql(text(sql_file.read_text(encoding="utf-8")), engine)
            tmp = OUT /f"{name}.json.tmp"
            df.to_json(tmp, orient="records", force_ascii=False)
            tmp.replace(OUT / f"{name}.json") #escrita atômica
            meta ["queries"][name] = {"rows": len(df), "secs": round(time.time() - t0, 2)}
        except Exception as exc:
            meta["status"] = "parcial"
            meta["queries"][name] = {"error": str(exc)[:200]}

    (OUT / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(meta, ensure_ascii=False, indent=2))
    if meta["status"] != "ok":
        raise SystemExit(1) #faz o GitHub Actions marcar a exceução como falha


if __name__ == "__main__":
    main()
