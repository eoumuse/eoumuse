/* Browser-local storage for the sound garden. Audio and gestures stay in the instrument. */
(() => {
  'use strict';
  const stateKey = 'otononiwa.loopna.release-to-loop.state.v1';
  let savedState = null;
  try { savedState = JSON.parse(localStorage.getItem(stateKey) || 'null'); } catch {}
  window.openai = {
    widgetState: savedState,
    setWidgetState(state) {
      this.widgetState = state;
      try { localStorage.setItem(stateKey,JSON.stringify(state)); return Promise.resolve(); }
      catch(error) { return Promise.reject(error); }
    }
  };
  function database() {
    return new Promise((resolve,reject) => {
      const request = indexedDB.open('otononiwa.loopna.source.v1',1);
      request.onupgradeneeded = () => request.result.createObjectStore('source');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  async function sourceTransaction(mode,operation) {
    const db = await database();
    try {
      return await new Promise((resolve,reject) => {
        const tx = db.transaction('source',mode);
        const request = operation(tx.objectStore('source'));
        tx.oncomplete = () => resolve(request.result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('保存できませんでした'));
      });
    } finally { db.close(); }
  }
  window.loopnaPlatform = {
    cacheSample: async file => {
      const bytes = await file.arrayBuffer();
      await sourceTransaction('readwrite',store=>store.put({name:file.name,type:file.type,bytes},'current'));
    },
    readSample: async () => {
      const source = await sourceTransaction('readonly',store=>store.get('current'));
      return source ? new File([source.bytes],source.name,{type:source.type}) : null;
    },
    clearSample: () => sourceTransaction('readwrite',store=>store.delete('current')),
    playing: () => {}
  };
})();
