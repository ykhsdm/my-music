// ============================================================
// My Music - メインアプリケーション
// ============================================================

// ============================
// IndexedDB データベース
// ============================
class MusicDB {
  constructor() {
    this.dbName = 'MyMusicDB';
    this.dbVersion = 1;
    this.db = null;
  }

  async open() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.dbName, this.dbVersion);
      request.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains('tracks')) {
          const trackStore = db.createObjectStore('tracks', { keyPath: 'id' });
          trackStore.createIndex('title', 'title', { unique: false });
          trackStore.createIndex('artist', 'artist', { unique: false });
          trackStore.createIndex('addedAt', 'addedAt', { unique: false });
        }
        if (!db.objectStoreNames.contains('playlists')) {
          const plStore = db.createObjectStore('playlists', { keyPath: 'id' });
          plStore.createIndex('name', 'name', { unique: false });
        }
      };
      request.onsuccess = (e) => {
        this.db = e.target.result;
        resolve(this.db);
      };
      request.onerror = (e) => reject(e.target.error);
    });
  }

  _tx(storeName, mode = 'readonly') {
    const tx = this.db.transaction(storeName, mode);
    return tx.objectStore(storeName);
  }

  async addTrack(track) {
    return new Promise((resolve, reject) => {
      const store = this._tx('tracks', 'readwrite');
      const req = store.put(track);
      req.onsuccess = () => resolve(req.result);
      req.onerror = (e) => reject(e.target.error);
    });
  }

  async getTrack(id) {
    return new Promise((resolve, reject) => {
      const store = this._tx('tracks');
      const req = store.get(id);
      req.onsuccess = () => resolve(req.result);
      req.onerror = (e) => reject(e.target.error);
    });
  }

  async getAllTracks() {
    return new Promise((resolve, reject) => {
      const store = this._tx('tracks');
      const req = store.index('addedAt').openCursor(null, 'prev');
      const results = [];
      req.onsuccess = (e) => {
        const cursor = e.target.result;
        if (cursor) {
          results.push(cursor.value);
          cursor.continue();
        } else {
          resolve(results);
        }
      };
      req.onerror = (e) => reject(e.target.error);
    });
  }

  async deleteTrack(id) {
    return new Promise((resolve, reject) => {
      const store = this._tx('tracks', 'readwrite');
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = (e) => reject(e.target.error);
    });
  }

  async addPlaylist(playlist) {
    return new Promise((resolve, reject) => {
      const store = this._tx('playlists', 'readwrite');
      const req = store.put(playlist);
      req.onsuccess = () => resolve(req.result);
      req.onerror = (e) => reject(e.target.error);
    });
  }

  async getPlaylist(id) {
    return new Promise((resolve, reject) => {
      const store = this._tx('playlists');
      const req = store.get(id);
      req.onsuccess = () => resolve(req.result);
      req.onerror = (e) => reject(e.target.error);
    });
  }

  async getAllPlaylists() {
    return new Promise((resolve, reject) => {
      const store = this._tx('playlists');
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = (e) => reject(e.target.error);
    });
  }

  async deletePlaylist(id) {
    return new Promise((resolve, reject) => {
      const store = this._tx('playlists', 'readwrite');
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = (e) => reject(e.target.error);
    });
  }
}

// ============================
// ユーティリティ
// ============================
function genId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
}

function formatTime(sec) {
  if (!sec || isNaN(sec) || !isFinite(sec)) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function parseFilename(name) {
  // 拡張子を除去
  let base = name.replace(/\.[^.]+$/, '');
  // よくある形式: "アーティスト - タイトル"
  const parts = base.split(/\s*[-–—]\s*/);
  if (parts.length >= 2) {
    return { artist: parts[0].trim(), title: parts.slice(1).join(' - ').trim() };
  }
  return { artist: '不明なアーティスト', title: base.trim() };
}

function showToast(message) {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 3000);
}

