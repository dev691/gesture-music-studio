const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('gestureStudioDesktop', {
  isElectron: true,
  platform: process.platform,
  arch: process.arch
});
