"use strict";
/* Atualização do Guia Grim Dawn PC — dois canais, sem dependências:
 *
 * 1) CONTEÚDO (o comum): o guia (missões/níveis) é um JSON versionado
 *    no GitHub (conteudo/conteudo.json do repo). O app confere ao
 *    abrir e pelo botão; se tem versão maior, baixa, grava no
 *    userData e troca o conteúdo NA TELA, sem fechar nem reabrir.
 *    O progresso NÃO mora no conteúdo: fica em progresso.json,
 *    chaveado pelos ids estáveis dos itens — atualização de conteúdo
 *    nunca apaga progresso.
 *
 * 2) CÓDIGO (raro): release nova no GitHub com o GuiaGrimDawn.exe.
 *    O app baixa o exe novo pro userData/update, confere tamanho e
 *    SHA-256 (digest da API), e lança O PRÓPRIO EXE NOVO com a flag
 *    --aplicar-update. Essa instância-ajudante (aplicar-update.js)
 *    espera o app antigo sair, copia o exe novo POR CIMA do caminho
 *    original, lança o caminho original de novo e sai. Resultado:
 *    um exe só, no mesmo lugar, já na versão nova, reaberto sozinho
 *    — sem PowerShell, sem pasta de staging/backup sobrando.
 *    (No PoD Rezende PC o atualizador fechava e NÃO reabria; aqui o
 *    relançamento é feito pelo ajudante com conferência de processo
 *    vivo, e a troca é de UM arquivo, não de uma pasta inteira.)
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { Readable, Transform } = require("stream");
const { pipeline } = require("stream/promises");

const REPO = "dhiogorl-crypto/Guia-Grim-Dawn-PC";
const API_LATEST = "https://api.github.com/repos/" + REPO + "/releases/latest";
const CONTEUDO_URL = "https://raw.githubusercontent.com/" + REPO + "/main/conteudo/conteudo.json";
const CONTEUDO_API_URL = "https://api.github.com/repos/" + REPO + "/contents/conteudo/conteudo.json";
const CONTEUDO_JSDELIVR_URL = "https://cdn.jsdelivr.net/gh/" + REPO + "@main/conteudo/conteudo.json";
const ASSET_NAME = "GuiaGrimDawn.exe";
const UA = { "User-Agent": "GuiaGrimDawn-PC" };

/* Transporte de rede: por padrão o fetch global. No Electron, o
 * main injeta o net.fetch (pilha do Chromium), que respeita o proxy
 * do sistema — o fetch puro do Node ignora proxy e falharia em
 * redes com proxy obrigatório. Nos testes em Node puro, vale o
 * fetch global. */
let _fetch = function (url, opts) { return fetch(url, opts); };
function setFetch(fn) { if (typeof fn === "function") _fetch = fn; }

function parseVersion(v) {
  const m = String(v || "").trim().replace(/^v/i, "").match(/^(\d+)\.(\d+)\.(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
/* 1 se a>b, -1 se a<b, 0 se iguais, null se alguma não parseia. */
function compareVersions(a, b) {
  const pa = parseVersion(a), pb = parseVersion(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i++) { if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1; }
  return 0;
}

async function fetchComTimeout(url, opts, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms || 30000);
  try {
    return await _fetch(url, Object.assign({}, opts || {}, { signal: ctrl.signal }));
  } finally { clearTimeout(t); }
}

/* ---------- conteúdo ---------- */
function validarConteudo(data) {
  if (!data || typeof data.conteudoVersao !== "number" || !Array.isArray(data.niveis) || !Array.isArray(data.missoes)) {
    throw new Error("conteúdo remoto com formato inesperado");
  }
  return data;
}
/* Rota A — API do GitHub (contents): responde o arquivo em base64
 * dentro de um envelope JSON. É a mesma API que já funciona pra
 * conferir a release, então é a rota mais confiável nas redes em
 * que o raw.githubusercontent.com não responde. */
async function baixarConteudoViaApi() {
  const res = await fetchComTimeout(CONTEUDO_API_URL, { headers: Object.assign({ Accept: "application/vnd.github+json" }, UA) }, 30000);
  if (!res || !res.ok) throw new Error("API do GitHub respondeu " + (res ? res.status : "sem resposta"));
  const envelope = await res.json();
  if (!envelope || typeof envelope.content !== "string") throw new Error("API do GitHub não trouxe o arquivo");
  const texto = Buffer.from(envelope.content.replace(/\s/g, ""), "base64").toString("utf8");
  return validarConteudo(JSON.parse(texto));
}
/* Rotas B/C — HTTP direto (jsDelivr e raw): o corpo já é o JSON. */
async function baixarConteudoViaHttp(url) {
  const res = await fetchComTimeout(url, { headers: UA }, 30000);
  if (!res || !res.ok) throw new Error("conteúdo respondeu " + (res ? res.status : "sem resposta"));
  return validarConteudo(await res.json());
}
/* Tenta as rotas em ordem e vale a primeira que responder com um
 * conteúdo válido. Só lança erro se TODAS falharem — e aí a
 * mensagem junta o motivo de cada uma. */
async function baixarConteudoRemoto() {
  const rotas = [
    ["api", baixarConteudoViaApi],
    ["jsdelivr", () => baixarConteudoViaHttp(CONTEUDO_JSDELIVR_URL)],
    ["raw", () => baixarConteudoViaHttp(CONTEUDO_URL + "?t=" + Date.now())],
  ];
  const erros = [];
  for (const [nome, baixar] of rotas) {
    try { return await baixar(); }
    catch (e) { erros.push(nome + ": " + e.message); }
  }
  throw new Error("não consegui baixar o conteúdo por nenhuma rota (" + erros.join(" · ") + ")");
}
/* Grava de forma atômica (tmp + rename) pra nunca deixar JSON pela metade. */
function gravarJsonAtomico(destino, obj) {
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  const tmp = destino + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 1));
  fs.renameSync(tmp, destino);
}

