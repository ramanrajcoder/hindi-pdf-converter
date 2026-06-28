/**
 * Hindi PDF Converter
 * Mobile-first web app — टेक्स्ट और इमेज से PDF बनाएं
 * Vanilla JS | jsPDF | IndexedDB | PWA
 */

'use strict';

/* ========================================
   UTILITY FUNCTIONS
   ======================================== */
const Utils = {
  /**
   * Show toast notification
   * @param {string} msg - Message in Hindi
   * @param {'success'|'error'|''} type
   */
  toast(msg, type = '') {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.className = `toast${type ? ' ' + type : ''} show`;
    clearTimeout(Utils._toastTimer);
    Utils._toastTimer = setTimeout(() => { t.className = 'toast'; }, 3000);
  },

  /** Show/hide loading overlay */
  showLoading(msg = 'PDF बन रही है...') {
    const el = document.getElementById('loading');
    el.querySelector('.loading-text').textContent = msg;
    el.style.display = 'flex';
  },

  hideLoading() {
    document.getElementById('loading').style.display = 'none';
  },

  /** Format date to Hindi-readable string */
  formatDate(ts) {
    const d = new Date(ts);
    return d.toLocaleDateString('hi-IN', { day: '2-digit', month: 'long', year: 'numeric' });
  },

  formatTime(ts) {
    const d = new Date(ts);
    return d.toLocaleTimeString('hi-IN', { hour: '2-digit', minute: '2-digit' });
  },

  /** Generate filename from current date */
  filename(prefix = 'PDF') {
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    return `${prefix}_${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.pdf`;
  },

  /** Convert Blob to base64 */
  blobToBase64(blob) {
    return new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.onerror = rej;
      r.readAsDataURL(blob);
    });
  },

  /** Load image from File/Blob → HTMLImageElement */
  loadImage(src) {
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = rej;
      img.src = typeof src === 'string' ? src : URL.createObjectURL(src);
    });
  }
};

/* ========================================
   STORAGE (IndexedDB with LocalStorage fallback)
   ======================================== */
const Storage = (() => {
  const DB_NAME  = 'HindiPDFApp';
  const DB_VER   = 1;
  const STORE    = 'pdfs';
  let   db       = null;
  let   useLocal = false;

  async function openDB() {
    if (db) return db;
    return new Promise((res, rej) => {
      if (!window.indexedDB) { useLocal = true; res(null); return; }
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = e => {
        const d = e.target.result;
        if (!d.objectStoreNames.contains(STORE)) {
          const s = d.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
          s.createIndex('ts', 'timestamp', { unique: false });
        }
      };
      req.onsuccess = e => { db = e.target.result; res(db); };
      req.onerror   = () => { useLocal = true; res(null); };
    });
  }

  return {
    /** Save a PDF record. Returns id. */
    async save(record) {
      await openDB();
      if (useLocal) {
        const arr = JSON.parse(localStorage.getItem('pdf_history') || '[]');
        record.id = Date.now();
        arr.unshift(record);
        // Keep max 20 items to avoid storage overflow
        localStorage.setItem('pdf_history', JSON.stringify(arr.slice(0, 20)));
        return record.id;
      }
      return new Promise((res, rej) => {
        const tx = db.transaction(STORE, 'readwrite');
        const req = tx.objectStore(STORE).add(record);
        req.onsuccess = () => res(req.result);
        req.onerror   = () => rej(req.error);
      });
    },

    /** Load all PDF records, newest first. */
    async getAll() {
      await openDB();
      if (useLocal) {
        return JSON.parse(localStorage.getItem('pdf_history') || '[]');
      }
      return new Promise((res, rej) => {
        const tx = db.transaction(STORE, 'readonly');
        const req = tx.objectStore(STORE).getAll();
        req.onsuccess = () => res((req.result || []).reverse());
        req.onerror   = () => rej(req.error);
      });
    },

    /** Delete a record by id. */
    async delete(id) {
      await openDB();
      if (useLocal) {
        const arr = JSON.parse(localStorage.getItem('pdf_history') || '[]');
        localStorage.setItem('pdf_history', JSON.stringify(arr.filter(r => r.id !== id)));
        return;
      }
      return new Promise((res, rej) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).delete(id);
        tx.oncomplete = res;
        tx.onerror    = () => rej(tx.error);
      });
    },

    /** Clear all records. */
    async clearAll() {
      await openDB();
      if (useLocal) { localStorage.removeItem('pdf_history'); return; }
      return new Promise((res, rej) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).clear();
        tx.oncomplete = res;
        tx.onerror    = () => rej(tx.error);
      });
    }
  };
})();

