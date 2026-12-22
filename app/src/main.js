"use strict";
/* Guia Grim Dawn PC — processo principal.
 *
 * Um exe portátil só (electron-builder, target portable). Dados do
 * usuário em %APPDATA%\GuiaGrimDawn (progresso + conteúdo baixado +
 * update), separados do exe: sobrevivem a qualquer atualização.
 *
 * Modos especiais por argumento:
 *  --aplicar-update ... : instância-ajudante da troca de versão
 *                         (ver src/aplicar-update.js). Roda sem janela
 *                         e sem travar a instância principal.
 *  --auto-teste         : roteiro de teste do ciclo de atualização
 *                         (marca progresso, atualiza, confere). Só
 *                         roda quando chamado explicitamente.
 *  --auto-teste-status  : teste do status honesto — bloqueia as
 *                         rotas do conteúdo e roda a verificação
 *                         manual, gravando as mensagens emitidas.
 *  --userdata <pasta>   : troca a pasta de dados (testes).
 */
const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");
const updater = require("./updater");
const { runHelper } = require("./aplicar-update");

const argv = process.argv.slice(1);
function argVal(nome) {
  const i = argv.indexOf(nome);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : null;
}
const MODO_AJUDANTE = argv.includes("--aplicar-update");
const MODO_TESTE = argv.includes("--auto-teste");
const MODO_TESTE_STATUS = argv.includes("--auto-teste-status");

const { app, BrowserWindow, ipcMain, net } = require("electron");
app.disableHardwareAcceleration();
/* Rede pela pilha do Chromium (net.fetch): respeita o proxy do
 * sistema, igual ao navegador. O fetch puro do Node ignoraria. */
updater.setFetch((url, opts) => net.fetch(url, opts));
/* Gancho de teste (VM Linux/Wine rodando como root, atrás de um
 * proxy com certificado próprio): com a variável
 * GUIA_TESTE_SEM_SANDBOX=1, desliga o sandbox do Chromium e ignora
 * o erro de certificado DESSE proxy. A variável é herdada pelos
 * processos filhos (ajudante e relançamento), então o ciclo de
 * update inteiro roda igual. No Windows do usuário, sem a variável,
 * nada muda: sandbox ligado e certificado conferido normalmente. */
if (process.env.GUIA_TESTE_SEM_SANDBOX) {
  app.commandLine.appendSwitch("no-sandbox");
  app.commandLine.appendSwitch("ignore-certificate-errors");
}

/* ---------- pasta de dados ---------- */
const userdataArg = argVal("--userdata");
if (MODO_AJUDANTE) {
  /* o ajudante não usa o userData de verdade (tudo vem por argumento);
   * usa uma pasta própria pra não brigar com a instância principal */
  app.setPath("userData", path.join(os.tmpdir(), "GuiaGrimDawn-ajudante"));
} else if (userdataArg) {
  app.setPath("userData", path.resolve(userdataArg));
} else {
  app.setPath("userData", path.join(app.getPath("appData"), "GuiaGrimDawn"));
}
const USERDATA = app.getPath("userData");
const CAMINHO_CONTEUDO = path.join(USERDATA, "conteudo.json");
const CAMINHO_PROGRESSO = path.join(USERDATA, "progresso.json");
const PASTA_UPDATE = path.join(USERDATA, "update");
const CAMINHO_LOG_UPDATE = path.join(PASTA_UPDATE, "update.log");
const CAMINHO_EXE_NOVO = path.join(PASTA_UPDATE, "GuiaGrimDawn-novo.exe");

function logUpdate(m) {
  try {
    fs.mkdirSync(PASTA_UPDATE, { recursive: true });
    fs.appendFileSync(CAMINHO_LOG_UPDATE, new Date().toISOString() + " [app] " + m + "\n");
  } catch {}
}

