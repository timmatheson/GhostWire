const { contextBridge, ipcRenderer, webUtils } = require('electron')

const invoke = async (name, ...args) => {
  const r = await ipcRenderer.invoke(name, ...args)
  if (r.error) throw new Error(r.error)
  return r.value
}
contextBridge.exposeInMainWorld('gw', {
  call: (method, ...args) => invoke('call', method, ...args),
  pick: kind => invoke('pick', kind),
  reveal: what => invoke('reveal', what),
  copy: text => invoke('copy', text),
  paste: () => invoke('paste'),
  web: url => invoke('web', url),
  info: () => invoke('info'),
  links: () => invoke('links'),
  updates: act => invoke('updates', act),
  works: () => invoke('works'),
  window: act => invoke('window', act),
  pathOf: file => webUtils.getPathForFile(file),
  onPush: fn => { ipcRenderer.on('push', (_e, name, data) => fn(name, data)) }
})
