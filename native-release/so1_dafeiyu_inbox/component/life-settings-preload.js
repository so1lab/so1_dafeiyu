const {ipcRenderer,contextBridge}=require('electron');
contextBridge.exposeInMainWorld('fishSettings',{
  recommendation:()=>ipcRenderer.send('inbox:settings-recommendation'),
  workshop:(op,input)=>ipcRenderer.invoke('inbox:workshop',op,input),
  scene:(operation,sequence)=>ipcRenderer.invoke('inbox:scene-preview',operation,sequence),
  api:action=>ipcRenderer.invoke('inbox:api-settings',action),
  options:patch=>ipcRenderer.invoke('inbox:fun-options',patch),
  memory:(action,value)=>ipcRenderer.invoke('inbox:memory-settings',action,value),
  life:patch=>ipcRenderer.invoke('inbox:life',patch),
});
