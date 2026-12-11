-- Cubo diário: uma linha por dia x categoria x país x continente do cliente.
-- O painel soma e filtra isso no navegador (período, categoria, país).
SELECT
    data,
    COALESCE(categoria, 'Sem categoria')            AS categoria,
    COALESCE(pais_cliente, 'Não informado')         AS pais,
    COALESCE(continente_cliente, 'Não informado')   AS continente,
    ROUND(SUM(receita), 2)                          AS receita,
    ROUND(SUM(custo), 2)                            AS custo,
    SUM(quantidade)                                 AS quantidade
FROM vw_vendas
GROUP BY data, categoria, pais_cliente, continente_cliente
ORDER BY data, categoria, pais;
