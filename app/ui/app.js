"use strict";
/* Renderer do Guia Grim Dawn: duas abas (Níveis / Missões).
 * Item feito some da lista; progresso salvo pelo processo principal.
 * O conteúdo chega pronto (HTML) do conteudo.json — embutido ou
 * baixado na atualização automática. */
let E = null; // estado vindo do main
let abaAtual = "niveis";
let mostrarFeitas = { niveis: false, missoes: false };

const $ = (s) => document.querySelector(s);

function itens(aba) { return aba === "niveis" ? E.niveis : E.missoes; }
function feitosSet(aba) { return new Set(E.feitos[aba] || []); }

function render() {
  $("#build-line").textContent = E.meta.build;
  $("#regra").textContent = E.meta.regra;
  $("#versoes").textContent = "Programa " + E.versoes.app + " · Conteúdo do guia " + E.versoes.conteudo +
    (E.versoes.fonteConteudo === "baixado" ? " (atualizado pela internet)" : "");
  $("#rodape").textContent = E.meta.versaoJogo;
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("ativa", t.dataset.aba === abaAtual));
  renderPainel();
  renderReferencia();
}

function renderPainel() {
  const aba = abaAtual;
  const lista = itens(aba);
  const feitos = feitosSet(aba);
  const pendentes = lista.filter((i) => !feitos.has(i.id));
  const feitas = lista.filter((i) => feitos.has(i.id));
  const total = lista.length;
  const pct = total ? Math.round((feitas.length / total) * 100) : 0;
  let h = "";

  h += `<div class="barra"><div style="width:${pct}%" class="${feitas.length === total ? "completo" : ""}"></div></div>`;
  h += `<p class="contagem">${feitas.length} de ${total} feitas nesta aba.</p>`;

  if (pendentes.length === 0) {
    h += `<div class="proxima"><p class="rotulo">Tudo feito</p><h2>Você fez tudo desta aba. 🎉</h2>` +
      `<div class="acoes"><button class="btn" data-acao="recomecar">Recomeçar esta aba do zero</button></div></div>`;
  } else {
    const prox = pendentes[0];
    h += `<div class="proxima"><p class="rotulo">Próxima · ${esc(prox.grupo)}</p>` +
      `<h2>${esc(prox.titulo)}</h2><span class="tipo">${esc(prox.tipo)}</span>` +
      `<div class="corpo">${prox.corpo}</div>` +
      `<div class="acoes">` +
      (feitas.length ? `<button class="btn" data-acao="voltar">← Voltar</button>` : "") +
      `<button class="btn-feito" data-acao="feito" data-id="${prox.id}">✓ Feito</button></div></div>`;

    /* restantes agrupados */
    let grupoAtual = null;
    h += `<div id="restantes">`;
    for (const item of pendentes.slice(1)) {
      if (item.grupo !== grupoAtual) {
        if (grupoAtual !== null) h += `</ul>`;
        grupoAtual = item.grupo;
        h += `<h3 class="grupo-titulo">${esc(grupoAtual)}</h3><ul class="lista">`;
      }
      h += `<li class="item"><div class="linha"><span class="titulo">${esc(item.titulo)}<span class="tipo">${esc(item.tipo)}</span></span>` +
        `<button class="btn-mini" data-acao="feito" data-id="${item.id}">Feito</button></div>` +
        `<details class="passo"><summary>Ver o passo a passo</summary><div class="corpo">${item.corpo}</div></details></li>`;
    }
    if (grupoAtual !== null) h += `</ul>`;
    h += `</div>`;
  }

  if (feitas.length) {
    h += `<div class="feitas"><button class="btn" data-acao="toggle-feitas">${mostrarFeitas[aba] ? "Esconder as que já fiz" : "Mostrar as que já fiz (" + feitas.length + ") — pra desmarcar se errei"}</button>`;
    if (mostrarFeitas[aba]) {
      h += `<ul class="lista" style="margin-top:10px">`;
      for (const item of feitas) {
        h += `<li class="item"><div class="linha"><span class="check">✓</span><span class="titulo">${esc(item.titulo)}<span class="tipo">${esc(item.tipo)} · ${esc(item.grupo)}</span></span>` +
          `<button class="btn-claro" data-acao="desmarcar" data-id="${item.id}">Desmarcar</button></div></li>`;
      }
      h += `</ul><div class="acoes"><button class="btn" data-acao="recomecar">Recomeçar esta aba do zero</button></div>`;
    }
    h += `</div>`;
  }

  $("#painel").innerHTML = h;
}