/* ========================================
   APP — SCREEN NAVIGATION
   ======================================== */
const App = {
  current: 'home',

  showScreen(name) {
    const prev = document.getElementById(`screen-${App.current}`);
    const next = document.getElementById(`screen-${name}`);
    if (!next || App.current === name) return;

    if (App.current !== 'home') {
      prev.classList.remove('active');
      prev.classList.add('slide-out');
      setTimeout(() => prev.classList.remove('slide-out'), 320);
    } else {
      prev.classList.remove('active');
    }

    next.classList.add('active');
    App.current = name;

    // Refresh history when opened
    if (name === 'history') History.render();
  },

  closeZoom() {
    document.getElementById('zoom-modal').classList.remove('open');
  }
};

/* ========================================
   TEXT TO PDF
   ======================================== */
const TextPDF = (() => {
  let _lastBlob = null;

  function getText() {
    return document.getElementById('text-input').value.trim();
  }

  function updateCounter() {
    const t = document.getElementById('text-input').value;
    document.getElementById('char-count').textContent = t.length;
    document.getElementById('word-count').textContent = t.trim() ? t.trim().split(/\s+/).length : 0;
  }

  /**
   * Generate A4 PDF from textarea text using jsPDF.
   * Uses canvas-based text rendering for proper Unicode/Hindi support.
   */
  async function buildPDF() {
    const text = getText();
    if (!text) { Utils.toast('कृपया पहले कुछ लिखें', 'error'); return null; }

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });

    // A4: 210×297mm. Margins: 20mm each side → width 170mm
    const pageW  = 210;
    const pageH  = 297;
    const margin = 20;
    const usableW = pageW - margin * 2;

    // Use canvas for Unicode rendering
    const canvas  = document.createElement('canvas');
    const DPR     = 3; // high res
    const PX_W   = Math.round(usableW * 3.7795 * DPR); // mm→px at 96dpi × DPR
    canvas.width  = PX_W;
    canvas.height = 100; // dynamic

    const ctx    = canvas.getContext('2d');
    const fontSize = 13; // pt
    const fontPx   = fontSize * DPR;
    const lineH    = fontPx * 1.7;
    const font     = `${fontPx}px "Noto Sans Devanagari", "Noto Sans", sans-serif`;

    ctx.font = font;

    // Word-wrap all lines
    const rawLines = text.split('\n');
    const wrapped  = [];
    for (const raw of rawLines) {
      if (!raw.trim()) { wrapped.push(''); continue; }
      const words = raw.split(' ');
      let cur = '';
      for (const w of words) {
        const test = cur ? cur + ' ' + w : w;
        if (ctx.measureText(test).width > PX_W) {
          if (cur) wrapped.push(cur);
          cur = w;
        } else {
          cur = test;
        }
      }
      if (cur) wrapped.push(cur);
    }

    // Render line-by-line onto PDF pages
    const mmPerPx  = (1 / DPR) / 3.7795;
    const lineHmm  = lineH * mmPerPx;
    const startY   = margin + 4;
    let   y        = startY;
    let   pageNum  = 1;

    function newPage() {
      doc.addPage();
      pageNum++;
      y = startY;
    }

    for (const line of wrapped) {
      if (y + lineHmm > pageH - margin) newPage();

      // Render this line to a thin canvas strip
      const strip = document.createElement('canvas');
      strip.width  = PX_W;
      strip.height = Math.ceil(lineH * 1.2);
      const sCtx   = strip.getContext('2d');
      sCtx.clearRect(0, 0, strip.width, strip.height);
      sCtx.font        = font;
      sCtx.fillStyle   = '#000';
      sCtx.textBaseline = 'top';
      sCtx.fillText(line, 0, 0);

      const imgData = strip.toDataURL('image/png');
      const imgH    = strip.height * mmPerPx;
      doc.addImage(imgData, 'PNG', margin, y, usableW, imgH, undefined, 'FAST');

      y += lineHmm;
    }

    return doc;
  }

  return {
    updateCounter,

    async generatePDF() {
      Utils.showLoading();
      try {
        const doc = await buildPDF();
        if (!doc) { Utils.hideLoading(); return; }
        _lastBlob = doc.output('blob');
        Utils.toast('PDF तैयार है! ✓', 'success');
      } catch(e) {
        console.error(e);
        Utils.toast('PDF बनाने में त्रुटि', 'error');
      }
      Utils.hideLoading();
    },

    async downloadPDF() {
      Utils.showLoading('डाउनलोड हो रही है...');
      try {
        if (!_lastBlob) {
          const doc = await buildPDF();
          if (!doc) { Utils.hideLoading(); return; }
          _lastBlob = doc.output('blob');
        }
        saveAs(_lastBlob, Utils.filename('Text_PDF'));
        Utils.toast('डाउनलोड शुरू हो गई ✓', 'success');
      } catch(e) {
        console.error(e);
        Utils.toast('डाउनलोड में त्रुटि', 'error');
      }
      Utils.hideLoading();
    },

    async printPDF() {
      Utils.showLoading('प्रिंट हो रही है...');
      try {
        if (!_lastBlob) {
          const doc = await buildPDF();
          if (!doc) { Utils.hideLoading(); return; }
          _lastBlob = doc.output('blob');
        }
        const url = URL.createObjectURL(_lastBlob);
        const win = window.open(url, '_blank');
        if (win) {
          win.onload = () => { win.print(); URL.revokeObjectURL(url); };
        } else {
          Utils.toast('पॉपअप ब्लॉक है, कृपया अनुमति दें', 'error');
        }
      } catch(e) {
        Utils.toast('प्रिंट में त्रुटि', 'error');
      }
      Utils.hideLoading();
    },

    async saveToHistory() {
      Utils.showLoading('इतिहास में सहेजा जा रहा है...');
      try {
        if (!_lastBlob) {
          const doc = await buildPDF();
          if (!doc) { Utils.hideLoading(); return; }
          _lastBlob = doc.output('blob');
        }
        const b64 = await Utils.blobToBase64(_lastBlob);
        await Storage.save({
          type: 'text',
          pdfData: b64,
          thumbnail: null,
          timestamp: Date.now(),
          name: Utils.filename('Text_PDF')
        });
        Utils.toast('इतिहास में सहेजा गया ✓', 'success');
      } catch(e) {
        console.error(e);
        Utils.toast('सहेजने में त्रुटि', 'error');
      }
      Utils.hideLoading();
    }
  };
})();

