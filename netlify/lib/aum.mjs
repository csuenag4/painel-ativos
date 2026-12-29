// Patrimônio (AuM) dos ETFs.
// B3: carteiras mensais (CDA) e cadastro diário da CVM, só com dados oficiais.
// Londres: Vanguard (cota do ETF), iShares (soma da carteira) e, para os demais, o total do fundo no Yahoo.
import { inflateRawSync } from "node:zlib";
import { getStore } from "@netlify/blobs";
import { CNPJ, BASE } from "./aum-dados.mjs";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const CVM = "https://dados.cvm.gov.br/dados/FI";
const PRIMEIRO_MES = "202402"; // antes disso a CVM não traz ETFs nesse arquivo
const ISHARES = { IWMO: "270051", EMVL: "297452" };
const VANGUARD = { VWRA: "9679", VWRP: "9679", VWCE: "9679" };
const DIA = 864e5;

/* ---------- armazenamento (se falhar, segue sem cache) ---------- */
const loja = () => getStore("aum-etfs");
async function ler(k) { try { return await loja().get(k, { type: "json" }); } catch { return null; } }
async function gravar(k, v) { try { await loja().setJSON(k, v); } catch { /* sem cache */ } }

async function pegar(url, opts = {}, ms = 15000) {
  const r = await fetch(url, { ...opts, headers: { "User-Agent": UA, ...(opts.headers || {}) }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw Object.assign(new Error(`${new URL(url).hostname} respondeu ${r.status}`), { status: r.status });
  return r;
}

/* ---------- CVM ---------- */
// Lê um único arquivo de dentro de um .zip remoto baixando só o pedaço necessário.
export async function arquivoDoZip(url, regex) {
  const r = await pegar(url, { headers: { Range: "bytes=-65536" } }, 25000);
  let fim = Buffer.from(await r.arrayBuffer());
  const inteiro = r.status !== 206;
  const total = inteiro ? fim.length : +(r.headers.get("content-range") || "").split("/")[1];
  const desloc = total - fim.length;
  let e = fim.length - 22;
  while (e >= 0 && fim.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error("zip inválido");
  let n = fim.readUInt16LE(e + 10), o = fim.readUInt32LE(e + 16) - desloc;
  if (o < 0) throw new Error("índice do zip fora do trecho");
  while (n--) {
    const cs = fim.readUInt32LE(o + 20), nl = fim.readUInt16LE(o + 28), xl = fim.readUInt16LE(o + 30), cl = fim.readUInt16LE(o + 32), lo = fim.readUInt32LE(o + 42);
    if (regex.test(fim.toString("latin1", o + 46, o + 46 + nl))) {
      let b;
      if (inteiro) b = fim.subarray(lo);
      else {
        const p = await pegar(url, { headers: { Range: `bytes=${lo}-${Math.min(total - 1, lo + cs + 2000)}` } }, 25000);
        b = Buffer.from(await p.arrayBuffer());
        if (p.status !== 206) b = b.subarray(lo);
      }
      const ini = 30 + b.readUInt16LE(26) + b.readUInt16LE(28);
      const dados = b.subarray(ini, ini + cs);
      return (b.readUInt16LE(8) === 0 ? dados : inflateRawSync(dados)).toString("latin1");
    }
    o += 46 + nl + xl + cl;
  }
  return null;
}
export function lerCDA(txt) { // { cnpj: ["AAAA-MM-DD", patrimônio] }
  const L = txt.split("\n"), h = L[0].trim().split(";"), out = {};
  const ic = h.findIndex((x) => /^CNPJ_FUNDO/.test(x)), id = h.indexOf("DT_COMPTC"), ip = h.indexOf("VL_PATRIM_LIQ");
  for (let i = 1; i < L.length; i++) {
    const x = L[i].split(";");
    const c = (x[ic] || "").replace(/\D/g, "");
    if (c.length === 14 && !out[c] && +x[ip] > 0) out[c] = [x[id], Math.round(+x[ip])];
  }
  return out;
}
export function lerCadastro(txt) {
  const L = txt.split("\n"), h = L[0].trim().split(";"), out = {};
  const ic = h.indexOf("CNPJ_Classe"), it = h.indexOf("Tipo_Classe"), ip = h.indexOf("Patrimonio_Liquido"), id = h.indexOf("Data_Patrimonio_Liquido");
  for (let i = 1; i < L.length; i++) {
    const x = L[i].split(";");
    if (/FIIM/.test(x[it] || "") && +x[ip] > 0 && /^\d{4}-/.test(x[id])) out[x[ic]] = [x[id].slice(0, 10), Math.round(+x[ip])];
  }
  return out;
}
async function mesCVM(mes) {
  const k = "cvm-" + mes, g = await ler(k);
  const idade = (Date.now() - Date.UTC(+mes.slice(0, 4), +mes.slice(4), 1)) / DIA; // dias desde o fim do mês
  // meses recentes são revistos (carteiras em sigilo por até 90 dias); os antigos ficam guardados de vez
  if (g && (g.em > Date.UTC(+mes.slice(0, 4), +mes.slice(4), 1) + 150 * DIA || Date.now() - g.em < 3 * DIA)) return g.pl;
  try {
    const t = await arquivoDoZip(`${CVM}/DOC/CDA/DADOS/cda_fi_${mes}.zip`, /^cda_fie_\d{6}\.csv$/);
    const pl = t ? lerCDA(t) : {};
    await gravar(k, { em: Date.now(), pl });
    return pl;
  } catch (e) {
    if (e.status === 404 && idade < 45) return {}; // ainda não publicado
    if (g) return g.pl;
    throw e;
  }
}
let cadastroMem = null;
async function cadastroCVM() {
  if (cadastroMem && Date.now() - cadastroMem.em < 6 * 36e5) return cadastroMem.pl;
  const g = await ler("cvm-cadastro");
  if (g && Date.now() - g.em < 6 * 36e5) return (cadastroMem = g).pl;
  try {
    const t = await arquivoDoZip(`${CVM}/CAD/DADOS/registro_fundo_classe.zip`, /^registro_classe\.csv$/);
    cadastroMem = { em: Date.now(), pl: lerCadastro(t || "") };
    await gravar("cvm-cadastro", cadastroMem);
    return cadastroMem.pl;
  } catch (e) { if (g) return g.pl; throw e; }
}
function mesesEntre(ini, fim) {
  const out = []; let [a, m] = [+ini.slice(0, 4), +ini.slice(4)];
  for (;;) { const k = a + String(m).padStart(2, "0"); if (k > fim) return out; out.push(k); if (++m > 12) { m = 1; a++; } }
}
async function coletarB3(ticker, pts, prazo) {
  const c = CNPJ[ticker];
  if (!c) return { erro: "Esse código ainda não está na lista de ETFs que o painel cruza com a CVM." };
  const avisos = [];
  const temMes = new Set([...pts.keys()].map((d) => d.slice(0, 7).replace("-", "")));
  const h = new Date(), ult = new Date(Date.UTC(h.getUTCFullYear(), h.getUTCMonth() - 1, 1)).toISOString().slice(0, 7).replace("-", "");
  const base = BASE[ticker] ? BASE[ticker].slice(0, 6) : PRIMEIRO_MES;
  const faltam = mesesEntre(base > PRIMEIRO_MES ? base : PRIMEIRO_MES, ult).filter((m) => !temMes.has(m)).reverse();
  let parcial = false, falha = null;
  const cad = cadastroCVM().then((r) => { if (r[c]) pts.set(r[c][0], r[c][1]); }).catch((e) => { falha = e; });
  const fila = [...faltam];
  await Promise.all([cad, ...Array.from({ length: 6 }, async () => {
    while (fila.length) {
      if (Date.now() > prazo) { parcial = true; return; }
      const m = fila.shift();
      try { const r = (await mesCVM(m))[c]; if (r) pts.set(r[0], r[1]); } catch (e) { falha = e; }
    }
  })]);
  if (falha) avisos.push("A CVM não respondeu a uma das consultas agora; o painel tenta de novo na próxima visita.");
  return { moeda: "BRL", fonte: "CVM", escopo: "fundo", parcial, avisos };
}

/* ---------- Londres ---------- */
async function coletarVanguard(id, pts) {
  const A = "items{TNA{fundAssetAmount effectiveDate} AUM{fundAssetAmount effectiveDate}}";
  const query = `query H($p:[String!]!,$c:[String!]){polarisAnalyticsHistory(portIds:$p){monthly{valuation{fund(currencyCodes:$c,limit:40){${A}}}} daily{valuation{fund(currencyCodes:$c,getLatest:true){${A}}}}}}`;
  const r = await pegar("https://www.vanguard.co.uk/gpx/graphql", { method: "POST", headers: { "Content-Type": "application/json", "X-Consumer-ID": "uk2" }, body: JSON.stringify({ query, variables: { p: [id], c: ["USD"] } }) });
  const x = (await r.json())?.data?.polarisAnalyticsHistory?.[0];
  const itens = [...(x?.monthly?.valuation?.fund?.items || []), ...(x?.daily?.valuation?.fund?.items || [])];
  if (!itens.length) throw new Error("Vanguard sem dados");
  let total = null;
  for (const it of itens) {
    for (const t of it.TNA || []) if (t.fundAssetAmount > 0) pts.set(t.effectiveDate, Math.round(t.fundAssetAmount));
    for (const t of it.AUM || []) if (t.fundAssetAmount > 0 && (!total || t.effectiveDate > total[0])) total = [t.effectiveDate, Math.round(t.fundAssetAmount)];
  }
  return { moeda: "USD", fonte: "Vanguard", escopo: "classe", total };
}
const MES = { Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06", Jul: "07", Aug: "08", Sep: "09", Sept: "09", Oct: "10", Nov: "11", Dec: "12" };
export function somaCarteira(csv) { // [data, soma do valor de mercado]
  const L = csv.split("\n");
  const d = (L[0].match(/(\d{2})\/([A-Za-z]+)\/(\d{4})/) || []);
  const hi = L.findIndex((l) => /^Ticker,/.test(l));
  if (!d[3] || !MES[d[2]] || hi < 0) return null;
  const k = L[hi].split(",").map((x) => x.trim()).indexOf("Market Value");
  let s = 0;
  for (const l of L.slice(hi + 1)) {
    const x = [...l.matchAll(/"((?:[^"]|"")*)"|([^,]+)/g)].map((m) => m[1] ?? m[2]);
    const v = x.length >= 8 ? +String(x[k]).replace(/,/g, "") : NaN;
    if (isFinite(v)) s += v;
  }
  return s > 0 ? [`${d[3]}-${MES[d[2]]}-${d[1]}`, Math.round(s)] : null;
}
async function coletarIShares(id, pts) {
  const url = (d) => `https://www.blackrock.com/varnish-api/uk-retail01-product-data/product-data/api/v1/get-fund-document?appType=PRODUCT_PAGE&appSubType=ISHARES&targetSite=ishares-uk&locale=en_GB&portfolioId=${id}&component=holdings&userType=individual${d ? "&asOfDate=" + d : ""}`;
  const atual = somaCarteira(await (await pegar(url())).text());
  if (!atual) throw new Error("iShares sem dados");
  pts.set(...atual);
  // completa fins de mês que ainda não estejam guardados
  const temMes = new Set([...pts.keys()].map((d) => d.slice(0, 7).replace("-", "")));
  const h = new Date(), ult = new Date(Date.UTC(h.getUTCFullYear(), h.getUTCMonth() - 1, 1)).toISOString().slice(0, 7).replace("-", "");
  await Promise.all(mesesEntre("202612", ult).filter((m) => !temMes.has(m)).slice(-6).map(async (m) => {
    const f = new Date(Date.UTC(+m.slice(0, 4), +m.slice(4), 0));
    while ([0, 6].includes(f.getUTCDay())) f.setUTCDate(f.getUTCDate() - 1);
    try { const r = somaCarteira(await (await pegar(url(f.toISOString().slice(0, 10).replace(/-/g, "")))).text()); if (r) pts.set(...r); } catch { /* tenta outro dia */ }
  }));
  return { moeda: "USD", fonte: "iShares", escopo: "fundo" };
}
let credencial = null;
async function coletarYahoo(symbol, pts) {
  if (!credencial || Date.now() - credencial.em > 36e5) {
    const r = await fetch("https://fc.yahoo.com/", { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(8000) });
    const cookie = (r.headers.getSetCookie?.() || []).map((c) => c.split(";")[0]).join("; ");
    const crumb = (await (await pegar("https://query1.finance.yahoo.com/v1/test/getcrumb", { headers: { Cookie: cookie } })).text()).trim();
    if (!crumb || crumb.length > 40) throw new Error("Yahoo não liberou a consulta");
    credencial = { em: Date.now(), cookie, crumb };
  }
  let q;
  try {
    const r = await pegar(`https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=summaryDetail,price&crumb=${encodeURIComponent(credencial.crumb)}`, { headers: { Cookie: credencial.cookie } });
    q = (await r.json())?.quoteSummary?.result?.[0];
  } catch (e) { credencial = null; throw e; }
  const v = q?.summaryDetail?.totalAssets?.raw;
  if (!(v > 0)) return { erro: "A fonte não informa patrimônio para este ativo." };
  // o Yahoo só troca esse número de tempos em tempos: guarda apenas quando muda
  const ult = [...pts.entries()].sort().pop();
  if (!ult || Math.abs(v / ult[1] - 1) > 1e-6) pts.set(new Date().toISOString().slice(0, 10), Math.round(v));
  return { moeda: q.summaryDetail.currency === "USD" ? "USD" : null, fonte: "Yahoo Finance", escopo: "total" };
}

/* ---------- entrada única ---------- */
export function temAuM(symbol) { return !!symbol && symbol !== "CDI" && !/^\^|=X$|=F$|-(USD|BRL|EUR)$/.test(symbol); }
export async function aum(symbol, prazoMs = 18000) {
  if (!temAuM(symbol)) return { symbol, erro: "Este ativo não tem patrimônio de fundo." };
  const prazo = Date.now() + prazoMs;
  const b3 = /\.SA$/i.test(symbol), tk = symbol.toUpperCase().replace(/\.(SA|L|DE|AS|MI|SW|PA)$/, "");
  const chaveBase = b3 ? tk : VANGUARD[tk] ? "VWRA" : tk;
  const londres = /\.(L|DE|AS|MI|SW|PA)$/i.test(symbol);
  const pts = new Map();
  if (b3 || londres) for (const p of (BASE[chaveBase] || "").split(" ").filter(Boolean)) { const [d, v] = p.split(":"); pts.set(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`, +v); }
  const k = "serie-" + symbol.toUpperCase().replace(/[^A-Z0-9.]/g, "_");
  const g = await ler(k);
  for (const [d, v] of g?.pts || []) pts.set(d, v);
  const antes = JSON.stringify([...pts].sort());
  let meta;
  try {
    if (b3) meta = await coletarB3(tk, pts, prazo);
    else if (londres && VANGUARD[tk]) meta = await coletarVanguard(VANGUARD[tk], pts);
    else if (londres && ISHARES[tk]) meta = await coletarIShares(ISHARES[tk], pts);
    else meta = await coletarYahoo(symbol, pts);
  } catch (e) {
    // não mistura fontes: se a gestora falhar, mostra o que já está guardado
    meta = { moeda: g?.moeda ?? (b3 ? "BRL" : pts.size ? "USD" : null), fonte: g?.fonte || (VANGUARD[tk] ? "Vanguard" : ISHARES[tk] ? "iShares" : "Yahoo Finance"), escopo: g?.escopo || (VANGUARD[tk] ? "classe" : ISHARES[tk] ? "fundo" : "total"), falhou: true, avisos: ["A fonte não respondeu agora; os números abaixo são os últimos guardados."] };
    if (!pts.size) return { symbol, erro: "A fonte do patrimônio não respondeu agora. Tente de novo mais tarde.", detalhe: String(e?.message || e) };
  }
  if (meta.erro) return { symbol, erro: meta.erro };
  const hist = [...pts].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  if (!hist.length) return { symbol, erro: meta.avisos?.length || meta.parcial ? "A CVM não respondeu agora. Tente de novo mais tarde." : "A fonte ainda não publicou o patrimônio deste ETF." };
  if (JSON.stringify(hist) !== antes || !g) await gravar(k, { pts: hist, moeda: meta.moeda, fonte: meta.fonte, escopo: meta.escopo });
  return { symbol, ...meta, hist };
}
