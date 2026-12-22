"use strict";
/* Gera o conteudo.json do Guia Grim Dawn PC a partir das MESMAS fontes
 * do Space (guia-grim-dawn-missoes): guia.json (idêntico ao de
 * ~/workspace/grim-dawn-guia/guia.json), data/locais.ts (linhas
 * "Onde fica:" e "Ponto deste santuário:") e data/guia.ts (seção BASICO). Os textos dos corpos
 * replicam, frase por frase, os componentes do App.tsx do Space
 * (PontosBody, DevocaoBody, SantuarioBody, FaseBody, endgame e
 * ReferenceSections), com uma adaptação: na estrutura de duas abas,
 * a Devoção mora na aba Níveis, e o texto do santuário aponta pra lá.
 *
 * Uso: node gerar-conteudo.js [--versao N] [--extra-aviso "texto"]
 * Saída: ../conteudo/conteudo.json
 */
const fs = require("fs");
const path = require("path");

const SPACE_DATA = path.join(process.env.HOME, "workspace/ts-spaces/guia-grim-dawn-missoes/client/src/data");
const args = process.argv.slice(2);
function argVal(nome, padrao) {
  const i = args.indexOf(nome);
  return i >= 0 && args[i + 1] ? args[i + 1] : padrao;
}
const VERSAO = Number(argVal("--versao", "1"));
const EXTRA_AVISO = argVal("--extra-aviso", null);

const guia = JSON.parse(fs.readFileSync(path.join(SPACE_DATA, "guia.json"), "utf8"));

/* --- extrai COMO_CHEGAR de locais.ts (arquivo nosso, formato simples) --- */
function extrairObjeto(tsPath, nome) {
  const src = fs.readFileSync(tsPath, "utf8");
  const marca = src.indexOf(nome);
  if (marca < 0) throw new Error("não achei " + nome + " em " + tsPath);
  const abre = src.indexOf("{", marca);
  const fecha = src.lastIndexOf("}");
  const texto = src.slice(abre, fecha + 1);
  return new Function("return (" + texto + ")")();
}
function extrairBasico(tsPath) {
  const src = fs.readFileSync(tsPath, "utf8");
  const marca = src.indexOf("export const BASICO");
  const abre = src.indexOf("[", marca);
  const fecha = src.indexOf("];", abre);
  const texto = src.slice(abre, fecha + 1);
  return new Function("return (" + texto + ")")();
}
/* extrai um objeto `export const NOME = { ... }` casando as chaves
 * (serve pros objetos que NÃO são o último do arquivo, onde o truque
 * do lastIndexOf de extrairObjeto não vale) */
function extrairObjetoBalanceado(tsPath, nome) {
  const src = fs.readFileSync(tsPath, "utf8");
  const marca = src.indexOf(nome);
  if (marca < 0) throw new Error("não achei " + nome + " em " + tsPath);
  const abre = src.indexOf("{", marca);
  let prof = 0, emStr = false, esc = false, fim = -1;
  for (let i = abre; i < src.length; i++) {
    const ch = src[i];
    if (emStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') emStr = false;
    } else if (ch === '"') emStr = true;
    else if (ch === "{") prof++;
    else if (ch === "}") { prof--; if (prof === 0) { fim = i; break; } }
  }
  if (fim < 0) throw new Error("objeto " + nome + " sem fechamento em " + tsPath);
  return new Function("return (" + src.slice(abre, fim + 1) + ")")();
}
const COMO_CHEGAR = extrairObjeto(path.join(SPACE_DATA, "locais.ts"), "COMO_CHEGAR");
const PONTO_DO_SANTUARIO = extrairObjetoBalanceado(path.join(SPACE_DATA, "locais.ts"), "PONTO_DO_SANTUARIO");
const BASICO = extrairBasico(path.join(SPACE_DATA, "guia.ts"));

/* --- utilidades (portadas do App.tsx/timeline.ts do Space) --- */
function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
/* Cor de cada afinidade no painel Afinidades do jogo — exibida entre
 * parênteses junto do nome nas listagens ("Feérico (verde) 13"), pro
 * leigo saber qual bolinha colorida é qual. As chaves do guia.json
 * NÃO mudam; a cor entra só na renderização, igual ao App.tsx. */
