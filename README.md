# Painel de BI em HTML — demonstração com dados do Contoso

Painel de vendas feito só com HTML, JavaScript e Python, como alternativa leve ao Power BI.
Os dados são **sintéticos**: vêm do [Contoso Data Generator](https://github.com/sql-bi/Contoso-Data-Generator-V2), da SQLBI (código sob licença MIT).
Nenhum dado de cliente real é usado neste repositório.

**Ver o painel:** https://felipemolinos.github.io/bi-demo-publico/

![Painel de vendas](docs/img/painel.png)

## O que o painel mostra

- Indicadores de receita, margem, margem % e unidades, com comparação contra o período anterior e contra o mesmo período do ano anterior.
- Seletor de período em calendário (dia, mês e ano), filtros de categoria e de país do cliente.
- Gráfico mês a mês em barras (receita ou margem), com o melhor mês em verde e o pior em vermelho.
- Rankings de categoria/produto, país do cliente e loja, e um mapa com as 10 maiores lojas.
- Cada gráfico tem uma versão em tabela, para quem precisa dos números exatos.

## Como funciona

```
CSV do Contoso -> SQLite -> views SQL -> extrator Python -> JSONs agregados -> painel HTML
```

1. `scripts/load_contoso.py` carrega os CSVs em um banco SQLite local.
2. `sql/00_views.sql` cria a view `vw_vendas`, que junta vendas, clientes, lojas e produtos.
3. `sql/queries/*.sql` definem os cubos agregados que o painel consome.
4. `scripts/extract.py` roda essas queries e grava `dist/data/*.json`, mais um `meta.json` com data e status da extração.
5. `web/index.html` e `web/app.js` leem os JSONs e desenham o painel (gráficos em [Apache ECharts](https://echarts.apache.org/)).

O painel só recebe dados já agregados. Não há banco, usuário ou senha no navegador.

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `scripts/` | carga dos CSVs, aplicação das views e extrator |
| `sql/` | view principal e queries dos cubos |
| `web/` | código-fonte do painel (HTML e JavaScript) |
| `docs/` | cópia publicada no GitHub Pages |
| `local/` | CSVs e banco SQLite (fora do Git) |
| `dist/` | saída local da extração (fora do Git) |

## Como rodar

Pré-requisitos: Python 3.12 e Git.

```bash
python -m venv .venv
source .venv/Scripts/activate        # Windows com Git Bash
pip install -r requirements.txt

# coloque os CSVs do Contoso em local/contoso_csv/
python scripts/load_contoso.py
python scripts/apply_views.py
python scripts/extract.py

cp web/index.html web/app.js dist/
cd dist
python -m http.server 8000           # abra http://localhost:8000
```

Para atualizar a versão publicada:

```bash
cp -r dist/* docs/
git add docs && git commit -m "Atualiza painel" && git push
```

## Segurança

- Credenciais de banco ficam em `.env` (fora do Git) e, na automação, em segredos do GitHub.
- Dados de clientes reais **não** são publicados aqui. Painéis de cliente ficam em repositórios privados, com acesso controlado.
- Esta demo é pública de propósito: só contém dados fictícios agregados.

## Créditos

Dados fictícios gerados com o [Contoso Data Generator V2](https://github.com/sql-bi/Contoso-Data-Generator-V2) (SQLBI).
Gráficos: [Apache ECharts](https://echarts.apache.org/). Mapa-múndi: GeoJSON distribuído com o ECharts.

Feito por Felipe Molinos — [FMS Soluções](https://www.fmssolucoes.com/).
