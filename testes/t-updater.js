"use strict";
/* Testes do atualizador (Node puro, sem Electron):
 *  t1: parseVersion/compareVersions
 *  t2: ajudante de troca (aplicar-update.js) com exes stand-in:
 *      espera o pid antigo, troca o arquivo no lugar, confere hash,
 *      RELANÇA o destino e limpa o plano B. */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");
const updater = require("../app/src/updater");
const { runHelper } = require("../app/src/aplicar-update");

/* ---- t1 ---- */
assert.deepStrictEqual(updater.parseVersion("v1.2.3"), [1, 2, 3]);
assert.deepStrictEqual(updater.parseVersion("1.0.10"), [1, 0, 10]);
assert.strictEqual(updater.parseVersion("abc"), null);
assert.strictEqual(updater.compareVersions("1.1.0", "1.0.0"), 1);
assert.strictEqual(updater.compareVersions("1.0.0", "1.1.0"), -1);
assert.strictEqual(updater.compareVersions("1.0.10", "1.0.9"), 1);
assert.strictEqual(updater.compareVersions("2.0.0", "2.0.0"), 0);
console.log("t1 ok: versões");

/* ---- t2 ---- */
function fakeExe(versao, marcador, userDataDir) {
  return "#!/bin/sh\n" +
    "echo \"sou a versao " + versao + "\" >> \"" + marcador + "\"\n" +
    "printf '{\"versao\":\"" + versao + "\",\"pid\":%s,\"em\":\"%s\"}\\n' \"$$\" \"$(date -u +%Y-%m-%dT%H:%M:%SZ)\" > \"" + path.join(userDataDir, "iniciou.json") + "\"\n" +
    "sleep 6\n";
}
async function t2() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "guia-teste-update-"));
  const pastaPrograma = path.join(dir, "programa");
  const userDataDir = path.join(dir, "dados");
  const pastaUpdate = path.join(userDataDir, "update");
  fs.mkdirSync(pastaPrograma, { recursive: true });
  fs.mkdirSync(pastaUpdate, { recursive: true });
  const destino = path.join(pastaPrograma, "GuiaGrimDawn.exe");
  const origem = path.join(pastaUpdate, "GuiaGrimDawn-novo.exe");
  const marcador = path.join(dir, "rodou.log");
  const log = path.join(pastaUpdate, "update.log");

  fs.writeFileSync(destino, fakeExe("1.0.0", marcador, userDataDir), { mode: 0o755 });
  fs.writeFileSync(origem, fakeExe("1.1.0", marcador, userDataDir), { mode: 0o755 });

  /* processo "antigo" que o ajudante vai esperar morrer */
  const antigo = spawn("sleep", ["3"], { stdio: "ignore" });

  const antes = fs.readdirSync(pastaPrograma);
  const r = await runHelper({
    origem, destino, pidAntigo: antigo.pid, logPath: log, repasse: [],
    userData: userDataDir, versaoNova: "1.1.0",
  });
  assert.strictEqual(r.ok, true, "ajudante devia terminar ok: " + JSON.stringify(r));
  assert.ok(fs.readFileSync(destino, "utf8").includes("1.1.0"), "destino devia ser a versão nova");
  assert.ok(!fs.existsSync(origem), "exe baixado devia ter sido apagado");
  assert.ok(!fs.existsSync(path.join(pastaUpdate, "GuiaGrimDawn-antigo.exe")), "plano B devia ter sido apagado");
  const depois = fs.readdirSync(pastaPrograma);
  assert.deepStrictEqual(depois, antes, "pasta do programa devia ter UM arquivo só, o mesmo nome");
  /* espera o relançado escrever o marcador */
  await new Promise((res) => setTimeout(res, 3500));
  const rodou = fs.existsSync(marcador) ? fs.readFileSync(marcador, "utf8") : "";
  assert.ok(rodou.includes("versao 1.1.0"), "o destino relançado devia ser a 1.1.0; marcador: " + rodou);
  console.log("t2 ok: troca no lugar + relançamento + sem resíduo");
  console.log("--- log do ajudante ---");
  console.log(fs.readFileSync(log, "utf8"));
  fs.rmSync(dir, { recursive: true, force: true });
}

t2().then(() => console.log("TODOS OS TESTES PASSARAM")).catch((e) => { console.error("FALHOU:", e); process.exit(1); });