const AFINIDADE_COR = {
  "Feérico": "verde",
  "Caos": "vermelho",
  "Ascendente": "roxo",
  "Ordem": "amarelo",
  "Primordial": "azul",
};
function afinidadeLabel(k, v) {
  const cor = AFINIDADE_COR[k];
  return cor ? `${k} (${cor}) ${v}` : `${k} ${v}`;
}
function tipoLabel(tipo) {
  if (tipo === "barra") return "Barra de masteria (não é skill)";
  if (tipo.startsWith("melhoria")) return "Melhoria (" + tipo.replace("melhoria do ", "") + ")";
  if (tipo === "passiva" || tipo.startsWith("passiva")) return "Passiva (sem botão)";
  if (tipo.includes("botao principal")) return "Skill — teu botão principal";
  if (tipo.includes("botao periodico")) return "Skill — botão de tempos em tempos";
  if (tipo.includes("so em chefe")) return "Skill — botão só em chefe";
  if (tipo.includes("so emergencia")) return "Skill — botão só de emergência";
  if (tipo.includes("toggle")) return "Liga-e-esquece (aperta 1x ao entrar)";
  return tipo;
}
function atributoCurto(atributo) {
  const corte = atributo.indexOf(" - excecao:");
  return corte === -1 ? atributo : atributo.slice(0, corte);
}
function shrineAnchor(ordem) {
  if (ordem <= 9) return 9;
  if (ordem <= 16) return 19;
  if (ordem <= 25) return 29;
  if (ordem <= 32) return 39;
  if (ordem <= 38) return 49;
  return 50;
}
function shrinePrimary(ordem) { return shrineAnchor(ordem) + 0.5 + ordem * 0.002; }
function degrauTitulo(degrau) {
  const semNumero = degrau.replace(/^\d+\.\s*/, "");
  const corte = semNumero.split(/[(]|->|→/)[0] ?? semNumero;
  return corte.trim().replace(/[,\s]+$/, "");
}

/* --- corpos (HTML) --- */
function corpoPontos(n) {
  const passos = n.passos.map((p) =>
    `<li class="passo"><span class="ordem">${esc(p.ordem)}: </span>` +
    `<span class="acao">${esc(p.acao)}</span>` +
    `<span class="sub">${esc(tipoLabel(p.tipo))} · fica com ${esc(p.total_apos)}</span></li>`).join("");
  return `<p>Você acabou de subir pro <strong>nível ${n.nivel}</strong> e ganhou <strong>${n.pontos_ganhos} ${n.pontos_ganhos === 1 ? "ponto" : "pontos"} de skill</strong> (skill é o quadradinho da árvore da sua classe). Põe eles <strong>exatamente nesta ordem</strong>:</p>` +
    `<ol class="passos">${passos}</ol>` +
    `<p class="mt"><span class="b">Ponto de atributo:</span> ${esc(atributoCurto(n.atributo))}</p>` +
    `<p class="dim">Atributo é o outro ponto que vem junto a cada nível: você põe em Físico, Agilidade ou Espírito. Físico = vida e defesa, por isso quase tudo vai nele.</p>`;
}
/* Gavião x Falcão: constelações vizinhas no mapa de devoção; o Space
 * acrescenta o aviso "(não é o Falcão)" no título e no corpo dos itens
 * de devoção do Gavião (App.tsx/niveis.ts). Espelhado aqui pro exe. */
function rotuloConstelacao(p) {
  return p.constelacao === "Gavião" ? p.constelacao + " (não é o Falcão)" : p.constelacao;
}
function corpoDevocao(p) {
  const af = Object.entries(p.afinidade_apos_constelacao).filter(([, v]) => v > 0);
  let h = `<p>Devoção é o <strong>céu de estrelas</strong> que abre pela ficha do personagem. Você gasta nele os pontos que ganha nos santuários.</p>` +
    `<p class="mt">Abre a Devoção e pega a <strong>estrela ${p.estrela}</strong> da constelação <strong>${esc(rotuloConstelacao(p))}</strong>.</p>` +
    `<p class="mt dim">O que ela te dá: ${esc(p.efeito)}</p>`;
  if (af.length) h += `<p class="sub mt">Afinidade (a "moeda" que destrava as próximas constelações) ao fechar esta: ${af.map(([k, v]) => esc(afinidadeLabel(k, v))).join(" · ")}</p>`;
  return h;
}
function corpoSantuario(s, anterior) {
  const restaurar = s.tipo.startsWith("Restaurar");
  const como = COMO_CHEGAR[s.ordem];
  const ponto = PONTO_DO_SANTUARIO[s.ordem];
  let h = `<p>Santuário é um <strong>altar quebrado no mapa</strong>. Este fica em <strong>${esc(s.lugar)}</strong>, na parte da história chamada <strong>${esc(s.ato)}</strong>` +
    (anterior
      ? ` — é o próximo depois do santuário de ${esc(anterior.lugar)}, seguindo as missões da campanha`
      : ` — é o primeiro da rota, logo no começo da campanha`) + `.</p>`;
  if (como) h += `<p class="mt"><strong>Onde fica:</strong> ${esc(como)}</p>`;
  h += `<p class="mt"><span class="chip">${esc(s.tipo)}</span></p>` +
    `<p class="mt">${restaurar
      ? "Restaurar quer dizer: chega perto do altar, aperta nele e entrega o item que ele pedir na tela."
      : "Limpar quer dizer: aperta no altar e mata a onda de monstros que aparece em volta."}</p>` +
    `<p class="mt"><strong>O que você ganha:</strong> 1 ponto de devoção — é o ponto que você gasta na Devoção, na aba Níveis.</p>`;
  if (ponto) h += `<p class="mt">${esc(ponto)}</p>`;
  return h;
}
function corpoFase(f) {
  const campos = [
    ["Arma", f.arma], ["Por quê", f.porque], ["Prioridade", f.prioridade],
    ["Componente", f.componente], ["Componentes", f.componentes],
    ["Afixos bons", f.afixos_bons], ["Augmentos", f.augmentos], ["Regra", f.regra],
  ].filter(([, v]) => v);
  return `<p>Equipamento é a arma e as peças que você veste. Esta missão é a regra do que procurar nesta fase do jogo:</p>` +
    `<div class="campos">${campos.map(([r, v]) => `<div class="campo"><span class="rotulo">${esc(r)}</span><span>${esc(v)}</span></div>`).join("")}</div>`;
}
function corpoEndgame(degrau, idx) {
  return (idx === 0
    ? `<p>Endgame é o que vem <strong>depois de terminar a campanha</strong>: os desafios finais do jogo. Vai um de cada vez, do mais fácil pro mais difícil.</p>`
    : "") + `<p class="mt">${esc(degrau)}</p>`;
}

/* --- monta as duas abas --- */
const KIND_LABEL = { pontos: "Pontos do nível", devocao: "Devoção", santuarios: "Santuário", equipamento: "Equipamento", endgame: "Endgame" };
const brutos = []; // {id, kind, index, primary, secondary, seq, grupoNum, item}
let seq = 0;

guia.niveis.forEach((n, i) => {
  brutos.push({
    id: `pontos-${i}`, kind: "pontos", index: i, primary: n.nivel, secondary: 0, seq: seq++, grupoNum: n.nivel,
    item: { id: `pontos-${i}`, tipo: KIND_LABEL.pontos, titulo: `Nível ${n.nivel} — onde pôr os pontos`, grupo: `Nível ${n.nivel}`, corpo: corpoPontos(n) },
  });
});
const faseAnchor = [
  { primary: 2, secondary: 1, group: 2 },
  { primary: 40, secondary: 1, group: 40 },
  { primary: 2, secondary: 2, group: 2 },
  { primary: 2, secondary: 3, group: 2 },
];
guia.equipamento_por_fase.forEach((f, i) => {
  const a = faseAnchor[i] || faseAnchor[0];
  brutos.push({
    id: `equipamento-${i}`, kind: "equipamento", index: i, primary: a.primary, secondary: a.secondary, seq: seq++, grupoNum: a.group,
    item: { id: `equipamento-${i}`, tipo: KIND_LABEL.equipamento, titulo: f.fase, grupo: `Nível ${a.group}`, corpo: corpoFase(f) },
  });
});
guia.devocao.ordem.forEach((p, i) => {
  const totalSant = guia.santuarios.rota_normal_em_ordem.length;
  const primary = p.numero <= totalSant ? shrinePrimary(p.numero) + 0.001 : 50.5 + p.numero * 0.002 + 0.001;
  const grupoNum = p.numero <= 38 ? shrineAnchor(p.numero) : 50;
  brutos.push({
    id: `devocao-${i}`, kind: "devocao", index: i, primary, secondary: 3, seq: seq++, grupoNum,
    item: { id: `devocao-${i}`, tipo: KIND_LABEL.devocao, titulo: rotuloConstelacao(p), grupo: `Nível ${grupoNum}`, corpo: corpoDevocao(p) },
  });
});
const niveis = brutos
  .slice()
  .sort((a, b) => a.primary - b.primary || a.secondary - b.secondary || a.seq - b.seq)
  .map((b) => b.item);

const missoes = [];
guia.santuarios.rota_normal_em_ordem.forEach((s, i) => {
  const anterior = i > 0 ? guia.santuarios.rota_normal_em_ordem[i - 1] : undefined;
  missoes.push({ id: `santuarios-${i}`, tipo: KIND_LABEL.santuarios, titulo: s.lugar, grupo: s.ato, corpo: corpoSantuario(s, anterior) });
});
guia.endgame.escada_de_conteudo.forEach((d, i) => {
  missoes.push({ id: `endgame-${i}`, tipo: KIND_LABEL.endgame, titulo: degrauTitulo(d), grupo: "Endgame — depois do nível 100", corpo: corpoEndgame(d, i) });
});

/* --- referência (ReferenceSections + BASICO + botões) --- */
const exemplo = guia.niveis[0];
const corteExc = exemplo ? exemplo.atributo.indexOf(" - excecao:") : -1;
const notas = [
  { rotulo: "Santuários", texto: guia.santuarios.regra },
];
if (exemplo && corteExc !== -1) {
  notas.push({ rotulo: "Exceção do atributo", texto: exemplo.atributo.slice(corteExc + " - excecao:".length).trim() });
}
notas.push({ rotulo: "Devoção — poderes amarrados", lista: guia.devocao.poderes_amarrados });
notas.push({
  rotulo: "Afinidade final da devoção",
  texto: Object.entries(guia.devocao.afinidade_final).filter(([, v]) => v > 0).map(([k, v]) => afinidadeLabel(k, v)).join(" · "),
});
notas.push({ rotulo: "Equipamento final (endgame)", texto: guia.endgame.gear_final_alvo });
notas.push({ rotulo: "Metas do endgame", lista: guia.endgame.metas });
notas.push({ rotulo: "Devoção no endgame", texto: guia.endgame.devocao_final });
notas.push({ rotulo: "Veredito honesto", texto: guia.endgame.veredito_honesto });
notas.push({ rotulo: "Ajuste opcional", texto: guia.endgame.ajuste_minimo_opcional });

const avisos = guia.avisos.slice();
if (EXTRA_AVISO) avisos.push(EXTRA_AVISO);

/* Regra do ponto extra de missão: no guia.json ela só vive em
 * avisos (recolhido no fim da página) e ele se assustou ao ganhar
 * um ponto fora da ordem. Sem release de exe, o cartão persistente
 * que o conteúdo controla é o de regra no topo (meta.regra, acima
 * das abas, visível ao abrir) — o texto entra ali, junto da regra
 * de ouro. Contagens, ordem e ids dos itens não mudam. */
const REGRA_PONTO_EXTRA =
  "Ponto extra de missão (passiva ou atributo): deixa parado e não marca nada aqui. " +
  "Segue só os pontos de nível, na ordem. No fim (nível 100), gasta os extras de passiva nesta ordem: " +
  "Espelho de Ereoctes até 5, Concentração Interior até 12, Pele de Carvalho até 8, Turbilhão até 10. " +
  "Extra de atributo: Físico (ou o que faltar pra equipar).";

const conteudo = {
  conteudoVersao: VERSAO,
  geradoEm: new Date().toISOString(),
  meta: {
    titulo: "Druid do Raio",
    tituloGuia: guia.meta.titulo,
    build: guia.meta.build,
    regra: guia.meta.regra_de_ouro + " " + REGRA_PONTO_EXTRA,
    versaoJogo: guia.meta.versao_do_jogo,
  },
  niveis,
  missoes,
  referencia: {
    basico: BASICO,
    botoes: guia.botoes_finais,
    notas,
    avisos,
  },
};

const out = path.join(__dirname, "..", "conteudo", "conteudo.json");
fs.writeFileSync(out, JSON.stringify(conteudo, null, 1));
console.log("conteudo.json v" + VERSAO + ": niveis=" + niveis.length + " missoes=" + missoes.length +
  " (santuarios=" + guia.santuarios.rota_normal_em_ordem.length + ", endgame=" + guia.endgame.escada_de_conteudo.length + ")" +
  " comOndeFica=" + Object.keys(COMO_CHEGAR).length +
  " comPonto=" + Object.keys(PONTO_DO_SANTUARIO).length + " -> " + out);
