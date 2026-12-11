
-- Camada de views: o Painel só enxerga o que está aqui.
-- Valores monetários em USD

DROP VIEW IF EXISTS vw_vendas;
CREATE VIEW vw_vendas AS 
SELECT
	S.OrderKey as pedido,
	s.linenumber as linha,
	substr(s.orderDate, 1, 10) as data,
	cast(substr(s.orderdate, 1, 4) as integer) as ano,
	cast(substr(s.orderdate, 6, 2) as integer) as mes,
	substr(s.orderdate, 1, 7) as ano_mes,
	s.currencycode as moeda_pedido,
	s.customerkey as id_cliente,
	c.Continent as continente_cliente,
	c.CountryFull as pais_cliente,
	s.storekey as id_loja,
	st.countryname as pais_loja,
	st.description as loja,
	p.productname as produto,
	p.brand as marca,
	p.CategoryName as categoria,
	p.subcategoryname as subcategoria,
	s.quantity as quantidade,
	s.quantity * unitprice as receita_bruta,
	s.quantity * netprice as receita,
	s.quantity * unitcost as custo,
	s.quantity * (s.NetPrice - s.UnitCost) as margem
FROM sales s
LEFT JOIN customer c ON c.customerKey = s.customerkey
LEFT JOIN store st on st.storekey = s.storekey
LEFT JOIN product p ON p.productKey = s.Productkey
