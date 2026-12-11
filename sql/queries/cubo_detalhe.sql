-- Cubo de detalhe: dia x produto x loja x categoria x país do cliente.
-- Alimenta os rankings de produtos e lojas, que respondem aos filtros do painel.
SELECT
    data,
    COALESCE(produto, 'Sem produto')           AS produto,
    COALESCE(categoria, 'Sem categoria')       AS categoria,
    COALESCE(loja, 'Online')                   AS loja,
    COALESCE(pais_loja, 'Não informado')       AS pais_loja,
    COALESCE(pais_cliente, 'Não informado')    AS pais,
    ROUND(SUM(receita), 2)                     AS receita,
    ROUND(SUM(custo), 2)                       AS custo,
    SUM(quantidade)                            AS quantidade
FROM vw_vendas
GROUP BY data, produto, categoria, loja, pais_loja, pais_cliente
ORDER BY data, produto;