function musicNoteSVG(size = 24) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`;
}

// ============================
// アプリケーション
// ============================
class App {
  constructor() {
    this.db = new MusicDB();
    this.audio = new Audio();
    this.currentTrack = null;
    this.queue = [];          // 再生キュー (track ids)
    this.queueIndex = -1;
    this.isPlaying = false;
    this.shuffle = false;
    this.repeat = 'none'; // none, one, all
    this.currentPlaylistId = null; // 現在表示中のプレイリスト
    this.allTracks = [];
  }

  async init() {
    await this.db.open();
    this.allTracks = await this.db.getAllTracks();
    this.bindEvents();
    this.renderHome();
    this.renderLibrary();
    this.renderPlaylists();
    this.setupAudioEvents();
  }

  // ============================
  // イベントバインド
  // ============================
  bindEvents() {
    // ナビゲーション
    document.querySelectorAll('.nav-item').forEach(btn => {
      btn.addEventListener('click', () => this.navigate(btn.dataset.view));
    });

    // ファイルインポート
    const fileInput = document.getElementById('file-input');
    const triggerImport = () => fileInput.click();
    document.getElementById('btn-import').addEventListener('click', triggerImport);
    document.getElementById('btn-import-hero').addEventListener('click', triggerImport);
    document.getElementById('btn-import-lib').addEventListener('click', triggerImport);
    fileInput.addEventListener('change', (e) => this.importFiles(e.target.files));

    // プレイリスト作成
    document.getElementById('btn-new-playlist').addEventListener('click', () => this.showCreatePlaylistModal());
    document.getElementById('btn-new-playlist-hero').addEventListener('click', () => this.showCreatePlaylistModal());

    // プレイリスト詳細
    document.getElementById('btn-back-playlist').addEventListener('click', () => this.navigate('playlists'));
    document.getElementById('btn-add-to-playlist').addEventListener('click', () => this.showAddToPlaylistModal());
    document.getElementById('btn-play-playlist').addEventListener('click', () => this.playPlaylist());
    document.getElementById('btn-playlist-menu').addEventListener('click', (e) => this.showPlaylistMenu(e));

    // フルプレーヤー
    document.getElementById('btn-close-player').addEventListener('click', () => this.closeFullPlayer());
    document.getElementById('btn-play-pause').addEventListener('click', () => this.togglePlayPause());
    document.getElementById('btn-prev').addEventListener('click', () => this.prevTrack());
    document.getElementById('btn-next').addEventListener('click', () => this.nextTrack());
    document.getElementById('btn-shuffle').addEventListener('click', () => this.toggleShuffle());
    document.getElementById('btn-repeat').addEventListener('click', () => this.toggleRepeat());

    // シークバー
    const seekBar = document.getElementById('player-seek');
    seekBar.addEventListener('input', () => {
      if (this.audio.duration) {
        this.audio.currentTime = (seekBar.value / 100) * this.audio.duration;
      }
    });

    // ミニプレーヤー
    document.getElementById('mini-player-tap').addEventListener('click', (e) => {
      if (e.target.closest('.mini-control')) return;
      this.openFullPlayer();
    });
    document.getElementById('mini-play-pause').addEventListener('click', (e) => {
      e.stopPropagation();
      this.togglePlayPause();
    });
    document.getElementById('mini-next').addEventListener('click', (e) => {
      e.stopPropagation();
      this.nextTrack();
    });

    // モーダルオーバーレイ
    document.getElementById('modal-overlay').addEventListener('click', (e) => {
      if (e.target === e.currentTarget) this.closeModal();
    });

    // コンテキストメニュー閉じる
    document.addEventListener('click', () => this.closeContextMenu());

    // 検索
    document.getElementById('library-search').addEventListener('input', (e) => {
      this.filterLibrary(e.target.value);
    });
  }

  // ============================
  // ナビゲーション
  // ============================
  navigate(viewName) {
    // プレーヤー詳細画面の特別扱い
    if (viewName === 'playlist-detail') {
      // playlist-detailに切り替え - ボトムナビのhighlightは変えない
    } else {
      document.querySelectorAll('.nav-item').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.view === viewName);
      });
    }

    document.querySelectorAll('.view').forEach(view => {
      if (view.id === 'view-player') return; // プレーヤーは別管理
      view.classList.toggle('active', view.id === `view-${viewName}`);
    });
  }

  // ============================
  // 音楽インポート
  // ============================
  async importFiles(files) {
    if (!files || files.length === 0) return;

    let imported = 0;
    for (const file of files) {
      try {
        const blob = await file.arrayBuffer();
        const { title, artist } = parseFilename(file.name);
        const track = {
          id: genId(),
          title,
          artist,
          fileName: file.name,
          mimeType: file.type,
          size: file.size,
          blob: new Uint8Array(blob),
          addedAt: Date.now(),
          duration: null
        };

        // 長さを取得
        try {
          const tempUrl = URL.createObjectURL(new Blob([track.blob], { type: file.type }));
          const tempAudio = new Audio();
          track.duration = await new Promise((resolve) => {
            tempAudio.addEventListener('loadedmetadata', () => {
              resolve(tempAudio.duration);
              URL.revokeObjectURL(tempUrl);
            });
            tempAudio.addEventListener('error', () => {
              resolve(null);
              URL.revokeObjectURL(tempUrl);
            });
            tempAudio.src = tempUrl;
          });
        } catch (_) { /* ignore */ }

        await this.db.addTrack(track);
        imported++;
      } catch (err) {
        console.error('Import error:', err);
      }
    }

    if (imported > 0) {
      this.allTracks = await this.db.getAllTracks();
      this.renderHome();
      this.renderLibrary();
      showToast(`${imported}曲をインポートしました`);
    }

    // inputリセット
    document.getElementById('file-input').value = '';
  }

  // ============================
  // ホーム画面
  // ============================
  renderHome() {
    const empty = document.getElementById('home-empty');
    const recent = document.getElementById('home-recent');

    if (this.allTracks.length === 0) {
      empty.classList.remove('hidden');
      recent.classList.add('hidden');
    } else {
      empty.classList.add('hidden');
      recent.classList.remove('hidden');
      const recentTracks = this.allTracks.slice(0, 20);
      document.getElementById('recent-tracks').innerHTML = recentTracks
        .map(t => this.renderTrackItem(t))
        .join('');
      this.attachTrackListeners(document.getElementById('recent-tracks'));
    }
  }

  // ============================
  // ライブラリ画面
  // ============================
  renderLibrary() {
    const searchWrap = document.getElementById('library-search-wrap');
    const trackList = document.getElementById('library-tracks');
    const empty = document.getElementById('library-empty');

    if (this.allTracks.length === 0) {
      searchWrap.classList.add('hidden');
      trackList.innerHTML = '';
      empty.classList.remove('hidden');
    } else {
      searchWrap.classList.remove('hidden');
      empty.classList.add('hidden');
      trackList.innerHTML = this.allTracks
        .map(t => this.renderTrackItem(t))
        .join('');
      this.attachTrackListeners(trackList);
    }
  }

  filterLibrary(query) {
    const q = query.toLowerCase().trim();
    const trackList = document.getElementById('library-tracks');
    const filtered = q
      ? this.allTracks.filter(t => t.title.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q))
      : this.allTracks;
    trackList.innerHTML = filtered.map(t => this.renderTrackItem(t)).join('');
    this.attachTrackListeners(trackList);
  }

  // ============================
  // トラックアイテム描画
  // ============================
  renderTrackItem(track, options = {}) {
    const isPlaying = this.currentTrack && this.currentTrack.id === track.id;
    const playingClass = isPlaying ? ' playing' : '';
    const playingIndicator = isPlaying && this.isPlaying
      ? `<div class="playing-indicator"><span></span><span></span><span></span><span></span></div>`
      : '';
    const duration = track.duration ? formatTime(track.duration) : '';
    const removable = options.removable ? `data-removable="true"` : '';

    return `
      <div class="track-item${playingClass}" data-track-id="${track.id}" ${removable}>
        <div class="track-artwork">
          ${playingIndicator || musicNoteSVG(24)}
        </div>
        <div class="track-info">
          <div class="track-title">${this.escapeHtml(track.title)}</div>
          <div class="track-artist">${this.escapeHtml(track.artist)}</div>
        </div>
        ${duration ? `<span class="track-duration">${duration}</span>` : ''}
        <button class="track-menu-btn" data-track-id="${track.id}" aria-label="メニュー">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>
        </button>
      </div>
    `;
  }

  attachTrackListeners(container) {
    container.querySelectorAll('.track-item').forEach(item => {
      item.addEventListener('click', (e) => {
        if (e.target.closest('.track-menu-btn')) return;
        const trackId = item.dataset.trackId;
        this.playTrackById(trackId);
      });
    });

    container.querySelectorAll('.track-menu-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const trackId = btn.dataset.trackId;
        const item = btn.closest('.track-item');
        const removable = item && item.dataset.removable === 'true';
        this.showTrackContextMenu(e, trackId, removable);
      });
    });
  }

  escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  // ============================
  // プレイリスト画面
  // ============================
  async renderPlaylists() {
    const playlists = await this.db.getAllPlaylists();
    const grid = document.getElementById('playlists-grid');
    const empty = document.getElementById('playlists-empty');

    if (playlists.length === 0) {
      grid.classList.add('hidden');
      empty.classList.remove('hidden');
    } else {
      grid.classList.remove('hidden');
      empty.classList.add('hidden');
      grid.innerHTML = playlists.map(pl => `
        <div class="playlist-card" data-playlist-id="${pl.id}">
          <div class="playlist-card-cover">
            ${musicNoteSVG(40)}
          </div>
          <div class="playlist-card-info">
            <div class="playlist-card-name">${this.escapeHtml(pl.name)}</div>
            <div class="playlist-card-count">${pl.trackIds.length}曲</div>
          </div>
        </div>
      `).join('');

      grid.querySelectorAll('.playlist-card').forEach(card => {
        card.addEventListener('click', () => {
          this.openPlaylistDetail(card.dataset.playlistId);
        });
      });
    }
  }

  // ============================
  // プレイリスト詳細
  // ============================
  async openPlaylistDetail(playlistId) {
    this.currentPlaylistId = playlistId;
    const playlist = await this.db.getPlaylist(playlistId);
    if (!playlist) return;

    document.getElementById('playlist-detail-title').textContent = playlist.name;
    document.getElementById('playlist-detail-count').textContent = `${playlist.trackIds.length}曲`;

    const container = document.getElementById('playlist-detail-tracks');
    container.innerHTML = '';

    if (playlist.trackIds.length > 0) {
      const trackPromises = playlist.trackIds.map(id => this.db.getTrack(id));
      const tracks = (await Promise.all(trackPromises)).filter(Boolean);
      container.innerHTML = tracks
        .map(t => this.renderTrackItem(t, { removable: true }))
        .join('');
      this.attachTrackListeners(container);
    }

    this.navigate('playlist-detail');
  }

  showCreatePlaylistModal() {
    const content = document.getElementById('modal-content');
    content.innerHTML = `
      <div class="modal-header">
        <h2 class="modal-title">新しいプレイリスト</h2>
        <button class="icon-btn" id="modal-close" aria-label="閉じる">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
      <div class="modal-body">
        <input type="text" class="modal-input" id="input-playlist-name" placeholder="プレイリスト名" maxlength="50" autofocus />
        <div class="modal-actions">
          <button class="modal-btn modal-btn-cancel" id="modal-cancel">キャンセル</button>
          <button class="modal-btn modal-btn-confirm" id="modal-confirm">作成</button>
        </div>
      </div>
    `;
    this.openModal();

    document.getElementById('modal-close').addEventListener('click', () => this.closeModal());
    document.getElementById('modal-cancel').addEventListener('click', () => this.closeModal());
    document.getElementById('modal-confirm').addEventListener('click', () => this.createPlaylist());
    document.getElementById('input-playlist-name').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.createPlaylist();
    });

    // フォーカス
    setTimeout(() => document.getElementById('input-playlist-name').focus(), 300);
  }

  async createPlaylist() {
    const input = document.getElementById('input-playlist-name');
    const name = input.value.trim();
    if (!name) {
      input.style.borderColor = 'var(--danger)';
      return;
    }

    const playlist = {
      id: genId(),
      name,
      trackIds: [],
      createdAt: Date.now()
    };

    await this.db.addPlaylist(playlist);
    this.closeModal();
    await this.renderPlaylists();
    showToast(`「${name}」を作成しました`);
  }

  showAddToPlaylistModal() {
    if (this.allTracks.length === 0) {
      showToast('先に音楽をインポートしてください');
      return;
    }

    const content = document.getElementById('modal-content');
    content.innerHTML = `
      <div class="modal-header">
        <h2 class="modal-title">曲を追加</h2>
        <button class="icon-btn" id="modal-close" aria-label="閉じる">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
      <div class="modal-body">
        <div class="modal-track-list" id="modal-track-select">
          ${this.allTracks.map(t => `
            <div class="modal-track-item" data-track-id="${t.id}">
              <div class="checkbox"></div>
              <div class="track-info">
                <div class="track-title">${this.escapeHtml(t.title)}</div>
                <div class="track-artist">${this.escapeHtml(t.artist)}</div>
              </div>
            </div>
          `).join('')}
        </div>
        <div class="modal-actions">
          <button class="modal-btn modal-btn-cancel" id="modal-cancel">キャンセル</button>
          <button class="modal-btn modal-btn-confirm" id="modal-confirm">追加</button>
        </div>
      </div>
    `;
    this.openModal();

    // 選択トグル
    document.querySelectorAll('#modal-track-select .modal-track-item').forEach(item => {
      item.addEventListener('click', () => {
        item.classList.toggle('selected');
      });
    });

    document.getElementById('modal-close').addEventListener('click', () => this.closeModal());
    document.getElementById('modal-cancel').addEventListener('click', () => this.closeModal());
    document.getElementById('modal-confirm').addEventListener('click', () => this.addTracksToPlaylist());
  }

  async addTracksToPlaylist() {
    const selected = document.querySelectorAll('#modal-track-select .modal-track-item.selected');
    if (selected.length === 0) {
      showToast('曲を選択してください');
      return;
    }

    const playlist = await this.db.getPlaylist(this.currentPlaylistId);
    if (!playlist) return;

    const newIds = Array.from(selected).map(el => el.dataset.trackId);
    // 重複を避ける
    newIds.forEach(id => {
      if (!playlist.trackIds.includes(id)) {
        playlist.trackIds.push(id);
      }
    });

    await this.db.addPlaylist(playlist);
    this.closeModal();
    await this.openPlaylistDetail(this.currentPlaylistId);
    await this.renderPlaylists();
    showToast(`${selected.length}曲を追加しました`);
  }

  // ============================
  // コンテキストメニュー
  // ============================
  showTrackContextMenu(event, trackId, removableFromPlaylist = false) {
    event.stopPropagation();
    const menu = document.getElementById('context-menu');
    const content = document.getElementById('context-menu-content');

    let items = `
      <div class="context-menu-item" data-action="play" data-track-id="${trackId}">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>
        再生
      </div>
      <div class="context-menu-item" data-action="add-to-playlist" data-track-id="${trackId}">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
        プレイリストに追加
      </div>
    `;

    if (removableFromPlaylist) {
      items += `
        <div class="context-menu-divider"></div>
        <div class="context-menu-item" data-action="remove-from-playlist" data-track-id="${trackId}">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="5" y1="12" x2="19" y2="12"/></svg>
          プレイリストから削除
        </div>
      `;
    }

    items += `
      <div class="context-menu-divider"></div>
      <div class="context-menu-item danger" data-action="delete" data-track-id="${trackId}">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
        削除
      </div>
    `;

    content.innerHTML = items;
    menu.classList.remove('hidden');

    // 位置計算
    const rect = event.currentTarget.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    let top = rect.bottom + 4;
    let left = rect.left - menuRect.width + rect.width;
    if (left < 8) left = 8;
    if (top + menuRect.height > window.innerHeight - 80) {
      top = rect.top - menuRect.height - 4;
    }
    menu.style.top = `${top}px`;
    menu.style.left = `${left}px`;

    // アクションハンドラ
    content.querySelectorAll('.context-menu-item').forEach(item => {
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        const action = item.dataset.action;
        const tid = item.dataset.trackId;
        this.handleTrackAction(action, tid);
        this.closeContextMenu();
      });
    });
  }

  async handleTrackAction(action, trackId) {
    switch (action) {
      case 'play':
        this.playTrackById(trackId);
        break;
      case 'add-to-playlist':
        this.showSelectPlaylistModal(trackId);
        break;
      case 'remove-from-playlist':
        await this.removeTrackFromCurrentPlaylist(trackId);
        break;
      case 'delete':
        await this.deleteTrackById(trackId);
        break;
    }
  }

  async showSelectPlaylistModal(trackId) {
    const playlists = await this.db.getAllPlaylists();
    if (playlists.length === 0) {
      showToast('先にプレイリストを作成してください');
      return;
    }

    const content = document.getElementById('modal-content');
    content.innerHTML = `
      <div class="modal-header">
        <h2 class="modal-title">プレイリストに追加</h2>
        <button class="icon-btn" id="modal-close" aria-label="閉じる">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
      <div class="modal-body">
        <div class="modal-track-list">
          ${playlists.map(pl => `
            <div class="context-menu-item" data-playlist-id="${pl.id}">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M21 15V6"/><path d="M18.5 18a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z"/><path d="M12 12H3"/><path d="M16 6H3"/><path d="M12 18H3"/></svg>
              ${this.escapeHtml(pl.name)} (${pl.trackIds.length}曲)
            </div>
          `).join('')}
        </div>
      </div>
    `;
    this.openModal();

    document.getElementById('modal-close').addEventListener('click', () => this.closeModal());
    content.querySelectorAll('[data-playlist-id]').forEach(item => {
      item.addEventListener('click', async () => {
        const plId = item.dataset.playlistId;
        const pl = await this.db.getPlaylist(plId);
        if (pl && !pl.trackIds.includes(trackId)) {
          pl.trackIds.push(trackId);
          await this.db.addPlaylist(pl);
          showToast(`「${pl.name}」に追加しました`);
        } else {
          showToast('すでに追加されています');
        }
        this.closeModal();
        await this.renderPlaylists();
      });
    });
  }

  async removeTrackFromCurrentPlaylist(trackId) {
    if (!this.currentPlaylistId) return;
    const playlist = await this.db.getPlaylist(this.currentPlaylistId);
    if (!playlist) return;
    playlist.trackIds = playlist.trackIds.filter(id => id !== trackId);
    await this.db.addPlaylist(playlist);
    await this.openPlaylistDetail(this.currentPlaylistId);
    await this.renderPlaylists();
    showToast('プレイリストから削除しました');
  }

  async deleteTrackById(trackId) {
    await this.db.deleteTrack(trackId);
    // 全プレイリストからも削除
    const playlists = await this.db.getAllPlaylists();
    for (const pl of playlists) {
      if (pl.trackIds.includes(trackId)) {
        pl.trackIds = pl.trackIds.filter(id => id !== trackId);
        await this.db.addPlaylist(pl);
      }
    }
    // 再生中のトラックなら停止
    if (this.currentTrack && this.currentTrack.id === trackId) {
      this.audio.pause();
      this.audio.src = '';
      this.currentTrack = null;
      this.isPlaying = false;
      document.getElementById('mini-player').classList.add('hidden');
    }
    this.allTracks = await this.db.getAllTracks();
    this.renderHome();
    this.renderLibrary();
    await this.renderPlaylists();
    if (this.currentPlaylistId) {
      await this.openPlaylistDetail(this.currentPlaylistId);
    }
    showToast('曲を削除しました');
  }

  showPlaylistMenu(event) {
    event.stopPropagation();
    const menu = document.getElementById('context-menu');
    const content = document.getElementById('context-menu-content');

    content.innerHTML = `
      <div class="context-menu-item" data-action="rename-playlist">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
        名前を変更
      </div>
      <div class="context-menu-divider"></div>
      <div class="context-menu-item danger" data-action="delete-playlist">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
        プレイリストを削除
      </div>
    `;
    menu.classList.remove('hidden');

    const rect = event.currentTarget.getBoundingClientRect();
    menu.style.top = `${rect.bottom + 4}px`;
    menu.style.right = `16px`;
    menu.style.left = 'auto';

    content.querySelectorAll('.context-menu-item').forEach(item => {
      item.addEventListener('click', async (e) => {
        e.stopPropagation();
        const action = item.dataset.action;
        if (action === 'delete-playlist') {
          await this.deleteCurrentPlaylist();
        } else if (action === 'rename-playlist') {
          this.showRenamePlaylistModal();
        }
        this.closeContextMenu();
      });
    });
  }

  async deleteCurrentPlaylist() {
    if (!this.currentPlaylistId) return;
    await this.db.deletePlaylist(this.currentPlaylistId);
    this.currentPlaylistId = null;
    this.navigate('playlists');
    await this.renderPlaylists();
    showToast('プレイリストを削除しました');
  }

  showRenamePlaylistModal() {
    const content = document.getElementById('modal-content');
    content.innerHTML = `
      <div class="modal-header">
        <h2 class="modal-title">名前を変更</h2>
        <button class="icon-btn" id="modal-close" aria-label="閉じる">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
      <div class="modal-body">
        <input type="text" class="modal-input" id="input-rename" placeholder="新しい名前" maxlength="50" />
        <div class="modal-actions">
          <button class="modal-btn modal-btn-cancel" id="modal-cancel">キャンセル</button>
          <button class="modal-btn modal-btn-confirm" id="modal-confirm">変更</button>
        </div>
      </div>
    `;
    this.openModal();

    document.getElementById('modal-close').addEventListener('click', () => this.closeModal());
    document.getElementById('modal-cancel').addEventListener('click', () => this.closeModal());
    document.getElementById('modal-confirm').addEventListener('click', async () => {
      const name = document.getElementById('input-rename').value.trim();
      if (!name) return;
      const pl = await this.db.getPlaylist(this.currentPlaylistId);
      if (pl) {
        pl.name = name;
        await this.db.addPlaylist(pl);
        document.getElementById('playlist-detail-title').textContent = name;
        await this.renderPlaylists();
        showToast('名前を変更しました');
      }
      this.closeModal();
    });

    setTimeout(() => document.getElementById('input-rename').focus(), 300);
  }

  closeContextMenu() {
    const menu = document.getElementById('context-menu');
    menu.classList.add('hidden');
    menu.style.left = '';
    menu.style.right = '';
    menu.style.top = '';
  }

  // ============================
  // モーダル
  // ============================
  openModal() {
    document.getElementById('modal-overlay').classList.remove('hidden');
  }

  closeModal() {
    document.getElementById('modal-overlay').classList.add('hidden');
  }

  // ============================
  // 音楽再生
  // ============================
  async playTrackById(trackId) {
    const track = await this.db.getTrack(trackId);
    if (!track) return;

    // キューをライブラリ全体で構築（現在のビューに基づく）
    let queueTrackIds;
    const activeView = document.querySelector('.view.active:not(.player-view)');
    if (activeView && activeView.id === 'view-playlist-detail' && this.currentPlaylistId) {
      const pl = await this.db.getPlaylist(this.currentPlaylistId);
      queueTrackIds = pl ? pl.trackIds : [trackId];
    } else {
      queueTrackIds = this.allTracks.map(t => t.id);
    }

    this.queue = queueTrackIds;
    this.queueIndex = this.queue.indexOf(trackId);
    if (this.queueIndex === -1) {
      this.queue = [trackId];
      this.queueIndex = 0;
    }

    await this.loadAndPlayTrack(track);
  }

  async playPlaylist() {
    if (!this.currentPlaylistId) return;
    const pl = await this.db.getPlaylist(this.currentPlaylistId);
    if (!pl || pl.trackIds.length === 0) {
      showToast('プレイリストに曲がありません');
      return;
    }

    this.queue = [...pl.trackIds];
    if (this.shuffle) {
      this.shuffleArray(this.queue);
    }
    this.queueIndex = 0;

    const track = await this.db.getTrack(this.queue[0]);
    if (track) {
      await this.loadAndPlayTrack(track);
    }
  }

  async loadAndPlayTrack(track) {
    // 前回のURL解放
    if (this.audio.src && this.audio.src.startsWith('blob:')) {
      URL.revokeObjectURL(this.audio.src);
    }

    this.currentTrack = track;
    const blob = new Blob([track.blob], { type: track.mimeType || 'audio/mpeg' });
    const url = URL.createObjectURL(blob);
    this.audio.src = url;
    this.audio.play();
    this.isPlaying = true;
    this.updatePlayerUI();
    this.updateMiniPlayer();
    this.updateMediaSession();
    this.highlightPlayingTrack();
  }

  togglePlayPause() {
    if (!this.currentTrack) return;
    if (this.isPlaying) {
      this.audio.pause();
    } else {
      this.audio.play();
    }
    this.isPlaying = !this.isPlaying;
    this.updatePlayPauseIcons();
    this.updatePlayerArtworkAnimation();
  }

  async nextTrack() {
    if (this.queue.length === 0) return;

    if (this.repeat === 'one') {
      this.audio.currentTime = 0;
      this.audio.play();
      this.isPlaying = true;
      this.updatePlayPauseIcons();
      return;
    }

    let nextIndex = this.queueIndex + 1;
    if (nextIndex >= this.queue.length) {
      if (this.repeat === 'all') {
        nextIndex = 0;
      } else {
        return; // キューの最後
      }
    }

    this.queueIndex = nextIndex;
    const track = await this.db.getTrack(this.queue[this.queueIndex]);
    if (track) {
      await this.loadAndPlayTrack(track);
    }
  }

  async prevTrack() {
    if (this.queue.length === 0) return;

    // 3秒以上なら先頭に戻る
    if (this.audio.currentTime > 3) {
      this.audio.currentTime = 0;
      return;
    }

    let prevIndex = this.queueIndex - 1;
    if (prevIndex < 0) {
      if (this.repeat === 'all') {
        prevIndex = this.queue.length - 1;
      } else {
        this.audio.currentTime = 0;
        return;
      }
    }

    this.queueIndex = prevIndex;
    const track = await this.db.getTrack(this.queue[this.queueIndex]);
    if (track) {
      await this.loadAndPlayTrack(track);
    }
  }

  toggleShuffle() {
    this.shuffle = !this.shuffle;
    document.getElementById('btn-shuffle').classList.toggle('active', this.shuffle);

    if (this.shuffle && this.queue.length > 1) {
      const currentId = this.queue[this.queueIndex];
      this.shuffleArray(this.queue);
      // 現在の曲を先頭に
      const idx = this.queue.indexOf(currentId);
      if (idx > 0) {
        [this.queue[0], this.queue[idx]] = [this.queue[idx], this.queue[0]];
      }
      this.queueIndex = 0;
    }
  }

  toggleRepeat() {
    const btn = document.getElementById('btn-repeat');
    if (this.repeat === 'none') {
      this.repeat = 'all';
      btn.classList.add('active');
      btn.innerHTML = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>`;
    } else if (this.repeat === 'all') {
      this.repeat = 'one';
      btn.innerHTML = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/><text x="11" y="15" font-size="8" fill="currentColor" stroke="none" font-weight="bold">1</text></svg>`;
    } else {
      this.repeat = 'none';
      btn.classList.remove('active');
      btn.innerHTML = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>`;
    }
  }

  shuffleArray(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
  }

  // ============================
  // Audio イベント
  // ============================
  setupAudioEvents() {
    this.audio.addEventListener('timeupdate', () => {
      if (!this.audio.duration) return;
      const pct = (this.audio.currentTime / this.audio.duration) * 100;

      document.getElementById('player-seek').value = pct;
      document.getElementById('player-current-time').textContent = formatTime(this.audio.currentTime);
      document.getElementById('player-duration').textContent = formatTime(this.audio.duration);

      // ミニプレーヤーのプログレス
      document.getElementById('mini-player-progress').style.width = `${pct}%`;
    });

    this.audio.addEventListener('ended', () => {
      this.nextTrack();
    });

    this.audio.addEventListener('play', () => {
      this.isPlaying = true;
      this.updatePlayPauseIcons();
      this.updatePlayerArtworkAnimation();
      this.highlightPlayingTrack();
    });

    this.audio.addEventListener('pause', () => {
      this.isPlaying = false;
      this.updatePlayPauseIcons();
      this.updatePlayerArtworkAnimation();
      this.highlightPlayingTrack();
    });
  }

  // ============================
  // UI更新
  // ============================
  updatePlayerUI() {
    if (!this.currentTrack) return;
    const t = this.currentTrack;

    // フルプレーヤー
    document.getElementById('player-title').textContent = t.title;
    document.getElementById('player-artist').textContent = t.artist;
    document.getElementById('player-seek').value = 0;
    document.getElementById('player-current-time').textContent = '0:00';
    document.getElementById('player-duration').textContent = formatTime(t.duration);

    this.updatePlayPauseIcons();
    this.updatePlayerArtworkAnimation();
  }

  updateMiniPlayer() {
    if (!this.currentTrack) return;
    const mini = document.getElementById('mini-player');
    mini.classList.remove('hidden');
    document.getElementById('mini-title').textContent = this.currentTrack.title;
    document.getElementById('mini-artist').textContent = this.currentTrack.artist;
  }

  updatePlayPauseIcons() {
    // フルプレーヤー
    document.getElementById('icon-play').classList.toggle('hidden', this.isPlaying);
    document.getElementById('icon-pause').classList.toggle('hidden', !this.isPlaying);
    // ミニプレーヤー
    document.getElementById('mini-icon-play').classList.toggle('hidden', this.isPlaying);
    document.getElementById('mini-icon-pause').classList.toggle('hidden', !this.isPlaying);
  }

  updatePlayerArtworkAnimation() {
    const artwork = document.getElementById('player-artwork');
    artwork.classList.toggle('playing', this.isPlaying);
  }

  highlightPlayingTrack() {
    document.querySelectorAll('.track-item').forEach(item => {
      const isPlaying = this.currentTrack && item.dataset.trackId === this.currentTrack.id;
      item.classList.toggle('playing', isPlaying);

      // プレーイングインジケーターの更新
      const artwork = item.querySelector('.track-artwork');
      if (isPlaying && this.isPlaying) {
        artwork.innerHTML = `<div class="playing-indicator"><span></span><span></span><span></span><span></span></div>`;
      } else {
        artwork.innerHTML = musicNoteSVG(24);
      }
    });
  }

  updateMediaSession() {
    if (!('mediaSession' in navigator) || !this.currentTrack) return;
    const t = this.currentTrack;

    navigator.mediaSession.metadata = new MediaMetadata({
      title: t.title,
      artist: t.artist,
      album: 'My Music'
    });

    navigator.mediaSession.setActionHandler('play', () => this.togglePlayPause());
    navigator.mediaSession.setActionHandler('pause', () => this.togglePlayPause());
    navigator.mediaSession.setActionHandler('previoustrack', () => this.prevTrack());
    navigator.mediaSession.setActionHandler('nexttrack', () => this.nextTrack());
  }

  // ============================
  // フルスクリーンプレーヤー
  // ============================
  openFullPlayer() {
    if (!this.currentTrack) return;
    document.getElementById('view-player').classList.add('active');
    document.getElementById('bottom-nav').style.display = 'none';
    document.getElementById('mini-player').style.display = 'none';
  }

  closeFullPlayer() {
    document.getElementById('view-player').classList.remove('active');
    document.getElementById('bottom-nav').style.display = '';
    document.getElementById('mini-player').style.display = '';
  }
}

// ============================
// アプリ起動
// ============================
const app = new App();
app.init().catch(err => {
  console.error('App init error:', err);
});
