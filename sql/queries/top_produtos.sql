SELECT
    produto,
    marca,
    categoria,
    ROUND(SUM(receita), 2) as receita,
    ROUND(SUM(margem), 2) as margem,
    SUM(quantidade) as quantidade
FROM vw_vendas
GROUP BY produto, marca, categoria
ORDER BY receita DESC
LIMIT 20
