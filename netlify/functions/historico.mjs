// Histórico de preços via Yahoo Finance (endpoint v8/chart, sem chave).
// GET /api/historico?symbols=VWRA.L,LFTB11.SA&range=5y
// Responde { range, interval, geradoEm, dados: { SIMBOLO: {...} | { erro } } }

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const RANGES = new Set(["5y", "max", "1d"]);
const HOSTS = ["query1.finance.yahoo.com", "query2.finance.yahoo.com"];
const FROZEN_MIN = 8; // pregões seguidos com o mesmo fechamento = trecho com defeito

function isoDate(sec, offset) {
  return new Date((sec + (offset || 0)) * 1000).toISOString().slice(0, 10);
}

// Limpa defeitos conhecidos do Yahoo: trechos de preço congelado (alguns ETFs de
// renda fixa da B3 aparecem parados por anos) e picos isolados de um dia.
export function limpar(pts) {
  const drop = new Set();
  let st = 0;
  for (let i = 1; i <= pts.length; i++) {
    if (i === pts.length || pts[i][1] !== pts[st][1]) {
      if (i - st >= FROZEN_MIN) for (let k = st; k < i; k++) drop.add(k);
      st = i;
    }
  }
  for (let i = 1; i < pts.length - 1; i++) {
    if (drop.has(i) || drop.has(i - 1) || drop.has(i + 1)) continue;
    const r1 = pts[i][1] / pts[i - 1][1] - 1;
    const r2 = pts[i + 1][1] / pts[i - 1][1] - 1;
    if (Math.abs(r1) > 0.15 && Math.abs(r2) < 0.03) drop.add(i);
  }
  // pedaços curtos (até 3 pregões) presos entre dois trechos descartados também são suspeitos
  for (let i = 0; i < pts.length; ) {
    if (drop.has(i)) { i++; continue; }
    let j = i;
    while (j < pts.length && !drop.has(j)) j++;
    if (i > 0 && j < pts.length && j - i <= 3) for (let k = i; k < j; k++) drop.add(k);
    i = j;
  }
  if (!drop.size) return { pts, removidos: [] };
  const idx = [...drop].sort((a, b) => a - b);
  const removidos = [];
  let ini = idx[0], ant = idx[0];
  for (let j = 1; j <= idx.length; j++) {
    if (j === idx.length || idx[j] !== ant + 1) {
      removidos.push([pts[ini][0], pts[ant][0]]);
      if (j < idx.length) ini = idx[j];
    }
    if (j < idx.length) ant = idx[j];
  }
  return { pts: pts.filter((_, k) => !drop.has(k)), removidos };
}

async function buscarYahoo(symbol, range, interval) {
  let ultimoErro;
  for (const host of HOSTS) {
    const url = `https://${host}/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}&includeAdjustedClose=true&events=div%2Csplit`;
    try {
      const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } });
      if (r.status === 404) throw new Error("Ativo não encontrado no Yahoo");
      if (!r.ok) throw new Error(`Yahoo respondeu ${r.status}`);
      const j = await r.json();
      if (j?.chart?.error) throw new Error(j.chart.error.description || "Erro do Yahoo");
      const res = j?.chart?.result?.[0];
      if (!res) throw new Error("Resposta vazia do Yahoo");
      return res;
    } catch (e) {
      ultimoErro = e;
      if (String(e.message).includes("não encontrado")) break;
    }
  }
  throw ultimoErro;
}