/* ---------- conteúdo e progresso ---------- */
function conteudoEmbutido() {
  return JSON.parse(fs.readFileSync(path.join(__dirname, "..", "conteudo-bundle.json"), "utf8"));
}
function carregarConteudo() {
  const emb = conteudoEmbutido();
  try {
    const salvo = JSON.parse(fs.readFileSync(CAMINHO_CONTEUDO, "utf8"));
    if (salvo && typeof salvo.conteudoVersao === "number" && salvo.conteudoVersao >= emb.conteudoVersao) {
      return { conteudo: salvo, fonte: "baixado" };
    }
  } catch {}
  return { conteudo: emb, fonte: "embutido" };
}
function carregarProgresso() {
  try {
    const p = JSON.parse(fs.readFileSync(CAMINHO_PROGRESSO, "utf8"));
    if (p && p.feitos && Array.isArray(p.feitos.niveis) && Array.isArray(p.feitos.missoes)) return p;
  } catch {}
  return { feitos: { niveis: [], missoes: [] } };
}
function salvarProgresso() {
  updater.gravarJsonAtomico(CAMINHO_PROGRESSO, ESTADO.progresso);
}

let ESTADO = null; // { conteudo, fonte, progresso }
function montarEstado() {
  const { conteudo, fonte } = carregarConteudo();
  ESTADO = { conteudo, fonte, progresso: carregarProgresso() };
}
function estadoProRenderer() {
  return {
    meta: ESTADO.conteudo.meta,
    niveis: ESTADO.conteudo.niveis,
    missoes: ESTADO.conteudo.missoes,
    referencia: ESTADO.conteudo.referencia,
    feitos: ESTADO.progresso.feitos,
    versoes: { app: app.getVersion(), conteudo: ESTADO.conteudo.conteudoVersao, fonteConteudo: ESTADO.fonte },
  };
}

/* ---------- atualizações ---------- */
let janela = null;
function status(tipo, msg, pct) {
  logUpdate(tipo + ": " + msg + (typeof pct === "number" ? " (" + pct + "%)" : ""));
  if (janela && !janela.isDestroyed()) janela.webContents.send("update-status", { tipo, msg, pct });
}

async function verificarConteudo() {
  const remoto = await updater.baixarConteudoRemoto();
  if (remoto.conteudoVersao > ESTADO.conteudo.conteudoVersao) {
    const de = ESTADO.conteudo.conteudoVersao;
    updater.gravarJsonAtomico(CAMINHO_CONTEUDO, remoto);
    ESTADO.conteudo = remoto;
    ESTADO.fonte = "baixado";
    status("conteudo", "Guia atualizado sozinho: conteúdo " + de + " → " + remoto.conteudoVersao + ". Teu progresso ficou.");
    if (janela && !janela.isDestroyed()) janela.webContents.send("conteudo-trocado", estadoProRenderer());
    return { atualizou: true, de, para: remoto.conteudoVersao };
  }
  return { atualizou: false, versao: ESTADO.conteudo.conteudoVersao };
}

function exeOriginal() {
  return process.env.PORTABLE_EXECUTABLE_FILE || process.env.APPIMAGE || (app.isPackaged ? process.execPath : null);
}

async function aplicarUpdateCodigo(release) {
  status("codigo", "Baixando a versão " + release.version + " do programa…", 0);
  await updater.downloadTo(release.asset.url, CAMINHO_EXE_NOVO, (_g, _t, pct) =>
    status("codigo", "Baixando a versão " + release.version + " do programa…", pct));
  await updater.verifyFile(CAMINHO_EXE_NOVO, release.asset);
  try { fs.chmodSync(CAMINHO_EXE_NOVO, 0o755); } catch {}
  status("codigo", "Versão nova baixada e conferida. O programa vai fechar e reabrir sozinho, já atualizado.");
  const destino = exeOriginal();
  if (!destino) throw new Error("não achei o caminho do exe atual (rodando fora do portátil?)");
  const repasse = [];
  if (MODO_TESTE) repasse.push("--auto-teste");
  if (userdataArg) repasse.push("--userdata", userdataArg);
  const args = [
    "--aplicar-update",
    "--origem", CAMINHO_EXE_NOVO,
    "--destino", destino,
    "--pid", String(process.pid),
    "--log", CAMINHO_LOG_UPDATE,
    "--userdata", USERDATA,
    "--versao-nova", release.version,
    "--repasse", JSON.stringify(repasse),
  ];
  logUpdate("lançando o ajudante: " + CAMINHO_EXE_NOVO + " " + args.join(" "));
  const filho = spawn(CAMINHO_EXE_NOVO, args, { detached: true, stdio: "ignore" });
  filho.unref();
  setTimeout(() => app.quit(), 1200);
}

