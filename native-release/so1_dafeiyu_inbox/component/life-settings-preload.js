const {ipcRenderer,contextBridge}=require('electron');
contextBridge.exposeInMainWorld('fishSettings',{
  options:patch=>ipcRenderer.invoke('inbox:fun-options',patch),
  life:patch=>ipcRenderer.invoke('inbox:life',patch),
  persona:edit=>ipcRenderer.invoke('inbox:life-persona',edit)
});