/* ---------- código (release) ---------- */
async function checkLatestRelease() {
  const res = await fetchComTimeout(API_LATEST, { headers: Object.assign({ Accept: "application/vnd.github+json" }, UA) }, 30000);
  if (!res || !res.ok) throw new Error("GitHub respondeu " + (res ? res.status : "sem resposta"));
  const rel = await res.json();
  const version = parseVersion(rel.tag_name) ? String(rel.tag_name).replace(/^v/i, "") : null;
  if (!version) throw new Error("release sem versão reconhecível");
  const asset = (rel.assets || []).find((a) => a.name === ASSET_NAME);
  if (!asset) throw new Error("release sem o arquivo " + ASSET_NAME);
  return {
    version,
    asset: {
      url: asset.browser_download_url,
      size: asset.size || 0,
      digest: asset.digest || null, // "sha256:..." quando a API fornece
    },
  };
}

async function downloadTo(url, dest, onProgress) {
  const res = await fetchComTimeout(url, { headers: UA }, 120000);
  if (!res || !res.ok) throw new Error("download respondeu " + (res ? res.status : "sem resposta"));
  if (!res.body) throw new Error("download sem corpo");
  const total = Number((res.headers && res.headers.get && res.headers.get("content-length")) || 0);
  let got = 0, lastPct = -1;
  const counter = new Transform({
    transform(chunk, _enc, cb) {
      got += chunk.length;
      if (onProgress && total > 0) {
        const pct = Math.floor((got / total) * 100);
        if (pct !== lastPct) { lastPct = pct; try { onProgress(got, total, pct); } catch {} }
      }
      cb(null, chunk);
    },
  });
  const src = typeof Readable.fromWeb === "function" && res.body && typeof res.body.getReader === "function"
    ? Readable.fromWeb(res.body)
    : Readable.from(res.body);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  await pipeline(src, counter, fs.createWriteStream(dest));
  return got;
}
function sha256File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash("sha256");
    const rs = fs.createReadStream(file);
    rs.on("data", (d) => h.update(d));
    rs.on("end", () => resolve(h.digest("hex")));
    rs.on("error", reject);
  });
}
async function verifyFile(file, asset) {
  const st = fs.statSync(file);
  if (asset.size && st.size !== asset.size) {
    throw new Error("tamanho não bateu (" + st.size + " ≠ " + asset.size + ") — download descartado");
  }
  if (asset.digest && /^sha256:/i.test(asset.digest)) {
    const want = asset.digest.replace(/^sha256:/i, "").toLowerCase();
    const got = await sha256File(file);
    if (got !== want) throw new Error("SHA-256 não bateu — download descartado");
  }
  return true;
}

module.exports = {
  REPO, API_LATEST, CONTEUDO_URL, CONTEUDO_API_URL, CONTEUDO_JSDELIVR_URL, ASSET_NAME,
  setFetch,
  parseVersion, compareVersions,
  baixarConteudoRemoto, gravarJsonAtomico,
  checkLatestRelease, downloadTo, verifyFile, sha256File,
};
