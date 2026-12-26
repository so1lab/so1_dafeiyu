const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('hand',{
  send:(op,index)=>ipcRenderer.send('hands:control',op,index),
  watch:fn=>ipcRenderer.on('hands:status',(_,data)=>fn(data))
});
