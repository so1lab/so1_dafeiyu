const {ipcRenderer,contextBridge}=require('electron');
contextBridge.exposeInMainWorld('fishSettings',{
  options:patch=>ipcRenderer.invoke('inbox:fun-options',patch),
  memory:(action,value)=>ipcRenderer.invoke('inbox:memory-settings',action,value),
  life:patch=>ipcRenderer.invoke('inbox:life',patch),
});
