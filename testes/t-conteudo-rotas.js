"use strict";
/* Testes das rotas do conteúdo (v1.2.0) — Node puro, rede REAL.
 * O defeito original: o app buscava o conteúdo SÓ pelo
 * raw.githubusercontent.com, que falha na rede do usuário; a
 * checagem de release (api.github.com) funciona. Agora
 * baixarConteudoRemoto tenta API → jsDelivr → raw.
 *
 *  t3a: raw + jsDelivr bloqueados  → a API entrega o conteúdo
 *  t3b: só o raw bloqueado         → entrega (primeira rota que responde)
 *  t3c: API + raw bloqueados       → o jsDelivr entrega
 *  t3d: TODAS bloqueadas           → rejeita, com o motivo das 3 rotas
 *
 * O bloqueio é simulado no fetch injetado (setFetch): a URL
 * bloqueada lança erro, as outras vão pra rede de verdade.
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const updater = require("../app/src/updater");

const esperado = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "conteudo", "conteudo.json"), "utf8")).conteudoVersao;

function fetchBloqueando(hosts, registro) {
  return function (url, opts) {
    const u = String(url);
    registro.push(u);
    for (const h of hosts) {
      if (u.includes(h)) return Promise.reject(new Error("simulação de teste: " + h + " bloqueado"));
    }
    return fetch(url, opts);
  };
}

async function t3a() {
  const registro = [];
  updater.setFetch(fetchBloqueando(["raw.githubusercontent.com", "cdn.jsdelivr.net"], registro));
  const data = await updater.baixarConteudoRemoto();
  assert.strictEqual(data.conteudoVersao, esperado, "API devia entregar a versão " + esperado);
  assert.ok(registro.some((u) => u.includes("api.github.com") && u.includes("contents/conteudo")),
    "a rota da API devia ter sido usada; tentativas: " + registro.join(" | "));
  console.log("t3a ok: raw+jsdelivr bloqueados → API entregou o conteúdo v" + data.conteudoVersao);
}

async function t3b() {
  const registro = [];
  updater.setFetch(fetchBloqueando(["raw.githubusercontent.com"], registro));
  const data = await updater.baixarConteudoRemoto();
  assert.strictEqual(data.conteudoVersao, esperado);
  console.log("t3b ok: raw bloqueado → conteúdo v" + data.conteudoVersao + " entregue por outra rota");
}

async function t3c() {
  const registro = [];
  updater.setFetch(fetchBloqueando(["api.github.com", "raw.githubusercontent.com"], registro));
  const data = await updater.baixarConteudoRemoto();
  assert.strictEqual(data.conteudoVersao, esperado, "jsDelivr devia entregar a versão " + esperado);
  assert.ok(registro.some((u) => u.includes("cdn.jsdelivr.net")), "a rota do jsDelivr devia ter sido usada");
  console.log("t3c ok: api+raw bloqueados → jsDelivr entregou o conteúdo v" + data.conteudoVersao);
}

async function t3d() {
  updater.setFetch(() => Promise.reject(new Error("simulação de teste: sem rede")));
  let erro = null;
  try { await updater.baixarConteudoRemoto(); } catch (e) { erro = e; }
  assert.ok(erro, "com todas as rotas bloqueadas, devia lançar erro");
  for (const rota of ["api", "jsdelivr", "raw"]) {
    assert.ok(erro.message.includes(rota + ":"), "o erro devia citar a rota " + rota + ": " + erro.message);
  }
  console.log("t3d ok: todas bloqueadas → erro com o motivo das 3 rotas: " + erro.message);
}

(async () => {
  await t3a();
  await t3b();
  await t3c();
  await t3d();
  console.log("TODOS OS TESTES DE ROTAS PASSARAM");
})().catch((e) => { console.error("FALHOU:", e); process.exit(1); });
