SELECT
    ano_mes,
    ano,
    mes,
    COALESCE(categoria, 'Sem categoria') as categoria,
    COALESCE(pais_cliente, 'Não informado') as pais,
    ROUND(SUM(receita), 2) as receita,
    ROUND(SUM(custo), 2) as custo,
    ROUND(SUM(margem), 2) as margem,
    SUM(quantidade) as quantidade,
    COUNT(*) as linhas
FROM vw_vendas
GROUP BY ano_mes, ano, mes, categoria, pais_cliente
ORDER BY ano_mes, categoria, pais
