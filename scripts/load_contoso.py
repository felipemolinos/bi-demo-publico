"""Carrega todos os CSVs da Contoso (local/contoso_csv) em um banco SQLite (local/contoso.db).

Uso: python scripts/load_contoso.py
Recria o banco do zero a cada execução.
"""
import sqlite3
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
CSV_DIR = ROOT / "local" / "contoso_csv"
DB_PATH = ROOT / "local" / "contoso.db"
CHUNK = 100_000  # linhas por lote, para não estourar a memória em bases maiores


def load_csv(conn, path):
    table = path.stem.lower()
    for enc in ("utf-8-sig", "latin-1"):
        try:
            total = 0
            reader = pd.read_csv(path, chunksize=CHUNK, encoding=enc, low_memory=False)
            for i, chunk in enumerate(reader):
                chunk.to_sql(table, conn, if_exists="replace" if i == 0 else "append", index=False)
                total += len(chunk)
            return table, total, enc
        except UnicodeDecodeError:
            continue  # tenta o próximo encoding (o primeiro lote recria a tabela)
    raise RuntimeError(f"Não consegui ler {path.name}")


def main():
    files = sorted(CSV_DIR.glob("*.csv"))
    if not files:
        raise SystemExit(f"Nenhum CSV encontrado em {CSV_DIR}")

    DB_PATH.unlink(missing_ok=True)  # banco novo a cada execução
    conn = sqlite3.connect(DB_PATH)
    try:
        for path in files:
            table, rows, enc = load_csv(conn, path)
            cols = [r[1] for r in conn.execute(f'PRAGMA table_info("{table}")')]
            print(f"\n{table}  ({rows:,} linhas, encoding {enc})")
            print("  colunas:", ", ".join(cols))
        conn.commit()
    finally:
        conn.close()
    print(f"\nBanco criado em: {DB_PATH}")


if __name__ == "__main__":
    main()