let verificando = false;
async function verificarTudo(manual) {
  if (verificando) return { ocupado: true };
  verificando = true;
  const res = { conteudo: null, codigo: null, erro: null };
  /* O erro do conteúdo é guardado à parte: se ele falhar, a frase
   * "Tá tudo na última versão" está PROIBIDA — seria mentira, o app
   * nem conseguiu verificar. Ela só sai quando as DUAS checagens
   * (conteúdo e release) responderam sem erro. */
  let erroConteudo = null;
  try { res.conteudo = await verificarConteudo(); }
  catch (e) { erroConteudo = e; res.erro = "conteúdo: " + e.message; }
  try {
    const rel = await updater.checkLatestRelease();
    const cmp = updater.compareVersions(rel.version, app.getVersion());
    if (cmp && cmp > 0) {
      res.codigo = { disponivel: true, versao: rel.version };
      await aplicarUpdateCodigo(rel);
    } else {
      res.codigo = { disponivel: false, versao: app.getVersion() };
      if (manual && !res.conteudo?.atualizou) {
        if (erroConteudo) {
          status("erro", "Não deu pra verificar o conteúdo agora: " + erroConteudo.message);
        } else {
          status("info", "Tá tudo na última versão: programa " + app.getVersion() + ", conteúdo " + ESTADO.conteudo.conteudoVersao + ".");
        }
      }
    }
  } catch (e) {
    res.erro = (res.erro ? res.erro + " · " : "") + e.message;
    if (manual) {
      if (erroConteudo && !res.conteudo?.atualizou) {
        status("erro", "Não deu pra verificar o conteúdo agora: " + erroConteudo.message);
      } else {
        status("erro", "Não deu pra verificar agora: " + e.message);
      }
    }
  } finally { verificando = false; }
  return res;
}

/* ---------- modo ajudante ---------- */
async function modoAjudante() {
  let repasse = [];
  try { repasse = JSON.parse(argVal("--repasse") || "[]"); } catch {}
  const r = await runHelper({
    origem: argVal("--origem"),
    destino: argVal("--destino"),
    pidAntigo: Number(argVal("--pid") || 0),
    logPath: argVal("--log") || CAMINHO_LOG_UPDATE,
    repasse,
    userData: argVal("--userdata") || null,
    versaoNova: argVal("--versao-nova") || null,
  });
  logUpdate("ajudante terminou: " + JSON.stringify(r));
  app.exit(r.ok ? 0 : 1);
}

/* ---------- modo auto-teste ---------- */
const CAMINHO_TESTE = path.join(USERDATA, "auto-teste.json");
const CAMINHO_RESULTADO = path.join(USERDATA, "auto-teste-resultado.json");
function logTeste(m) {
  try {
    fs.mkdirSync(USERDATA, { recursive: true });
    fs.appendFileSync(path.join(USERDATA, "auto-teste.log"), new Date().toISOString() + " " + m + "\n");
  } catch {}
}
function lerTeste() { try { return JSON.parse(fs.readFileSync(CAMINHO_TESTE, "utf8")); } catch { return null; } }