function renderReferencia() {
  const r = E.referencia;
  if (!r || $("#referencia").dataset.pronto) return;
  $("#referencia").dataset.pronto = "1";
  let h = "";
  h += `<section class="ref"><details><summary>Notas do guia</summary>`;
  for (const n of r.notas) {
    h += `<p style="margin-top:10px"><strong>${esc(n.rotulo)}:</strong> ${n.texto ? esc(n.texto) : ""}</p>`;
    if (n.lista) h += `<ul>${n.lista.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
  }
  h += `</details></section>`;
  h += `<section class="ref"><details><summary>O básico — o jogo em palavras simples</summary><dl>`;
  for (const b of r.basico) h += `<dt>${esc(b.termo)}</dt><dd>${esc(b.texto)}</dd>`;
  h += `</dl></details></section>`;
  const bt = r.botoes;
  h += `<section class="ref"><details><summary>Botões finais — a barra montada</summary>` +
    `<h3>Botões de combate (${bt.combate.length})</h3><ul class="lista">` +
    bt.combate.map((b) => `<li class="item"><span class="titulo">${esc(b.botao)}</span><span class="tipo">${esc(b.quando)}</span></li>`).join("") +
    `</ul><h3>Liga-e-esquece (${bt.liga_e_esquece.length})</h3><ul class="lista">` +
    bt.liga_e_esquece.map((b) => `<li class="item"><span class="titulo">${esc(b.botao)}</span><span class="tipo">${esc(b.quando)}</span></li>`).join("") +
    `</ul><p>${esc(bt.total)}</p><p class="dim">${esc(bt.opcional || "")}</p></details></section>`;
  h += `<section class="ref"><details><summary>Avisos</summary><ul>` +
    r.avisos.map((a) => `<li style="margin:6px 0">${esc(a)}</li>`).join("") + `</ul></details></section>`;
  $("#referencia").innerHTML = h;
}

function esc(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

document.addEventListener("click", async (ev) => {
  const tab = ev.target.closest(".tab");
  if (tab) { abaAtual = tab.dataset.aba; render(); return; }
  const btn = ev.target.closest("[data-acao]");
  if (!btn) return;
  const aba = abaAtual;
  const acao = btn.dataset.acao;
  if (acao === "feito") { E.feitos = await window.api.marcar(aba, btn.dataset.id); renderPainel(); }
  else if (acao === "desmarcar") { E.feitos = await window.api.desmarcar(aba, btn.dataset.id); renderPainel(); }
  else if (acao === "voltar") {
    const feitos = feitosSet(aba);
    const lista = itens(aba);
    const ultimo = [...lista].reverse().find((i) => feitos.has(i.id));
    if (ultimo) { E.feitos = await window.api.desmarcar(aba, ultimo.id); renderPainel(); }
  }
  else if (acao === "recomecar") { E.feitos = await window.api.recomecar(aba); mostrarFeitas[aba] = false; renderPainel(); }
  else if (acao === "toggle-feitas") { mostrarFeitas[aba] = !mostrarFeitas[aba]; renderPainel(); }
});

$("#btn-verificar").addEventListener("click", async () => {
  $("#update-status").textContent = "Verificando…";
  const r = await window.api.verificar();
  if (r && r.erro) $("#update-status").textContent = "Não deu pra verificar: " + r.erro;
});

window.api.onStatus((s) => { $("#update-status").textContent = s.msg; });
window.api.onConteudoTrocado(async () => {
  E = await window.api.estado();
  delete $("#referencia").dataset.pronto;
  $("#referencia").innerHTML = "";
  render();
});

(async () => {
  E = await window.api.estado();
  render();
})();
