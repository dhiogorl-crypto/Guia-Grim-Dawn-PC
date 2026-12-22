"use strict";
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("api", {
  estado: () => ipcRenderer.invoke("estado"),
  marcar: (aba, id) => ipcRenderer.invoke("marcar", aba, id),
  desmarcar: (aba, id) => ipcRenderer.invoke("desmarcar", aba, id),
  recomecar: (aba) => ipcRenderer.invoke("recomecar", aba),
  verificar: () => ipcRenderer.invoke("verificar"),
  onStatus: (cb) => ipcRenderer.on("update-status", (_e, s) => cb(s)),
  onConteudoTrocado: (cb) => ipcRenderer.on("conteudo-trocado", (_e, estado) => cb(estado)),
});