async function autoTeste() {
  montarEstado();
  const fase = lerTeste();
  logTeste("iniciou: app=" + app.getVersion() + " conteudo=" + ESTADO.conteudo.conteudoVersao + " (" + ESTADO.fonte + ") fase=" + (fase ? fase.etapa : "nenhuma"));
  if (!fase) {
    const nIds = ESTADO.conteudo.niveis.slice(0, 2).map((i) => i.id);
    const mIds = ESTADO.conteudo.missoes.slice(0, 3).map((i) => i.id);
    ESTADO.progresso.feitos.niveis = nIds;
    ESTADO.progresso.feitos.missoes = mIds;
    salvarProgresso();
    fs.writeFileSync(CAMINHO_TESTE, JSON.stringify({ etapa: "aguardando-update", esperados: { niveis: nIds.length, missoes: mIds.length } }, null, 1));
    logTeste("progresso marcado: niveis=" + nIds.join(",") + " missoes=" + mIds.join(","));
    app.quit();
    return;
  }
  if (fase.etapa === "aguardando-update") {
    const rc = await verificarConteudo().catch((e) => { logTeste("conteúdo: " + e.message); return { atualizou: false }; });
    logTeste("conteúdo: " + JSON.stringify(rc) + " → ativo=" + ESTADO.conteudo.conteudoVersao);
    let rel = null;
    try { rel = await updater.checkLatestRelease(); }
    catch (e) {
      fs.writeFileSync(CAMINHO_RESULTADO, JSON.stringify({ ok: false, motivo: "erro lendo a release: " + e.message, app: app.getVersion() }, null, 1));
      logTeste("FIM erro na release: " + e.message);
      app.quit();
      return;
    }
    const cmp = updater.compareVersions(rel.version, app.getVersion());
    logTeste("release mais nova: " + rel.version + " (atual " + app.getVersion() + ", cmp=" + cmp + ")");
    if (!cmp || cmp <= 0) {
      fs.writeFileSync(CAMINHO_RESULTADO, JSON.stringify({ ok: false, motivo: "sem update de código disponível", app: app.getVersion() }, null, 1));
      logTeste("FIM sem update de código");
      app.quit();
      return;
    }
    fs.writeFileSync(CAMINHO_TESTE, JSON.stringify({
      etapa: "conferir",
      esperados: fase.esperados,
      esperadaVersaoApp: rel.version,
      esperadaVersaoConteudo: ESTADO.conteudo.conteudoVersao,
    }, null, 1));
    logTeste("aplicando update de código pra " + rel.version);
    try { await aplicarUpdateCodigo(rel); } // lança o ajudante e fecha o app
    catch (e) {
      fs.writeFileSync(CAMINHO_RESULTADO, JSON.stringify({ ok: false, motivo: "erro aplicando o update: " + e.message, app: app.getVersion() }, null, 1));
      logTeste("FIM erro aplicando: " + e.message);
      app.quit();
    }
    return;
  }
  if (fase.etapa === "conferir") {
    const feitosN = ESTADO.progresso.feitos.niveis.length;
    const feitosM = ESTADO.progresso.feitos.missoes.length;
    const ok = app.getVersion() === fase.esperadaVersaoApp
      && ESTADO.conteudo.conteudoVersao === fase.esperadaVersaoConteudo
      && feitosN === fase.esperados.niveis && feitosM === fase.esperados.missoes;
    const resultado = {
      ok,
      versaoApp: app.getVersion(), esperadaVersaoApp: fase.esperadaVersaoApp,
      versaoConteudo: ESTADO.conteudo.conteudoVersao, esperadaVersaoConteudo: fase.esperadaVersaoConteudo,
      feitosNiveis: feitosN, feitosMissoes: feitosM,
      exeRodando: process.env.PORTABLE_EXECUTABLE_FILE || process.env.APPIMAGE || process.execPath,
    };
    fs.writeFileSync(CAMINHO_RESULTADO, JSON.stringify(resultado, null, 1));
    logTeste("conferência: " + JSON.stringify(resultado));
    fs.rmSync(CAMINHO_TESTE, { force: true });
    app.quit();
    return;
  }
  app.quit();
}

/* ---------- modo auto-teste de status honesto ---------- */
/* Simula a rede do usuário em que TODAS as rotas do conteúdo
 * falham, mas a checagem de release (api.github.com) responde.
 * Roda a verificação manual de verdade (verificarTudo(true)) e
 * grava o resultado + as mensagens de status emitidas. Serve pra
 * provar que, sem conseguir baixar o conteúdo, o app mostra o
 * erro — e NÃO a frase "Tá tudo na última versão". */
