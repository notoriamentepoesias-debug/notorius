import { contextBridge, ipcRenderer } from 'electron'
import { API_METHODS, type Bridge } from '../shared/api'

const allowed = new Set<string>(API_METHODS)
const bridge: Bridge = {
  invoke: (method, ...args) => {
    if (!allowed.has(method)) return Promise.resolve({ ok: false, error: 'Método não permitido.' }) as any
    return ipcRenderer.invoke('ds:' + method, ...args)
  }
}
contextBridge.exposeInMainWorld('ds', bridge)
