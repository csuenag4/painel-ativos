// Roda sozinha uma vez por dia (12h30 UTC, 9h30 de Brasília) e guarda o patrimônio de cada ETF da lista,
// para o histórico crescer mesmo sem ninguém abrir o painel.
import { getStore } from "@netlify/blobs";
import { aum, temAuM } from "../lib/aum.mjs";

const PADRAO = ["VWRA.L", "AVGS.L", "EMVL.L", "IWMO.L", "WRLD11.SA", "MUND11.SA", "LFTB11.SA", "B5P211.SA", "HODL11.SA"];

export default async () => {
  let syms = PADRAO;
  try {
    const l = await getStore("acompanhamento-ativos").get("lista", { type: "json" });
    if (Array.isArray(l?.ativos)) syms = l.ativos.map((a) => a.symbol);
  } catch { /* usa a lista padrão */ }
  syms = syms.filter(temAuM);
  const fim = Date.now() + 22000;
  // um da B3 primeiro, para o cadastro da CVM ser baixado uma vez só
  syms.sort((a, b) => /\.SA$/.test(b) - /\.SA$/.test(a));
  if (syms.length) await aum(syms.shift(), 12000).catch(() => {});
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (syms.length && Date.now() < fim) await aum(syms.shift(), 5000).catch(() => {});
  }));
};

export const config = { schedule: "30 12 * * *" };
