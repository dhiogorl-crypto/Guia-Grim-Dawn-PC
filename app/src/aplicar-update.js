"use strict";
/* Ajudante da troca de versão — roda DENTRO do exe novo baixado,
 * lançado pelo app antigo com:
 *   GuiaGrimDawn-novo.exe --aplicar-update --origem <exe baixado>
 *     --destino <caminho original do exe> --pid <pid do app antigo>
 *     --log <arquivo de log> [--repasse <json: args pro relançamento>]
 *
 * Passos (só Node puro, sem Electron):
 *  1. espera o processo antigo sair;
 *  2. guarda uma cópia do exe antigo DENTRO do userData (nunca ao
 *     lado do programa) — é o plano B se a versão nova não ficar de pé;
 *  3. copia o exe novo por cima do caminho original, com retry
 *     enquanto o arquivo estiver travado, e confere tamanho+SHA-256;
 *  4. relança o caminho original e confere que o processo ficou vivo;
 *  5. se a nova não ficar de pé: volta o plano B e relança o antigo.
 * No fim, apaga a cópia-plano-B e o exe baixado: no lugar do programa
 * fica UM exe só (o novo), e nenhum resíduo de versão velha.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");

function sha256FileSync(file) {
  const h = crypto.createHash("sha256");
  const fd = fs.openSync(file, "r");
  const buf = Buffer.alloc(1024 * 1024);
  let n;
  while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
  fs.closeSync(fd);
  return h.digest("hex");
}
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function pidVivo(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
}

async function runHelper(opts) {
  const { origem, destino, pidAntigo, logPath, repasse, userData, versaoNova } = opts;
  const backup = path.join(path.dirname(logPath), "GuiaGrimDawn-antigo.exe");
  const caminhoIniciou = userData ? path.join(userData, "iniciou.json") : null;
  function log(m) {
    try {
      fs.mkdirSync(path.dirname(logPath), { recursive: true });
      fs.appendFileSync(logPath, new Date().toISOString() + " [ajudante] " + m + "\n");
    } catch {}
  }
  /* O app novo escreve iniciou.json ao abrir (versão + hora). É a
   * prova de vida mais confiável: o pid lançado pode ser só o stub
   * do portátil, que sai logo depois de entregar pro app de verdade. */
  function iniciouAgora(versaoEsperada, desdeMs) {
    if (!caminhoIniciou) return false;
    try {
      const j = JSON.parse(fs.readFileSync(caminhoIniciou, "utf8"));
      if (!j || !j.em) return false;
      if (versaoEsperada && j.versao !== versaoEsperada) return false;
      return new Date(j.em).getTime() >= desdeMs - 5000;
    } catch { return false; }
  }
  async function lancar(exe, tentativas, versaoEsperada) {
    for (let i = 1; i <= tentativas; i++) {
      const t0 = Date.now();
      try {
        const filho = spawn(exe, repasse || [], { detached: true, stdio: "ignore", windowsHide: false });
        filho.unref();
        const pidFilho = filho.pid;
        log("relançado (tentativa " + i + ", pid " + pidFilho + "): " + exe);
        while (Date.now() - t0 < 20000) {
          if (iniciouAgora(versaoEsperada, t0)) { log("app novo abriu e escreveu o sinal de vida"); return true; }
          if (pidFilho && pidVivo(pidFilho) && Date.now() - t0 > 3000) { log("app de pé (processo vivo após 3s)"); return true; }
          await sleep(500);
        }
        log("sem sinal de vida em 20s (tentativa " + i + ")");
      } catch (e) { log("relançar falhou (tentativa " + i + "): " + e.message); }
      await sleep(2000);
    }
    return false;
  }

  log("ajudante iniciou: origem=" + origem + " destino=" + destino + " pidAntigo=" + pidAntigo);
  try {
    if (!fs.existsSync(origem)) throw new Error("exe novo baixado não existe: " + origem);
    if (!fs.existsSync(destino)) throw new Error("exe original não existe: " + destino);

    /* 1) espera o app antigo sair */
    const limite = Date.now() + 90000;
    while (pidVivo(pidAntigo) && Date.now() < limite) await sleep(500);
    log(pidVivo(pidAntigo) ? "pid antigo não saiu em 90s; tentando mesmo assim" : "app antigo saiu");

    /* 2) plano B: cópia do antigo dentro do userData */
    try { fs.copyFileSync(destino, backup); log("plano B guardado: " + backup); }
    catch (e) { log("não deu pra guardar o plano B (" + e.message + "); seguindo sem ele"); }

    /* 3) troca: copia por cima, com retry e conferência */
    const tamNovo = fs.statSync(origem).size;
    const hashNovo = sha256FileSync(origem);
    let trocou = false;
    const limiteCopia = Date.now() + 90000;
    while (Date.now() < limiteCopia) {
      try {
        fs.copyFileSync(origem, destino);
        if (fs.statSync(destino).size === tamNovo && sha256FileSync(destino) === hashNovo) { trocou = true; break; }
        log("cópia não conferiu; tentando de novo");
      } catch (e) { log("cópia aguardando destravar: " + e.message); }
      await sleep(2000);
    }
    if (!trocou) throw new Error("não consegui trocar o exe (arquivo travado?)");
    log("exe trocado no lugar e conferido (tamanho+SHA-256)");

    /* 4) relança a versão nova */
    if (await lancar(destino, 3, versaoNova)) {
      /* 5) sucesso: limpa plano B e o exe baixado */
      try { fs.rmSync(backup, { force: true }); } catch {}
      try { if (path.resolve(origem) !== path.resolve(destino)) fs.rmSync(origem, { force: true }); } catch {}
      log("pronto: versão nova rodando, sem resíduo da antiga");
      return { ok: true };
    }

    /* nova não ficou de pé: volta o plano B */
    log("a versão nova não ficou de pé; voltando pra antiga");
    if (fs.existsSync(backup)) {
      fs.copyFileSync(backup, destino);
      await lancar(destino, 3, null);
      try { fs.rmSync(backup, { force: true }); } catch {}
    }
    return { ok: false, reason: "nova versão não ficou de pé; antiga restaurada" };
  } catch (e) {
    log("falhou: " + e.message);
    /* última tentativa de não deixar o usuário sem programa aberto */
    try { if (fs.existsSync(destino)) await lancar(destino, 1, null); } catch {}
    return { ok: false, reason: e.message };
  }
}

module.exports = { runHelper };