/* ========================================
   IMAGE TO PDF
   ======================================== */
const ImagePDF = (() => {
  let _images  = []; // { file, dataUrl, rotation }
  let _lastBlob = null;
  let _sortable = null;

  function renderGrid() {
    const grid    = document.getElementById('image-grid');
    const empty   = document.getElementById('empty-image-state');
    const countBar= document.getElementById('image-count-bar');
    const countTxt= document.getElementById('img-count-text');

    if (_images.length === 0) {
      grid.style.display    = 'none';
      empty.style.display   = 'flex';
      countBar.style.display = 'none';
      return;
    }

    grid.style.display     = 'grid';
    empty.style.display    = 'none';
    countBar.style.display = 'flex';
    countTxt.textContent   = `${_images.length} इमेज चुनी गई`;

    grid.innerHTML = _images.map((img, i) => `
      <div class="image-card" data-index="${i}" onclick="ImagePDF.toggleControls(${i})">
        <img src="${img.dataUrl}" alt="Image ${i+1}"
             style="transform: rotate(${img.rotation}deg)">
        <div class="image-card-num">${i+1}</div>
        <div class="image-card-overlay">
          <div class="image-card-controls">
            <button class="img-ctrl-btn" title="ज़ूम" onclick="event.stopPropagation();ImagePDF.zoom(${i})">🔍</button>
            <button class="img-ctrl-btn" title="घुमाएं" onclick="event.stopPropagation();ImagePDF.rotate(${i})">🔄</button>
            <button class="img-ctrl-btn delete" title="हटाएं" onclick="event.stopPropagation();ImagePDF.remove(${i})">✕</button>
          </div>
        </div>
      </div>
    `).join('');

    // Destroy old sortable, re-init
    if (_sortable) _sortable.destroy();
    _sortable = new Sortable(grid, {
      animation: 180,
      ghostClass: 'sortable-ghost',
      chosenClass: 'sortable-chosen',
      onEnd(evt) {
        const moved = _images.splice(evt.oldIndex, 1)[0];
        _images.splice(evt.newIndex, 0, moved);
        renderGrid();
      }
    });
  }

  async function loadFiles(files) {
    const arr = Array.from(files);
    for (const file of arr) {
      if (!file.type.startsWith('image/')) continue;
      const dataUrl = await new Promise(res => {
        const r = new FileReader();
        r.onload = () => res(r.result);
        r.readAsDataURL(file);
      });
      _images.push({ file, dataUrl, rotation: 0 });
    }
    _lastBlob = null;
    renderGrid();
  }

  /** Build PDF from current images. Returns jsPDF doc. */
  async function buildPDF() {
    if (_images.length === 0) { Utils.toast('कृपया पहले इमेज चुनें', 'error'); return null; }

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    const pageW = 210, pageH = 297, margin = 10;
    const usW   = pageW - margin * 2;
    const usH   = pageH - margin * 2;

    for (let i = 0; i < _images.length; i++) {
      if (i > 0) doc.addPage();

      const { dataUrl, rotation } = _images[i];

      // Create rotated canvas if needed
      let finalUrl = dataUrl;
      if (rotation !== 0) {
        const img = await Utils.loadImage(dataUrl);
        const c   = document.createElement('canvas');
        const rad = (rotation * Math.PI) / 180;
        const cos = Math.abs(Math.cos(rad));
        const sin = Math.abs(Math.sin(rad));
        c.width  = img.width  * cos + img.height * sin;
        c.height = img.width  * sin + img.height * cos;
        const ctx = c.getContext('2d');
        ctx.translate(c.width / 2, c.height / 2);
        ctx.rotate(rad);
        ctx.drawImage(img, -img.width / 2, -img.height / 2);
        finalUrl = c.toDataURL('image/jpeg', 0.92);
      }

      // Calculate fit dimensions
      const img = await Utils.loadImage(finalUrl);
      const rW  = usW / img.naturalWidth;
      const rH  = usH / img.naturalHeight;
      const r   = Math.min(rW, rH);
      const w   = img.naturalWidth  * r;
      const h   = img.naturalHeight * r;
      const x   = margin + (usW - w) / 2;
      const y   = margin + (usH - h) / 2;

      // Detect format
      const fmt = finalUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG';
      doc.addImage(finalUrl, fmt, x, y, w, h);
    }

    return doc;
  }

  /** Generate thumbnail (first image, small) */
  function getThumbnail() {
    if (_images.length === 0) return null;
    return _images[0].dataUrl;
  }

  return {
    openCamera()   { document.getElementById('camera-input').click(); },
    openGallery()  { document.getElementById('gallery-input').click(); },
    openMultiple() { document.getElementById('multi-input').click(); },

    handleFiles(files) { loadFiles(files); },

    toggleControls(i) {
      const cards = document.querySelectorAll('.image-card');
      const card  = cards[i];
      card.classList.toggle('show-controls');
    },

    rotate(i) {
      _images[i].rotation = (_images[i].rotation + 90) % 360;
      _lastBlob = null;
      renderGrid();
      Utils.toast('इमेज घुमाई गई ✓');
    },

    remove(i) {
      _images.splice(i, 1);
      _lastBlob = null;
      renderGrid();
    },

    zoom(i) {
      const modal = document.getElementById('zoom-modal');
      document.getElementById('zoom-img').src = _images[i].dataUrl;
      modal.classList.add('open');
    },

    clearAll() {
      if (_images.length === 0) return;
      _images = [];
      _lastBlob = null;
      renderGrid();
      Utils.toast('सभी इमेज हटाई गई');
    },

    async generatePDF() {
      Utils.showLoading();
      try {
        const doc = await buildPDF();
        if (!doc) { Utils.hideLoading(); return; }
        _lastBlob = doc.output('blob');
        Utils.toast('PDF तैयार है! ✓', 'success');
      } catch(e) {
        console.error(e);
        Utils.toast('PDF बनाने में त्रुटि', 'error');
      }
      Utils.hideLoading();
    },

    async downloadPDF() {
      Utils.showLoading('डाउनलोड हो रही है...');
      try {
        if (!_lastBlob) {
          const doc = await buildPDF();
          if (!doc) { Utils.hideLoading(); return; }
          _lastBlob = doc.output('blob');
        }
        saveAs(_lastBlob, Utils.filename('Image_PDF'));
        Utils.toast('डाउनलोड शुरू हो गई ✓', 'success');
      } catch(e) {
        Utils.toast('डाउनलोड में त्रुटि', 'error');
      }
      Utils.hideLoading();
    },

    async printPDF() {
      Utils.showLoading('प्रिंट हो रही है...');
      try {
        if (!_lastBlob) {
          const doc = await buildPDF();
          if (!doc) { Utils.hideLoading(); return; }
          _lastBlob = doc.output('blob');
        }
        const url = URL.createObjectURL(_lastBlob);
        const win = window.open(url, '_blank');
        if (win) {
          win.onload = () => { win.print(); URL.revokeObjectURL(url); };
        } else {
          Utils.toast('पॉपअप ब्लॉक है', 'error');
        }
      } catch(e) {
        Utils.toast('प्रिंट में त्रुटि', 'error');
      }
      Utils.hideLoading();
    },

    async saveToHistory() {
      Utils.showLoading('इतिहास में सहेजा जा रहा है...');
      try {
        if (!_lastBlob) {
          const doc = await buildPDF();
          if (!doc) { Utils.hideLoading(); return; }
          _lastBlob = doc.output('blob');
        }
        const b64   = await Utils.blobToBase64(_lastBlob);
        const thumb = getThumbnail();
        await Storage.save({
          type: 'image',
          pdfData: b64,
          thumbnail: thumb,
          timestamp: Date.now(),
          name: Utils.filename('Image_PDF')
        });
        Utils.toast('इतिहास में सहेजा गया ✓', 'success');
      } catch(e) {
        console.error(e);
        Utils.toast('सहेजने में त्रुटि', 'error');
      }
      Utils.hideLoading();
    }
  };
})();