async function um(symbol, range, interval) {
  const res = await buscarYahoo(symbol, range, interval);
  const m = res.meta || {};
  const off = m.gmtoffset || 0;
  const ts = res.timestamp || [];
  const close = res.indicators?.quote?.[0]?.close || [];
  const adj = res.indicators?.adjclose?.[0]?.adjclose || [];

  // Moedas em centavos (GBp na bolsa de Londres, ZAc etc.) viram a moeda cheia.
  const CENTAVOS = { GBp: "GBP", GBX: "GBP", ZAc: "ZAR", ILA: "ILS" };
  let moeda = String(m.currency || "").trim();
  let fator = 1;
  if (CENTAVOS[moeda]) {
    fator = 0.01;
    moeda = CENTAVOS[moeda];
  }
  moeda = moeda.toUpperCase();

  // Intradiário (aba Hoje): pontos de 5 em 5 minutos, sem limpeza de preço parado
  if (range === "1d") {
    const pts = [];
    for (let i = 0; i < ts.length; i++) {
      const c = close[i];
      if (c == null || !isFinite(c) || c <= 0) continue;
      pts.push([ts[i], +(c * fator).toPrecision(8)]);
    }
    const reg = m.currentTradingPeriod?.regular || {};
    let ini = reg.start, fim = reg.end;
    if (pts.length && (!ini || !fim || pts[pts.length - 1][0] < ini || pts[0][0] > fim)) {
      // fora do pregão atual (fim de semana, feriado): usa o horário do último pregão
      const tp = res.meta?.tradingPeriods?.[0]?.[0];
      ini = tp?.start || pts[0][0];
      fim = tp?.end || pts[pts.length - 1][0];
    }
    const preco = m.regularMarketPrice != null ? m.regularMarketPrice * fator : pts.length ? pts[pts.length - 1][1] : null;
    const anterior = m.chartPreviousClose != null ? m.chartPreviousClose * fator : m.previousClose != null ? m.previousClose * fator : null;
    const agora = Date.now() / 1000;
    return {
      nome: m.longName || m.shortName || symbol,
      moeda,
      tipo: m.instrumentType || "",
      preco,
      anterior,
      hora: m.regularMarketTime || (pts.length ? pts[pts.length - 1][0] : null),
      pregao: { ini, fim, aberto: !!(reg.start && reg.end && agora >= reg.start && agora <= reg.end) },
      pts,
    };
  }

  const porDia = new Map();
  for (let i = 0; i < ts.length; i++) {
    const c = close[i];
    if (c == null || !isFinite(c) || c <= 0) continue;
    const a = adj[i] != null && isFinite(adj[i]) && adj[i] > 0 ? adj[i] : c;
    porDia.set(isoDate(ts[i], off), [c * fator, a * fator]); // último registro do dia prevalece
  }
  // O Yahoo às vezes deixa pregões recentes sem barra diária (ou com fechamento vazio) em ETFs da B3 e de Londres.
  // Quando falta algum dia útil nas últimas semanas, completa com o último preço de cada dia vindo das barras de 60 minutos.
  const completados = [];
  if (range === "5y" && m.regularMarketTime) {
    const hoje = isoDate(m.regularMarketTime, off);
    const todosOsDias = m.instrumentType === "CRYPTOCURRENCY";
    const falta = [];
    const d = new Date(hoje + "T12:00:00Z");
    for (let k = 1; k <= 30; k++) {
      d.setUTCDate(d.getUTCDate() - 1);
      const dow = d.getUTCDay();
      const iso = d.toISOString().slice(0, 10);
      if ((todosOsDias || (dow !== 0 && dow !== 6)) && !porDia.has(iso)) falta.push(iso);
    }
    if (falta.length) {
      try {
        const h = await buscarYahoo(symbol, "1mo", "60m");
        const hoff = h.meta?.gmtoffset ?? off;
        const hts = h.timestamp || [], hc = h.indicators?.quote?.[0]?.close || [];
        const ultimoDoDia = new Map();
        for (let i = 0; i < hts.length; i++) {
          if (hc[i] == null || !isFinite(hc[i]) || hc[i] <= 0) continue;
          ultimoDoDia.set(isoDate(hts[i], hoff), hc[i] * fator);
        }
        for (const dia of falta) {
          if (!ultimoDoDia.has(dia)) continue; // feriado ou sem negócio
          const c = ultimoDoDia.get(dia);
          // fator de ajuste (proventos) do dia anterior conhecido; nos ETFs de acumulação é 1
          const ant = [...porDia.entries()].filter(([x]) => x < dia).sort((x, y) => (x[0] < y[0] ? 1 : -1))[0];
          const fa = ant ? ant[1][1] / ant[1][0] : 1;
          porDia.set(dia, [c, c * fa]);
          completados.push(dia);
        }
      } catch (e) {
        /* sem as barras de 60 min: segue só com o diário */
      }
    }
  }
  let pts = [...porDia.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([d, [c, a]]) => [d, c, a]);
  const limpo = limpar(pts);
  pts = limpo.pts;

  let preco = m.regularMarketPrice != null ? m.regularMarketPrice * fator : null;
  let dataPreco = m.regularMarketTime ? isoDate(m.regularMarketTime, off) : null;
  if ((preco == null || !dataPreco) && pts.length) {
    preco = pts[pts.length - 1][1];
    dataPreco = pts[pts.length - 1][0];
  }

  return {
    nome: m.longName || m.shortName || symbol,
    curto: m.shortName || "",
    moeda,
    tipo: m.instrumentType || "",
    bolsa: m.fullExchangeName || m.exchangeName || "",
    preco,
    dataPreco,
    horaPreco: m.regularMarketTime ? new Date(m.regularMarketTime * 1000).toISOString() : null,
    c: pts.map((p) => [p[0], +p[1].toPrecision(8)]),
    a: pts.map((p) => +p[2].toPrecision(8)),
    removidos: limpo.removidos,
    completados: completados.sort(),
  };
}

async function emLotes(itens, n, fn) {
  const out = [];
  for (let i = 0; i < itens.length; i += n) out.push(...(await Promise.all(itens.slice(i, i + n).map(fn))));
  return out;
}

export default async (req) => {
  const url = new URL(req.url);
  const symbols = [...new Set((url.searchParams.get("symbols") || "").split(",").map((s) => s.trim()).filter(Boolean))].slice(0, 60);
  let range = url.searchParams.get("range") || "5y";
  if (!RANGES.has(range)) range = "5y";
  const interval = range === "max" ? "1wk" : range === "1d" ? "5m" : "1d";
  if (!symbols.length) return Response.json({ erro: "Informe symbols" }, { status: 400 });

  const dados = {};
  await emLotes(symbols, 12, async (s) => {
    try {
      dados[s] = await um(s, range, interval);
    } catch (e) {
      dados[s] = { erro: String(e?.message || e) };
    }
  });

  return Response.json(
    { range, interval, geradoEm: new Date().toISOString(), dados },
    {
      headers: {
        "Cache-Control": "public, max-age=60",
        "Netlify-CDN-Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
      },
    }
  );
};

export const config = { path: "/api/historico" };
