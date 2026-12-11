(function () {
  "use strict";

  // ---- Configuração ----------------------------------------------------
  // Alerta de dados antigos. Em produção (extração agendada) use 30. Nesta demo estática,
  // os dados não se atualizam sozinhos, então o alerta fica praticamente desligado.
  const STALE_HOURS = 24 * 3650;

  // ---- Formatação ------------------------------------------------------
  const nfCompact = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });
  const nfInt = new Intl.NumberFormat("pt-BR");
  const nfDec1 = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const nfUsd = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
  const nfPct = new Intl.NumberFormat("pt-BR", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const MESES_LONGOS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const DIAS_SEMANA = ["D", "S", "T", "Q", "Q", "S", "S"];

  const usdCompact = (v) => "US$ " + nfCompact.format(v);
  const usd = (v) => nfUsd.format(v);
  const pad = (n) => String(n).padStart(2, "0");
  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // ---- Datas (texto ISO "AAAA-MM-DD", sempre em UTC para evitar problema de fuso) ----
  const D = {
    parse: (s) => { const p = s.split("-").map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])); },
    iso: (dt) => dt.toISOString().slice(0, 10),
    add: (s, n) => { const dt = D.parse(s); dt.setUTCDate(dt.getUTCDate() + n); return D.iso(dt); },
    first: (y, m) => y + "-" + pad(m) + "-01",
    last: (y, m) => D.iso(new Date(Date.UTC(y, m, 0))),
    diff: (a, b) => Math.round((D.parse(b) - D.parse(a)) / 864e5),
    br: (s) => s.split("-").reverse().join("/"),
    shiftYear: (s, n) => {
      const dt = D.parse(s);
      const m = dt.getUTCMonth();
      dt.setUTCFullYear(dt.getUTCFullYear() + n);
      if (dt.getUTCMonth() !== m) dt.setUTCDate(0); // 29/02 -> 28/02
      return D.iso(dt);
    },
  };
  const rotMes = (y, m) => MESES[m - 1] + "/" + String(y).slice(2);
  const ym = (s) => s.split("-").slice(0, 2).map(Number); // [ano, mes]

  // ---- Estado ----------------------------------------------------------
  const state = { range: null, categoria: "todas", pais: "todos", metrica: "receita", agrupa: "categoria" };
  let cubo = [];
  let produtos = [];
  let detalhe = [];
  let mapaOk = false;
  let centroMapa = null; // centro (lon, lat) das lojas desenhadas
  let ultimoMapa = null; // argumentos do último desenho do mapa (para redesenhar ao redimensionar)
  let meta = {};
  let limites = { min: "", max: "" };
  const charts = {};
  const $ = (id) => document.getElementById(id);
  const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function botao(cls, text, onclick, attrs) {
    const b = el("button", cls, text);
    b.type = "button";
    b.addEventListener("click", onclick);
    if (attrs) Object.keys(attrs).forEach((k) => b.setAttribute(k, attrs[k]));
    return b;
  }
  // monta um texto com trechos em negrito: ["texto ", {b: "negrito"}, " mais texto"]
  function escreve(elemento, partes) {
    elemento.textContent = "";
    partes.forEach((p) => {
      if (typeof p === "string") elemento.appendChild(document.createTextNode(p));
      else elemento.appendChild(el("strong", "", p.b));
    });
  }

  // ---- Carga dos dados -------------------------------------------------
  async function getJson(nome, versao) {
    const r = await fetch("data/" + nome + ".json?v=" + encodeURIComponent(versao), { cache: "no-store" });
    if (!r.ok) throw new Error(nome + ".json: HTTP " + r.status);
    return r.json();
  }

  async function init() {
    try {
      const mr = await fetch("data/meta.json", { cache: "no-store" });
      if (!mr.ok) throw new Error("meta.json: HTTP " + mr.status);
      meta = await mr.json();
      const v = meta.updated_at || Date.now();
      const res = await Promise.all([getJson("cubo_vendas", v), getJson("top_produtos", v), getJson("cubo_detalhe", v)]);
      cubo = res[0];
      produtos = res[1];
      detalhe = res[2];
      if (!cubo.length) throw new Error("cubo_vendas.json vazio");
      if (!cubo[0].data) throw new Error("o cubo precisa ser diário (coluna data). Rode o extrator de novo");
    } catch (e) {
      const box = $("erro");
      box.style.display = "block";
      box.textContent =
        "Não foi possível carregar os dados (" + e.message + "). Rode python scripts/extract.py " +
        "e abra o painel por um servidor (por exemplo, python -m http.server dentro da pasta dist), " +
        "e não clicando duas vezes no arquivo.";
      $("updated").textContent = "Sem dados";
      return;
    }
    mapaOk = await carregarMapa();
    mostrarAtualizacao();
    calcularLimites();
    escolherPeriodoInicial();
    montarFiltros();
    montarPicker();
    montarSeletorMetrica();
    ["c-mensal", "c-topprod", "c-pais", "c-loja", "c-mapa"].forEach((id) => (charts[id] = echarts.init($(id))));
    let tResize = null;
    window.addEventListener("resize", () => {
      Object.values(charts).forEach((c) => c.resize());
      clearTimeout(tResize);
      tResize = setTimeout(() => { if (ultimoMapa) renderMapa.apply(null, ultimoMapa); }, 160);
    });
    ligarZoomMapa();
    render();
  }

  function mostrarAtualizacao() {
    const elemento = $("updated");
    const quando = new Date(meta.updated_at);
    const texto = quando.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
    const horas = (Date.now() - quando.getTime()) / 36e5;
    let msg = "Atualizado em " + texto;
    if (meta.status && meta.status !== "ok") msg += " · atualização parcial";
    if (horas > STALE_HOURS) {
      msg = "⚠ Dados com mais de " + STALE_HOURS + " h · " + msg;
      elemento.classList.add("stale");
    }
    elemento.textContent = msg;
  }

  function calcularLimites() {
    let min = cubo[0].data;
    let max = cubo[0].data;
    cubo.forEach((r) => {
      if (r.data < min) min = r.data;
      if (r.data > max) max = r.data;
    });
    limites = { min: min, max: max };
  }

  // Padrão: mês atual. Se não houver dados nele, usa o último mês com dados e avisa.
  function escolherPeriodoInicial() {
    const hoje = new Date();
    const y = hoje.getFullYear();
    const m = hoje.getMonth() + 1;
    const ini = D.first(y, m);
    const fim = D.last(y, m);
    const aviso = $("p-aviso");
    if (limites.min <= fim && limites.max >= ini) {
      state.range = { start: ini, end: fim };
      aviso.hidden = true;
    } else {
      const u = ym(limites.max);
      state.range = { start: D.first(u[0], u[1]), end: D.last(u[0], u[1]) };
      aviso.hidden = false;
      aviso.textContent =
        "Não há dados em " + MESES_LONGOS[m - 1] + " de " + y + ". Mostrando o último mês disponível (dados até " + D.br(limites.max) + ").";
    }
  }

  // ---- Filtros de categoria e país ---------------------------------------
  function opcoes(select, valorTodos, rotuloTodos, valores) {
    select.textContent = "";
    [[valorTodos, rotuloTodos]].concat(valores.map((v) => [String(v), String(v)])).forEach((par) => {
      const o = document.createElement("option");
      o.value = par[0];
      o.textContent = par[1];
      select.appendChild(o);
    });
  }

  function montarFiltros() {
    const unicos = (campo) => [...new Set(cubo.map((r) => r[campo]))].sort();
    opcoes($("f-categoria"), "todas", "Todas as categorias", unicos("categoria"));
    opcoes($("f-pais"), "todos", "Todos os países", unicos("pais"));
    $("f-categoria").addEventListener("change", (e) => { state.categoria = e.target.value; render(); });
    $("f-pais").addEventListener("change", (e) => { state.pais = e.target.value; render(); });
  }

  function passaFiltros(r) {
    return (state.categoria === "todas" || r.categoria === state.categoria) &&
           (state.pais === "todos" || r.pais === state.pais);
  }

  // ---- Seletor de período (calendário) -----------------------------------
  const pk = { view: "dias", cy: 0, cm: 0, draft: null, aberto: false };

  function isMesInteiro(r) {
    const p = ym(r.start);
    return r.start === D.first(p[0], p[1]) && r.end === D.last(p[0], p[1]);
  }

  function descreverPeriodo(r) {
    if (isMesInteiro(r)) {
      const p = ym(r.start);
      return MESES_LONGOS[p[1] - 1] + " de " + p[0];
    }
    if (r.start === r.end) return D.br(r.start);
    return D.br(r.start) + " – " + D.br(r.end);
  }

  function atualizarBotaoPeriodo() {
    const txt = descreverPeriodo(state.range);
    $("p-btn-text").textContent = txt;
    $("periodo-txt").textContent = "Período: " + txt;
  }

  function aplicarPeriodo(a, b) {
    state.range = { start: a, end: b };
    $("p-aviso").hidden = true;
    fecharPicker();
    render();
  }

  function abrirPicker() {
    const fim = ym(state.range.end);
    pk.aberto = true;
    pk.view = "dias";
    pk.draft = null;
    pk.cy = fim[0];
    pk.cm = fim[1];
    $("p-pop").hidden = false;
    $("p-btn").setAttribute("aria-expanded", "true");
    desenharPicker();
  }

  function fecharPicker() {
    pk.aberto = false;
    pk.draft = null;
    $("p-pop").hidden = true;
    $("p-btn").setAttribute("aria-expanded", "false");
  }

  function montarPicker() {
    $("p-btn").addEventListener("click", () => (pk.aberto ? fecharPicker() : abrirPicker()));
    // composedPath() guarda o caminho do clique mesmo se o botão clicado já foi redesenhado
    document.addEventListener("click", (e) => {
      if (pk.aberto && !e.composedPath().includes(document.querySelector(".periodo"))) fecharPicker();
    });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && pk.aberto) fecharPicker(); });
  }

  function desenharPicker() {
    const raiz = $("p-pop");
    raiz.textContent = "";
    if (pk.view === "dias") desenharDias(raiz);
    else if (pk.view === "meses") desenharMeses(raiz);
    else desenharAnos(raiz);
  }

  function mudarMes(delta) {
    pk.cm += delta;
    if (pk.cm < 1) { pk.cm = 12; pk.cy -= 1; }
    if (pk.cm > 12) { pk.cm = 1; pk.cy += 1; }
    desenharPicker();
  }

  function clicarDia(iso) {
    if (!pk.draft) { pk.draft = iso; desenharPicker(); return; }
    let a = pk.draft;
    let b = iso;
    if (b < a) { const t = a; a = b; b = t; }
    aplicarPeriodo(a, b);
  }

  function desenharDias(raiz) {
    const cab = el("div", "cal-head");
    cab.appendChild(botao("cal-nav", "‹", () => mudarMes(-1), { "aria-label": "Mês anterior" }));
    cab.appendChild(botao("cal-title", MESES_LONGOS[pk.cm - 1] + " " + pk.cy, () => { pk.view = "meses"; desenharPicker(); }));
    cab.appendChild(botao("cal-nav", "›", () => mudarMes(1), { "aria-label": "Próximo mês" }));
    raiz.appendChild(cab);

    const sem = el("div", "cal-grid cal-week");
    DIAS_SEMANA.forEach((d) => sem.appendChild(el("span", "", d)));
    raiz.appendChild(sem);

    const grade = el("div", "cal-grid");
    const vazios = new Date(Date.UTC(pk.cy, pk.cm - 1, 1)).getUTCDay();
    for (let i = 0; i < vazios; i++) grade.appendChild(el("span"));
    const ultimo = new Date(Date.UTC(pk.cy, pk.cm, 0)).getUTCDate();
    const sel = pk.draft ? { start: pk.draft, end: pk.draft } : state.range;
    for (let d = 1; d <= ultimo; d++) {
      const iso = pk.cy + "-" + pad(pk.cm) + "-" + pad(d);
      const b = botao("day", String(d), () => clicarDia(iso));
      if (iso < limites.min || iso > limites.max) b.disabled = true;
      if (iso >= sel.start && iso <= sel.end) b.classList.add("in");
      if (iso === sel.start || iso === sel.end) b.classList.add("edge");
      grade.appendChild(b);
    }
    raiz.appendChild(grade);

    if (pk.draft) raiz.appendChild(el("p", "cal-hint", "Agora escolha o dia final (ou clique no mesmo dia)."));
    else raiz.appendChild(el("p", "cal-hint", "Clique no dia inicial e depois no dia final."));

    const rodape = el("div", "cal-foot");
    rodape.appendChild(botao("preset", "Mês inteiro", () => aplicarPeriodo(D.first(pk.cy, pk.cm), D.last(pk.cy, pk.cm))));
    rodape.appendChild(botao("preset", "Ano inteiro", () => aplicarPeriodo(pk.cy + "-01-01", pk.cy + "-12-31")));
    rodape.appendChild(botao("preset", "Todo o período", () => aplicarPeriodo(limites.min, limites.max)));
    raiz.appendChild(rodape);
  }

  function desenharMeses(raiz) {
    const cab = el("div", "cal-head");
    cab.appendChild(botao("cal-nav", "‹", () => { pk.cy -= 1; desenharPicker(); }, { "aria-label": "Ano anterior" }));
    cab.appendChild(botao("cal-title", String(pk.cy), () => { pk.view = "anos"; desenharPicker(); }));
    cab.appendChild(botao("cal-nav", "›", () => { pk.cy += 1; desenharPicker(); }, { "aria-label": "Próximo ano" }));
    raiz.appendChild(cab);
    const grade = el("div", "cal-months");
    for (let m = 1; m <= 12; m++) {
      const b = botao("mes", MESES[m - 1], () => { pk.cm = m; pk.view = "dias"; desenharPicker(); });
      if (D.last(pk.cy, m) < limites.min || D.first(pk.cy, m) > limites.max) b.disabled = true;
      if (m === pk.cm) b.classList.add("atual");
      grade.appendChild(b);
    }
    raiz.appendChild(grade);
  }

  function desenharAnos(raiz) {
    const cab = el("div", "cal-head");
    cab.appendChild(botao("cal-title", "Escolha o ano", () => { pk.view = "meses"; desenharPicker(); }));
    raiz.appendChild(cab);
    const grade = el("div", "cal-years");
    const y0 = ym(limites.min)[0];
    const y1 = ym(limites.max)[0];
    for (let y = y0; y <= y1; y++) {
      const b = botao("ano", String(y), () => { pk.cy = y; pk.view = "meses"; desenharPicker(); });
      if (y === pk.cy) b.classList.add("atual");
      grade.appendChild(b);
    }
    raiz.appendChild(grade);
  }

  // ---- Somas por período -------------------------------------------------
  function somarPeriodo(start, end) {
    let receita = 0, custo = 0, quantidade = 0, n = 0;
    for (const r of cubo) {
      if (r.data < start || r.data > end || !passaFiltros(r)) continue;
      receita += r.receita; custo += r.custo; quantidade += r.quantidade; n++;
    }
    return { receita: receita, custo: custo, margem: receita - custo, quantidade: quantidade, n: n };
  }

  function periodosComparacao(r) {
    const yoyBase = { start: D.shiftYear(r.start, -1), end: D.shiftYear(r.end, -1) };
    if (isMesInteiro(r)) {
      const p = ym(r.start);
      const py = p[1] === 1 ? p[0] - 1 : p[0];
      const pm = p[1] === 1 ? 12 : p[1] - 1;
      return {
        prev: { start: D.first(py, pm), end: D.last(py, pm), rotulo: rotMes(py, pm) },
        yoy: Object.assign(yoyBase, { rotulo: rotMes(p[0] - 1, p[1]) }),
      };
    }
    const n = D.diff(r.start, r.end) + 1;
    const fimPrev = D.add(r.start, -1);
    return {
      prev: { start: D.add(fimPrev, -(n - 1)), end: fimPrev, rotulo: "período anterior" },
      yoy: Object.assign(yoyBase, { rotulo: "mesmo período do ano anterior" }),
    };
  }

  // ---- KPIs ------------------------------------------------------------
  function rel(atual, base) {
    if (!base) return null;
    const v = (atual - base) / base;
    return { valor: v, texto: nfPct.format(Math.abs(v)) };
  }

  function linhaDelta(elemento, d, rotulo) {
    elemento.textContent = "";
    if (d === null) { elemento.textContent = "— sem dados em " + rotulo; return; }
    const chg = el("span", "chg " + (d.valor >= 0 ? "up" : "down"), (d.valor >= 0 ? "▲ +" : "▼ ") + d.texto);
    elemento.appendChild(chg);
    elemento.appendChild(document.createTextNode(" vs. " + rotulo));
  }

  function kpi(id, valorTexto, d1, r1, d2, r2) {
    const card = $(id);
    card.querySelector(".value").textContent = valorTexto;
    linhaDelta(card.querySelector(".d1"), d1, r1);
    linhaDelta(card.querySelector(".d2"), d2, r2);
  }

  function renderKpis() {
    const r = state.range;
    const comp = periodosComparacao(r);
    const cur = somarPeriodo(r.start, r.end);
    const prev = somarPeriodo(comp.prev.start, comp.prev.end);
    const yoy = somarPeriodo(comp.yoy.start, comp.yoy.end);
    const pct = (s) => (s.receita ? s.margem / s.receita : null);
    const pp = (a, b) => {
      if (a === null || b === null) return null;
      const v = (a - b) * 100;
      return { valor: v, texto: nfDec1.format(Math.abs(v)) + " p.p." };
    };
    const defs = [
      ["k-receita", usd(cur.receita), (s) => rel(cur.receita, s.receita)],
      ["k-margem", usd(cur.margem), (s) => rel(cur.margem, s.margem)],
      ["k-margempct", pct(cur) === null ? "—" : nfPct.format(pct(cur)), (s) => pp(pct(cur), pct(s))],
      ["k-qtd", nfInt.format(cur.quantidade), (s) => rel(cur.quantidade, s.quantidade)],
    ];
    defs.forEach((d) => kpi(d[0], d[1], d[2](prev), comp.prev.rotulo, d[2](yoy), comp.yoy.rotulo));
  }

  // ---- Tabela (gêmea de cada gráfico) -------------------------------------
  function tabela(elemento, colunas, linhas) {
    elemento.textContent = "";
    const thead = document.createElement("thead");
    const trh = document.createElement("tr");
    colunas.forEach((c) => {
      const th = el("th", c.num ? "num" : "", c.titulo);
      trh.appendChild(th);
    });
    thead.appendChild(trh);
    elemento.appendChild(thead);
    const tbody = document.createElement("tbody");
    linhas.forEach((l) => {
      const tr = document.createElement("tr");
      colunas.forEach((c) => {
        const v = l[c.campo];
        tr.appendChild(el("td", c.num ? "num" : "", c.fmt ? c.fmt(v) : v === null || v === undefined ? "—" : v));
      });
      tbody.appendChild(tr);
    });
    elemento.appendChild(tbody);
  }

  // ---- Opções comuns dos gráficos ---------------------------------------
  function tooltipBase() {
    return {
      backgroundColor: "rgba(255,255,255,0.96)",
      borderColor: cssVar("--axis"),
      borderWidth: 1,
      textStyle: { color: cssVar("--ink"), fontSize: 13 },
      extraCssText: "box-shadow:0 6px 20px rgba(40,60,120,0.15);border-radius:10px;",
    };
  }

  function eixoValor(extra) {
    return Object.assign(
      {
        type: "value",
        axisLabel: { color: cssVar("--ink-2"), formatter: (v) => nfCompact.format(v) },
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { lineStyle: { color: cssVar("--grid"), width: 1, type: "solid" } },
      },
      extra || {}
    );
  }

  // ---- Gráfico mensal (ano do período selecionado) -------------------------
  function agregarAno(ano) {
    const m = Array.from({ length: 12 }, () => ({ receita: 0, custo: 0, margem: 0, n: 0 }));
    const ini = ano + "-01-01";
    const fim = ano + "-12-31";
    for (const r of cubo) {
      if (r.data < ini || r.data > fim || !passaFiltros(r)) continue;
      const i = Number(r.data.slice(5, 7)) - 1;
      m[i].receita += r.receita; m[i].custo += r.custo; m[i].n++;
    }
    m.forEach((o) => { o.margem = o.receita - o.custo; });
    return m;
  }

  function montarSeletorMetrica() {
    const troca = (metrica) => {
      state.metrica = metrica;
      $("m-receita").setAttribute("aria-pressed", String(metrica === "receita"));
      $("m-margem").setAttribute("aria-pressed", String(metrica === "margem"));
      renderMensal();
    };
    $("m-receita").addEventListener("click", () => troca("receita"));
    $("m-margem").addEventListener("click", () => troca("margem"));
    $("b-categoria").addEventListener("click", () => { state.agrupa = "categoria"; renderBarras(); });
    $("b-produto").addEventListener("click", () => { state.agrupa = "produto"; renderBarras(); });
  }

  function renderMensal() {
    const ano = Number(state.range.end.slice(0, 4));
    const m = agregarAno(ano);
    const labels = MESES.map((x) => x + "/" + String(ano).slice(2));
    const modoMargem = state.metrica === "margem";
    const chave = modoMargem ? "margem" : "receita";
    const cor = modoMargem ? cssVar("--s2") : cssVar("--s1");
    const ink = cssVar("--ink");
    const ink2 = cssVar("--ink-2");
    const surface = "#ffffff";

    const idx = m.map((o, i) => i).filter((i) => m[i].n > 0);
    const vals = m.map((o) => (o.n > 0 ? o[chave] : null));
    const pcts = m.map((o) => (o.n > 0 && o.receita ? o.margem / o.receita : null));
    let imax = -1;
    let imin = -1;
    if (idx.length >= 2) {
      imax = idx.reduce((a, i) => (m[i][chave] > m[a][chave] ? i : a), idx[0]);
      imin = idx.reduce((a, i) => (m[i][chave] < m[a][chave] ? i : a), idx[0]);
    }

    // título e frase de destaque
    $("t-mensal-titulo").textContent = (modoMargem ? "Margem" : "Receita") + " por mês em " + ano;
    const insight = $("t-mensal-insight");
    if (imax < 0) {
      insight.textContent = "Sem meses suficientes com dados em " + ano + " para comparar.";
    } else if (!modoMargem) {
      escreve(insight, [
        "O mês de maior venda é ", { b: labels[imax] }, " com ", { b: usd(m[imax].receita) },
        ", e o pior mês em vendas é ", { b: labels[imin] }, " com ", { b: usd(m[imin].receita) }, ".",
      ]);
    } else {
      escreve(insight, [
        "Na margem, o melhor mês é ", { b: labels[imax] }, " (", { b: usd(m[imax].margem) }, ", ", { b: nfPct.format(pcts[imax]) },
        " da receita) e o pior é ", { b: labels[imin] }, " (", { b: usd(m[imin].margem) }, ", ", { b: nfPct.format(pcts[imin]) }, " da receita).",
      ]);
    }

    const maxVals = Math.max.apply(null, vals.filter((v) => v !== null).concat([0]));
    const bonito = (v) => {
      if (!(v > 0)) return 1;
      const passo = Math.pow(10, Math.floor(Math.log10(v))) / 2;
      return Math.ceil((v * 1.08) / passo) * passo;
    };
    const topo0 = bonito(maxVals);

    const pontos = () => ({
      symbol: "circle",
      symbolSize: 1,
      silent: true,
      itemStyle: { color: "transparent" },
      label: {
        show: true, color: ink, fontSize: 12, fontWeight: 600, position: "top", offset: [0, -2],
        formatter: (p) => usdCompact(p.value),
      },
      data: imax < 0 ? [] : [
        { name: "Maior", coord: [labels[imax], vals[imax]], value: vals[imax] },
        { name: "Menor", coord: [labels[imin], vals[imin]], value: vals[imin] },
      ],
    });

    const formatter = (ps) => {
      const lista = ps.filter((p) => p.value !== null && p.value !== undefined);
      if (!lista.length) return "";
      let h = '<div style="color:' + ink2 + ';margin-bottom:4px">' + esc(lista[0].axisValueLabel) + "</div>";
      lista.forEach((p) => {
        const txt = p.seriesName.indexOf("Margem %") === 0 ? nfPct.format(p.value) : usd(p.value);
        h += '<div style="display:flex;align-items:center;gap:8px">' +
          '<span style="display:inline-block;width:12px;height:2px;background:' + p.color + '"></span>' +
          "<strong>" + esc(txt) + '</strong><span style="color:' + ink2 + '">' + esc(p.seriesName) + "</span></div>";
      });
      return h;
    };

    const eixoX = (gridIndex, mostrarRotulos) => ({
      gridIndex: gridIndex, type: "category", data: labels, boundaryGap: true,
      axisLabel: { show: mostrarRotulos, color: ink2, hideOverlap: true },
      axisLine: { lineStyle: { color: cssVar("--axis") } },
      axisTick: { show: false },
    });

    // barras: neutras, com o melhor mês em verde e o pior em vermelho
    const VERDE = "#1f9d6b";
    const VERMELHO = "#d1495b";
    const NEUTRO = "#a9bbd1";
    const MARINHO = "#1b2f5b";
    const dadosBarras = vals.map((v, i) => ({
      value: v,
      itemStyle: { color: i === imax ? VERDE : i === imin ? VERMELHO : NEUTRO, borderRadius: [3, 3, 0, 0] },
    }));
    const serieBarras = (nome, extra) => Object.assign({
      name: nome, type: "bar", xAxisIndex: 0, yAxisIndex: 0, data: dadosBarras,
      barMaxWidth: 56, barCategoryGap: "22%",
      itemStyle: { color: NEUTRO },
      markPoint: pontos(),
    }, extra || {});
    const tooltipMes = Object.assign(tooltipBase(), {
      trigger: "axis",
      axisPointer: { type: "shadow", shadowStyle: { color: "rgba(22,32,46,0.05)" } },
      formatter: formatter,
    });

    let opcao;
    if (!modoMargem) {
      opcao = {
        animation: false,
        grid: [{ left: 56, right: 24, top: 44, bottom: 32 }],
        tooltip: tooltipMes,
        xAxis: [eixoX(0, true)],
        yAxis: [eixoValor({ gridIndex: 0, min: 0, max: topo0 })],
        series: [serieBarras("Receita")],
      };
    } else {
      const pctsOk = pcts.filter((v) => v !== null);
      const lo = pctsOk.length ? Math.min.apply(null, pctsOk) : 0;
      const hi = pctsOk.length ? Math.max.apply(null, pctsOk) : 1;
      const passoP = 0.002; // arredonda os limites para o eixo ter ticks regulares
      let minP = Math.floor((lo - ((hi - lo) * 0.25 || 0.005)) / passoP) * passoP;
      let maxP = Math.ceil((hi + ((hi - lo) * 0.25 || 0.005)) / passoP) * passoP;
      const nInt = 4;
      const intP = Math.ceil((maxP - minP) / nInt / passoP) * passoP;
      maxP = minP + intP * nInt;
      opcao = {
        animation: false,
        legend: {
          top: 0, left: 0, icon: "roundRect", itemWidth: 14, itemHeight: 6,
          textStyle: { color: ink },
          data: ["Margem (US$)", "Margem % (eixo à direita)"],
        },
        grid: [{ left: 56, right: 56, top: 52, bottom: 32 }],
        tooltip: tooltipMes,
        xAxis: [eixoX(0, true)],
        yAxis: [
          eixoValor({ gridIndex: 0, min: 0, max: topo0 }),
          eixoValor({
            gridIndex: 0, position: "right", min: minP, max: maxP, interval: intP,
            splitLine: { show: false },
            axisLabel: { color: ink2, formatter: (v) => nfPct.format(v) },
          }),
        ],
        series: [
          serieBarras("Margem (US$)"),
          {
            name: "Margem % (eixo à direita)", type: "line", xAxisIndex: 0, yAxisIndex: 1, data: pcts,
            smooth: 0.5, showSymbol: true, symbolSize: 6, z: 5,
            lineStyle: { width: 2, color: MARINHO, cap: "round", join: "round" },
            itemStyle: { color: MARINHO, borderColor: surface, borderWidth: 2 },
          },
        ],
      };
    }
    charts["c-mensal"].setOption(opcao, true);

    tabela(
      $("t-mensal"),
      [
        { titulo: "Mês", campo: "mes" },
        { titulo: "Receita", campo: "receita", num: true, fmt: (v) => (v === null ? "—" : usd(v)) },
        { titulo: "Margem", campo: "margem", num: true, fmt: (v) => (v === null ? "—" : usd(v)) },
        { titulo: "Margem %", campo: "pct", num: true, fmt: (v) => (v === null ? "—" : nfPct.format(v)) },
      ],
      m.map((o, i) => ({ mes: labels[i], receita: o.n ? o.receita : null, margem: o.n ? o.margem : null, pct: pcts[i] }))
    );
  }


  // ---- Mapa das lojas --------------------------------------------------------
  const MAPA_URL = "https://cdn.jsdelivr.net/npm/echarts@4.9.0/map/json/world.json";
  // centro aproximado de cada país (longitude, latitude) e raio para espalhar lojas do mesmo país
  const PAISES = {
    "United States": [-98.6, 39.8, 6], "Canada": [-100, 56, 6], "United Kingdom": [-2, 54, 1.6], "Germany": [10.4, 51.2, 1.6],
    "France": [2.5, 46.6, 2], "Italy": [12.5, 42.8, 1.8], "Netherlands": [5.3, 52.2, 0.9], "Australia": [134, -25.7, 6],
    "Spain": [-3.7, 40.2, 2.2], "Brazil": [-52, -10, 6], "Mexico": [-102, 23.6, 3.5], "China": [104, 35.9, 6], "Japan": [138, 36.2, 2.2],
    "India": [78.9, 21, 4], "Russia": [95, 61, 9], "Sweden": [15, 62, 2.5], "Denmark": [9.5, 56, 0.8], "Norway": [9, 61, 2],
    "Finland": [26, 64, 2], "Poland": [19.4, 52, 1.5], "Belgium": [4.5, 50.6, 0.6], "Switzerland": [8.2, 46.8, 0.6],
    "Austria": [14.5, 47.5, 0.9], "Ireland": [-8, 53, 0.9], "Portugal": [-8, 39.5, 1], "Armenia": [45, 40.2, 0.6],
    "New Zealand": [172, -41, 2], "South Africa": [25, -29, 3], "Argentina": [-64, -34, 4], "South Korea": [127.8, 36.4, 0.9],
  };

  async function carregarMapa() {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 8000);
      const r = await fetch(MAPA_URL, { signal: ctrl.signal });
      clearTimeout(t);
      if (!r.ok) return false;
      echarts.registerMap("mundo", await r.json());
      return true;
    } catch (e) {
      return false;
    }
  }

  // posição aproximada: centro do país (lojas do mesmo país ficam juntas e são afastadas depois)
  function posicoesLojas(itens) {
    itens.forEach((i) => {
      const c = PAISES[i.pais];
      i.coord = c ? [c[0], c[1]] : null;
      i.ancora = i.coord ? [c[0], c[1]] : null;
    });
  }

  // afasta os pontos que se sobrepõem (em pixels), mantendo cada um perto do seu país
  function afastar(itens, escala, raioPx) {
    const pts = itens.map((i, k) => {
      const ang = k * 2.399963; // ângulo áureo: espalha pontos do mesmo país em espiral
      return { i: i, ax: i.ancora[0] * escala, ay: -i.ancora[1] * escala, x: i.ancora[0] * escala + Math.cos(ang) * 3, y: -i.ancora[1] * escala + Math.sin(ang) * 3, r: raioPx(i) };
    });
    for (let it = 0; it < 200; it++) {
      for (let p = 0; p < pts.length; p++) {
        for (let q = p + 1; q < pts.length; q++) {
          const A = pts[p], B = pts[q];
          let dx = B.x - A.x, dy = B.y - A.y;
          let d = Math.sqrt(dx * dx + dy * dy) || 0.01;
          const min = A.r + B.r + 2;
          if (d < min) {
            const f = (min - d) / 2 / d;
            A.x -= dx * f; A.y -= dy * f; B.x += dx * f; B.y += dy * f;
          }
        }
      }
      pts.forEach((P) => { P.x += (P.ax - P.x) * 0.03; P.y += (P.ay - P.y) * 0.03; });
    }
    pts.forEach((P) => { P.i.coord = [P.x / escala, -P.y / escala]; });
  }

  // recorta o mapa na região das lojas (proporção ~ 1,7:1, a do gráfico), em vez de mostrar o mundo todo
  function enquadrar(itens, prop) {
    const lons = itens.map((i) => i.coord[0]);
    const lats = itens.map((i) => i.coord[1]);
    const cx = (Math.min.apply(null, lons) + Math.max.apply(null, lons)) / 2;
    const cy = (Math.min.apply(null, lats) + Math.max.apply(null, lats)) / 2;
    let sx = Math.max.apply(null, lons) - Math.min.apply(null, lons);
    let sy = Math.max.apply(null, lats) - Math.min.apply(null, lats);
    sx = Math.max(sx * 1.35 + 24, 70);
    sy = Math.max(sy * 1.35 + 16, 40);
    if (sx / sy < prop) sx = sy * prop; else sy = sx / prop;
    sx = Math.min(sx, 358);
    sy = Math.min(sy, 150);
    const lat0 = Math.min(Math.max(cy + sy / 2, -40 + sy), 84);
    return [[Math.max(cx - sx / 2, -180), lat0], [Math.min(cx + sx / 2, 190), lat0 - sy]];
  }

  function misturar(c1, c2, t) {
    const p = (c) => [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16));
    const a = p(c1), b = p(c2);
    return "#" + a.map((v, k) => Math.round(v + (b[k] - v) * t).toString(16).padStart(2, "0")).join("");
  }

  function renderMapa(top, totalLoja, paisDaLoja) {
    const ins = $("t-mapa-insight");
    const grafico = charts["c-mapa"];
    ultimoMapa = [top, totalLoja, paisDaLoja];
    if (!mapaOk) {
      grafico.clear();
      ins.textContent = "Mapa indisponível: não foi possível carregar o desenho do mundo (é preciso internet).";
      return;
    }
    const itens = top.map((l, i) => ({ nome: l.nome, receita: l.receita, rank: i + 1, pais: paisDaLoja[l.nome] || "Não informado" }));
    posicoesLojas(itens);
    const noMapa = itens.filter((i) => i.coord);
    const fora = itens.filter((i) => !i.coord);
    if (!noMapa.length) {
      grafico.clear();
      ins.textContent = "Nenhuma das lojas do ranking tem país conhecido para ser posicionada no mapa.";
      return;
    }
    const maxR = Math.max.apply(null, noMapa.map((i) => i.receita));
    const tamanho = (v) => 13 + 9 * Math.sqrt(v / maxR);
    const dims = [grafico.getWidth(), grafico.getHeight()];
    const prop = dims[0] / dims[1];
    centroMapa = [noMapa.reduce((s, i) => s + i.coord[0], 0) / noMapa.length, noMapa.reduce((s, i) => s + i.coord[1], 0) / noMapa.length];
    const enquadra = () => {
      const b = enquadrar(noMapa, prop);
      const sx = b[1][0] - b[0][0], sy = b[0][1] - b[1][1];
      const escala = Math.min(dims[0] / sx, dims[1] / sy);              // pixels por grau desejados
      const base = Math.min(dims[0] / 360, dims[1] / 174);              // pixels por grau do mapa inteiro
      return { centro: [(b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2], zoom: Math.max(escala / base, 1), escala: escala };
    };
    let enquadrado = enquadra();
    afastar(noMapa, enquadrado.escala, (i) => tamanho(i.receita) / 2);
    enquadrado = enquadra();
    const COR_LIDER = "#1f9d6b";
    const cor = (i) => (i.rank === 1 ? COR_LIDER : misturar("#1b3f8f", "#6f9fe0", (i.rank - 2) / 8));
    const ponto = (i) => ({
      name: i.nome, value: i.coord.concat([i.receita]), rank: i.rank, pais: i.pais,
      symbolSize: tamanho(i.receita),
      itemStyle: { color: cor(i), borderColor: "#ffffff", borderWidth: 2 },
    });
    const rotuloRank = { show: true, formatter: (p) => p.data.rank, color: "#ffffff", fontWeight: 700, fontSize: 11, position: "inside" };
    const lider = noMapa.filter((i) => i.rank === 1);
    const demais = noMapa.filter((i) => i.rank !== 1);
    const paisesTop = new Set(itens.map((i) => i.pais)).size;

    grafico.setOption({
      animation: false,
      tooltip: Object.assign(tooltipBase(), {
        trigger: "item",
        formatter: (p) =>
          '<div style="color:' + cssVar("--ink-2") + '">#' + esc(p.data.rank) + " · " + esc(p.data.pais) + "</div>" +
          "<div><strong>" + esc(p.name) + "</strong></div>" +
          "<div><strong>" + esc(usd(p.data.value[2])) + '</strong> <span style="color:' + cssVar("--ink-2") + '">receita (' +
          esc(nfPct.format(totalLoja ? p.data.value[2] / totalLoja : 0)) + " do total)</span></div>",
      }),
      geo: {
        map: "mundo", roam: true, scaleLimit: { min: 1, max: 14 }, silent: false,
        aspectScale: 1, center: enquadrado.centro, zoom: enquadrado.zoom,
        itemStyle: { areaColor: "#e3ebe8", borderColor: "#ffffff", borderWidth: 0.6 },
        emphasis: { disabled: true },
      },
      series: [
        { type: "scatter", coordinateSystem: "geo", z: 3, label: rotuloRank, data: demais.map(ponto) },
        {
          type: "effectScatter", coordinateSystem: "geo", z: 5, rippleEffect: { scale: 3.2, brushType: "stroke" },
          label: rotuloRank, data: lider.map(ponto),
        },
      ],
    }, true);

    const l1 = itens[0];
    const partes = [{ b: l1.nome }, " lidera e fica em ", { b: l1.pais }, ". As 10 maiores estão em ", { b: String(paisesTop) }, paisesTop === 1 ? " país." : " países."];
    if (fora.length) partes.push(" Sem localização no mapa: ", fora.map((i) => i.nome).join(", "), ".");
    escreve(ins, partes);
  }


  // zoom do mapa: botões, pinça e Ctrl + roda; a roda sozinha continua rolando a página
  function ligarZoomMapa() {
    const g = charts["c-mapa"];
    const caixa = $("c-mapa");
    const zoom = (f) => {
      if (!mapaOk || !ultimoMapa) return;
      // muda o zoom pelo próprio estado do mapa (mantém o centro nas lojas)
      const geo = (g.getOption().geo || [])[0];
      if (!geo) return;
      g.setOption({ geo: { zoom: Math.min(14, Math.max(1, geo.zoom * f)) } });
    };
    $("z-mais").addEventListener("click", () => zoom(1.5));
    $("z-menos").addEventListener("click", () => zoom(1 / 1.5));
    $("z-reset").addEventListener("click", () => { if (ultimoMapa) renderMapa.apply(null, ultimoMapa); });
    caixa.addEventListener("wheel", (e) => { if (!e.ctrlKey) e.stopPropagation(); }, { capture: true, passive: true });
  }

  // ---- Barras horizontais com destaque no maior (categoria e país) ---------
  function agrupar(rows, campo) {
    const por = new Map();
    rows.forEach((r) => {
      const o = por.get(r[campo]) || { nome: r[campo], receita: 0, custo: 0 };
      o.receita += r.receita;
      o.custo += r.custo;
      por.set(r[campo], o);
    });
    return [...por.values()].map((o) => Object.assign(o, { margem: o.receita - o.custo })).sort((a, b) => b.receita - a.receita);
  }

  function desenharBarras(idGrafico, idTabela, itens, total, rotuloColuna) {
    const asc = itens.slice().reverse(); // o eixo categórico desenha de baixo para cima
    const ink2 = cssVar("--ink-2");
    const destaque = cssVar("--s1");
    const apagado = "rgba(37,125,224,0.32)";
    const dados = asc.map((i, k) => ({
      value: i.receita,
      margem: i.margem,
      itemStyle: { color: k === asc.length - 1 ? destaque : apagado, borderRadius: [0, 4, 4, 0] },
    }));

    charts[idGrafico].setOption(
      {
        animation: false,
        grid: { left: 8, right: 96, top: 8, bottom: 24, containLabel: true },
        tooltip: Object.assign(tooltipBase(), {
          trigger: "item",
          formatter: (p) =>
            '<div style="color:' + ink2 + '">' + esc(p.name) + "</div>" +
            "<div><strong>" + esc(usd(p.value)) + '</strong> <span style="color:' + ink2 + '">receita (' + esc(nfPct.format(total ? p.value / total : 0)) + " do total)</span></div>" +
            "<div><strong>" + esc(usd(p.data.margem)) + '</strong> <span style="color:' + ink2 + '">margem</span></div>',
        }),
        xAxis: eixoValor({ splitNumber: 4, splitLine: { show: false } }),
        yAxis: {
          type: "category", data: asc.map((i) => i.nome),
          axisLabel: { color: ink2, width: 220, overflow: "truncate" },
          axisLine: { lineStyle: { color: cssVar("--axis") } },
          axisTick: { show: false },
        },
        series: [{
          type: "bar", barMaxWidth: 20, data: dados,
          label: { show: true, position: "right", color: cssVar("--ink"), formatter: (p) => usdCompact(p.value) },
        }],
      },
      true
    );

    tabela(
      $(idTabela),
      [
        { titulo: rotuloColuna, campo: "nome" },
        { titulo: "Receita", campo: "receita", num: true, fmt: usd },
        { titulo: "% do total", campo: "pct", num: true, fmt: (v) => nfPct.format(v) },
        { titulo: "Margem", campo: "margem", num: true, fmt: usd },
      ],
      itens.map((i) => Object.assign({ pct: total ? i.receita / total : 0 }, i))
    );
  }

  function renderBarras() {
    const r = state.range;
    const rows = cubo.filter((x) => x.data >= r.start && x.data <= r.end && passaFiltros(x));

    // card de produtos: alterna entre categoria e produto
    const rowsD = detalhe.filter((x) => x.data >= r.start && x.data <= r.end && passaFiltros(x));
    const porCategoria = state.agrupa === "categoria";
    $("b-categoria").setAttribute("aria-pressed", String(porCategoria));
    $("b-produto").setAttribute("aria-pressed", String(!porCategoria));
    $("t-topprod-titulo").textContent = porCategoria ? "Receita por categoria" : "Receita por produto (top 10)";
    const itensP = agrupar(rowsD, porCategoria ? "categoria" : "produto");
    const totalProd = itensP.reduce((a, i) => a + i.receita, 0);
    desenharBarras("c-topprod", "t-topprod", itensP.slice(0, 10), totalProd, porCategoria ? "Categoria" : "Produto");
    const insProd = $("t-topprod-insight");
    if (!itensP.length || !totalProd) {
      insProd.textContent = "Sem vendas no período selecionado.";
    } else if (porCategoria) {
      const top3 = itensP.slice(0, 3).reduce((a, i) => a + i.receita, 0);
      escreve(insProd, [
        { b: itensP[0].nome }, " lidera com ", { b: nfPct.format(itensP[0].receita / totalProd) },
        " da receita de todas as categorias. As 3 maiores somam ", { b: nfPct.format(top3 / totalProd) }, ".",
      ]);
    } else {
      const top10 = itensP.slice(0, 10).reduce((a, i) => a + i.receita, 0);
      const partes = [
        { b: itensP[0].nome }, " lidera com ", { b: nfPct.format(itensP[0].receita / totalProd) },
        " da receita de todos os produtos. Os 10 maiores somam ", { b: nfPct.format(top10 / totalProd) }, ".",
      ];
      if (state.categoria === "todas") {
        const cats = agrupar(rowsD, "categoria");
        partes.push(" A categoria que mais vende é ", { b: cats[0].nome }, ", com ", { b: nfPct.format(cats[0].receita / totalProd) }, " da receita.");
      }
      escreve(insProd, partes);
    }

    // lojas (top 10; o destaque é o país das lojas)
    const lojas = agrupar(rowsD, "loja");
    const totalLoja = lojas.reduce((a, i) => a + i.receita, 0);
    const paisDaLoja = {};
    rowsD.forEach((x) => { if (!(x.loja in paisDaLoja)) paisDaLoja[x.loja] = x.pais_loja; });
    renderMapa(lojas.slice(0, 10), totalLoja, paisDaLoja);
    desenharBarras("c-loja", "t-loja", lojas.slice(0, 10), totalLoja, "Loja");
    const insLoja = $("t-loja-insight");
    if (!lojas.length || !totalLoja) {
      insLoja.textContent = "Sem vendas no período selecionado.";
    } else {
      const paisesLoja = agrupar(rowsD, "pais_loja");
      escreve(insLoja, [
        { b: nfPct.format(paisesLoja[0].receita / totalLoja) }, " da receita vem de lojas de ", { b: paisesLoja[0].nome },
        ". A loja líder é ", { b: lojas[0].nome }, ", com ", { b: nfPct.format(lojas[0].receita / totalLoja) }, " do total.",
      ]);
    }

    // países (top 10 no gráfico; os percentuais usam o total de todos os países)
    const paises = agrupar(rows, "pais");
    const totalPais = paises.reduce((a, i) => a + i.receita, 0);
    desenharBarras("c-pais", "t-pais", paises.slice(0, 10), totalPais, "País");
    const insPais = $("t-pais-insight");
    if (!paises.length || !totalPais) {
      insPais.textContent = "Sem vendas no período selecionado.";
    } else if (state.pais !== "todos") {
      escreve(insPais, ["Filtro ativo: mostrando só ", { b: state.pais }, "."]);
    } else {
      const conts = agrupar(rows, "continente");
      const topC = conts[0];
      escreve(insPais, [
        { b: paises[0].nome }, " detém ", { b: nfPct.format(paises[0].receita / totalPais) },
        " da receita de todos os países. O continente ", { b: topC.nome }, " representa ", { b: nfPct.format(topC.receita / totalPais) }, ".",
      ]);
    }
  }

  // ---- Tabela de produtos (período completo) ---------------------------------
  function renderProdutos() {
    tabela(
      $("t-produtos"),
      [
        { titulo: "Produto", campo: "produto" },
        { titulo: "Marca", campo: "marca" },
        { titulo: "Categoria", campo: "categoria" },
        { titulo: "Receita", campo: "receita", num: true, fmt: usd },
        { titulo: "Margem", campo: "margem", num: true, fmt: usd },
        { titulo: "Unidades", campo: "quantidade", num: true, fmt: nfInt.format },
      ],
      produtos
    );
  }

  // ---- Render geral -------------------------------------------------------
  function render() {
    atualizarBotaoPeriodo();
    renderKpis();
    renderMensal();
    renderBarras();
    renderProdutos();
  }

  init();
})();