function fetchBloqueandoConteudo(url, opts) {
  const u = String(url);
  /* GUIA_TESTE_BLOQUEAR="a,b,c" troca a lista de bloqueios
   * (ex.: só raw+jsdelivr, deixando a API passar). Sem a variável,
   * bloqueia as três rotas do conteúdo. */
  const lista = process.env.GUIA_TESTE_BLOQUEAR
    ? process.env.GUIA_TESTE_BLOQUEAR.split(",").map((s) => s.trim()).filter(Boolean)
    : ["conteudo", "raw.githubusercontent.com", "cdn.jsdelivr.net"];
  if (lista.some((trecho) => u.includes(trecho))) {
    return Promise.reject(new Error("simulação de teste: rota de conteúdo bloqueada"));
  }
  return net.fetch(url, opts);
}
async function autoTesteStatus() {
  montarEstado();
  updater.setFetch(fetchBloqueandoConteudo);
  let logAntes = 0;
  try { logAntes = fs.statSync(CAMINHO_LOG_UPDATE).size; } catch {}
  const res = await verificarTudo(true);
  let linhasNovas = "";
  try { linhasNovas = fs.readFileSync(CAMINHO_LOG_UPDATE, "utf8").slice(logAntes); } catch {}
  const resultado = {
    modo: "auto-teste-status",
    app: app.getVersion(),
    conteudoAtivo: ESTADO.conteudo.conteudoVersao,
    res,
    mostrouUltimaVersao: linhasNovas.includes("Tá tudo na última versão"),
    mostrouErroConteudo: linhasNovas.includes("Não deu pra verificar o conteúdo agora"),
    statusEmitidos: linhasNovas.trim().split("\n").filter(Boolean),
  };
  fs.writeFileSync(path.join(USERDATA, "auto-teste-status-resultado.json"), JSON.stringify(resultado, null, 1));
  app.quit();
}

/* ---------- janela e IPC (modo normal) ---------- */
function criarJanela() {
  janela = new BrowserWindow({
    width: 920, height: 780, minWidth: 640, minHeight: 520,
    backgroundColor: "#10131a",
    autoHideMenuBar: true,
    title: "Guia Grim Dawn",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  janela.loadFile(path.join(__dirname, "..", "ui", "index.html"));
  janela.on("closed", () => { janela = null; });
}

function registrarIpc() {
  ipcMain.handle("estado", () => estadoProRenderer());
  ipcMain.handle("marcar", (_e, aba, id) => {
    const lista = ESTADO.progresso.feitos[aba];
    if (Array.isArray(lista) && !lista.includes(id)) { lista.push(id); salvarProgresso(); }
    return ESTADO.progresso.feitos;
  });
  ipcMain.handle("desmarcar", (_e, aba, id) => {
    const lista = ESTADO.progresso.feitos[aba];
    if (Array.isArray(lista)) {
      ESTADO.progresso.feitos[aba] = lista.filter((x) => x !== id);
      salvarProgresso();
    }
    return ESTADO.progresso.feitos;
  });
  ipcMain.handle("recomecar", (_e, aba) => {
    if (ESTADO.progresso.feitos[aba]) { ESTADO.progresso.feitos[aba] = []; salvarProgresso(); }
    return ESTADO.progresso.feitos;
  });
  ipcMain.handle("verificar", () => verificarTudo(true));
}

/* ---------- arranque ---------- */
if (MODO_AJUDANTE) {
  modoAjudante();
} else {
  const travou = app.requestSingleInstanceLock();
  if (!travou) { app.quit(); }
  else {
    app.on("second-instance", () => {
      if (janela) { if (janela.isMinimized()) janela.restore(); janela.focus(); }
    });
    app.whenReady().then(async () => {
      /* sinal de vida pro ajudante de update: prova que esta versão abriu */
      try {
        fs.mkdirSync(USERDATA, { recursive: true });
        fs.writeFileSync(path.join(USERDATA, "iniciou.json"),
          JSON.stringify({ versao: app.getVersion(), pid: process.pid, em: new Date().toISOString() }, null, 1));
      } catch {}
      montarEstado();
      if (MODO_TESTE_STATUS) {
        await autoTesteStatus().catch((e) => {
          try {
            fs.writeFileSync(path.join(USERDATA, "auto-teste-status-resultado.json"),
              JSON.stringify({ modo: "auto-teste-status", ok: false, motivo: e.message }, null, 1));
          } catch {}
          app.quit();
        });
        return;
      }
      if (MODO_TESTE) {
        await autoTeste().catch((e) => { logTeste("erro fatal no auto-teste: " + e.message); app.quit(); });
        return;
      }
      /* resíduo de uma troca já concluída: o exe baixado não precisa ficar */
      try { fs.rmSync(CAMINHO_EXE_NOVO, { force: true }); } catch {}
      registrarIpc();
      criarJanela();
      /* confere sozinho ao abrir: conteúdo aplica na hora; código,
       * se tiver, baixa e reabre atualizado (verificarTudo) */
      setTimeout(() => { verificarTudo(false); }, 1500);
      app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) criarJanela(); });
    });
    app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
  }
}