/* ========================================
   HISTORY
   ======================================== */
const History = {
  async render() {
    const list  = document.getElementById('history-list');
    const empty = document.getElementById('history-empty');
    list.innerHTML = '';

    let records = [];
    try { records = await Storage.getAll(); } catch(e) { console.error(e); }

    if (records.length === 0) {
      empty.style.display = 'flex';
      list.style.display  = 'none';
      return;
    }

    empty.style.display = 'none';
    list.style.display  = 'flex';

    records.forEach(rec => {
      const card = document.createElement('div');
      card.className = 'history-card';

      const typeLabel = rec.type === 'text' ? '✏️ टेक्स्ट PDF' : '🖼️ इमेज PDF';

      const thumb = rec.thumbnail
        ? `<img class="history-thumb" src="${rec.thumbnail}" alt="Thumbnail">`
        : `<div class="history-thumb-placeholder">${rec.type === 'text' ? '📄' : '🖼️'}</div>`;

      card.innerHTML = `
        ${thumb}
        <div class="history-info">
          <span class="history-type-badge">${typeLabel}</span>
          <div class="history-date">${Utils.formatDate(rec.timestamp)}</div>
          <div class="history-time">${Utils.formatTime(rec.timestamp)}</div>
          <div class="history-actions">
            <button class="hist-btn" onclick="History.open(${rec.id})">खोलें</button>
            <button class="hist-btn" onclick="History.download(${rec.id})">⬇️ डाउनलोड</button>
            <button class="hist-btn" onclick="History.print(${rec.id})">🖨️ प्रिंट</button>
            <button class="hist-btn delete" onclick="History.deleteRecord(${rec.id})">✕ हटाएं</button>
          </div>
        </div>
      `;
      list.appendChild(card);
    });
  },

  async _getBlob(id) {
    const records = await Storage.getAll();
    const rec = records.find(r => r.id === id);
    if (!rec) return null;
    const res  = await fetch(rec.pdfData);
    return await res.blob();
  },

  async open(id) {
    Utils.showLoading('PDF खुल रही है...');
    try {
      const blob = await this._getBlob(id);
      if (!blob) { Utils.toast('PDF नहीं मिली', 'error'); return; }
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank');
    } catch(e) {
      Utils.toast('खोलने में त्रुटि', 'error');
    }
    Utils.hideLoading();
  },

  async download(id) {
    Utils.showLoading('डाउनलोड हो रही है...');
    try {
      const blob = await this._getBlob(id);
      if (!blob) { Utils.toast('PDF नहीं मिली', 'error'); return; }
      saveAs(blob, Utils.filename('History_PDF'));
      Utils.toast('डाउनलोड शुरू हो गई ✓', 'success');
    } catch(e) {
      Utils.toast('डाउनलोड में त्रुटि', 'error');
    }
    Utils.hideLoading();
  },

  async print(id) {
    Utils.showLoading('प्रिंट हो रही है...');
    try {
      const blob = await this._getBlob(id);
      if (!blob) { Utils.toast('PDF नहीं मिली', 'error'); return; }
      const url = URL.createObjectURL(blob);
      const win = window.open(url, '_blank');
      if (win) {
        win.onload = () => { win.print(); URL.revokeObjectURL(url); };
      } else {
        Utils.toast('पॉपअप ब्लॉक है', 'error');
      }
    } catch(e) {
      Utils.toast('प्रिंट में त्रुटि', 'error');
    }
    Utils.hideLoading();
  },

  async deleteRecord(id) {
    try {
      await Storage.delete(id);
      Utils.toast('हटाया गया ✓');
      this.render();
    } catch(e) {
      Utils.toast('हटाने में त्रुटि', 'error');
    }
  },

  async clearAll() {
    if (!confirm('क्या आप सभी PDF हटाना चाहते हैं?')) return;
    try {
      await Storage.clearAll();
      Utils.toast('सब हटाया गया ✓');
      this.render();
    } catch(e) {
      Utils.toast('त्रुटि हुई', 'error');
    }
  }
};

/* ========================================
   PWA SERVICE WORKER REGISTRATION
   ======================================== */
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./service-worker.js').catch(err => {
      console.warn('SW registration failed:', err);
    });
  });
}

/* ========================================
   KEYBOARD SHORTCUTS (Desktop)
   ======================================== */
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    App.closeZoom();
    if (App.current !== 'home') App.showScreen('home');
  }
});

/* ========================================
   PREVENT DOUBLE-TAP ZOOM ON BUTTONS
   ======================================== */
document.querySelectorAll('button').forEach(btn => {
  btn.addEventListener('touchend', e => { e.preventDefault(); btn.click(); });
});
