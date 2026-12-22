# Guia Grim Dawn PC

Programa de PC (Windows) do guia **Druid do Raio** do Grim Dawn, em linguagem simples, pra acompanhar a campanha sem se perder:

- **Aba Níveis** — onde pôr cada ponto, nível por nível (skills, devoção e fases de equipamento).
- **Aba Missões** — as missões na ordem da campanha (santuários com o "onde fica" de cada um, e o endgame).
- Fez uma? Toca em **Feito** — ela some da lista e o progresso fica salvo.

## Um arquivo só

Baixe o `GuiaGrimDawn.exe` da release mais nova e clique duas vezes. Não instala nada, não cria pasta: o arquivo É o programa. Pode deixar na Área de Trabalho ou onde quiser.

## Atualização automática

- **Conteúdo do guia** (missões/níveis): o programa confere sozinho ao abrir e pelo botão "Verificar atualizações". Achou conteúdo novo, baixa e troca **na hora, sem fechar** — e o progresso não se perde.
- **O programa em si**: quando sai versão nova, ele baixa, confere (tamanho + SHA-256), troca o próprio arquivo no lugar e **reabre sozinho já atualizado**. No fim fica um exe só, sem pasta de versão antiga. Os dados (progresso) moram em `%APPDATA%\GuiaGrimDawn` e sobrevivem a tudo.

## Desenvolvimento

- `app/` — código Electron (processo principal, atualizador e interface).
- `conteudo/conteudo.json` — o conteúdo do guia, versionado (`conteudoVersao`). É este arquivo que o programa baixa nas atualizações de conteúdo.
- `tools/gerar-conteudo.js` — gera o `conteudo.json` a partir dos dados do guia.
- `testes/` — testes do atualizador (Node puro).

Build: `cd app && npm install && npm run dist` gera o `GuiaGrimDawn.exe` portátil em `build/`.
