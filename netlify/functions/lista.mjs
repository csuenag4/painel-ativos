// Lista de ativos acompanhados, guardada no Netlify Blobs.
// GET  /api/lista                       -> { ativos, atualizadoEm } (qualquer visitante lê)
// POST /api/lista { senha, acao:"verificar" }   -> confere a senha
// POST /api/lista { senha, ativos:[...] }       -> salva a lista (exige PAINEL_SENHA)

import { getStore } from "@netlify/blobs";

const CHAVE = "lista";

function limparAtivos(lista) {
  if (!Array.isArray(lista)) throw new Error("Lista inválida");
  const vistos = new Set();
  const out = [];
  for (const x of lista.slice(0, 100)) {
    const symbol = String(x?.symbol || "").trim().slice(0, 30);
    if (!symbol || vistos.has(symbol)) continue;
    vistos.add(symbol);
    out.push({
      symbol,
      ticker: String(x.ticker || symbol).trim().slice(0, 20),
      nome: String(x.nome || "").trim().slice(0, 80),
      grupo: String(x.grupo || "Outros").trim().slice(0, 50) || "Outros",
    });
  }
  return out;
}

export default async (req) => {
  const store = getStore("acompanhamento-ativos");

  if (req.method === "GET") {
    const dado = await store.get(CHAVE, { type: "json" });
    return Response.json(dado || { ativos: null }, { headers: { "Cache-Control": "no-store" } });
  }

  if (req.method !== "POST") return Response.json({ erro: "Método não permitido" }, { status: 405 });

  const senhaCerta = process.env.PAINEL_SENHA;
  if (!senhaCerta) {
    return Response.json({ erro: "A variável PAINEL_SENHA não foi configurada no Netlify." }, { status: 500 });
  }
  let corpo;
  try {
    corpo = await req.json();
  } catch {
    return Response.json({ erro: "Pedido inválido" }, { status: 400 });
  }
  if (String(corpo?.senha || "") !== senhaCerta) {
    return Response.json({ erro: "Senha incorreta" }, { status: 401 });
  }
  if (corpo.acao === "verificar") return Response.json({ ok: true });

  try {
    const ativos = limparAtivos(corpo.ativos);
    const dado = { ativos, atualizadoEm: new Date().toISOString() };
    await store.setJSON(CHAVE, dado);
    return Response.json({ ok: true, ...dado });
  } catch (e) {
    return Response.json({ erro: String(e?.message || e) }, { status: 400 });
  }
};

export const config = { path: "/api/lista" };
