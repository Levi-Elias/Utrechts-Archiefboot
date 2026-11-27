/**
 * video.js — Module voor videobeheer en bediening
 */
const VideoManager = {
  video: null,
  playBtn: null,
  prevBtn: null,
  nextBtn: null,
  progressFill: null,
  progressTrack: null,
  timeCurrent: null,
  timeDuration: null,
  statusReadout: null,
  overlayMsg: null,
  isSeeking: false,

  init(options = {}) {
    this.video = document.getElementById('boot-video');
    this.playBtn = document.getElementById('btn-play');
    this.prevBtn = document.getElementById('btn-prev');
    this.nextBtn = document.getElementById('btn-next');
    this.progressFill = document.getElementById('progress-fill');
    this.progressTrack = document.getElementById('progress-track');
    this.timeCurrent = document.getElementById('time-current');
    this.timeDuration = document.getElementById('time-duration');
    this.statusReadout = document.getElementById('video-status-text');
    this.overlayMsg = document.getElementById('video-overlay-msg');

    if (!this.video) return;

    this.bindEvents();
  },

  bindEvents() {
    // Afspelen / pauzeren
    if (this.playBtn) {
      this.playBtn.addEventListener('click', () => this.togglePlay());
    }

    // Knoppen Vorige / Volgende
    if (this.prevBtn) {
      this.prevBtn.addEventListener('click', () => this.navigateLocation(-1));
    }
    if (this.nextBtn) {
      this.nextBtn.addEventListener('click', () => this.navigateLocation(1));
    }

    // Video events
    this.video.addEventListener('play', () => this.updatePlayButtonState(true));
    this.video.addEventListener('pause', () => this.updatePlayButtonState(false));
    this.video.addEventListener('timeupdate', () => this.onTimeUpdate());
    this.video.addEventListener('loadedmetadata', () => this.onMetadataLoaded());

    // Klik/touch op progressietrack
    if (this.progressTrack) {
      this.progressTrack.addEventListener('click', (e) => this.seekByTrackClick(e));
    }
  },

  navigateLocation(direction) {
    if (typeof KaartManager === 'undefined' || !KaartManager.locaties) return;
    const locaties = KaartManager.locaties;
    const currentIdx = KaartManager.huidigeIndex;
    const nextIdx = Math.max(0, Math.min(locaties.length - 1, currentIdx + direction));
    
    if (nextIdx !== currentIdx) {
      KaartManager.onMarkerClick(nextIdx);
    }
  },

  togglePlay() {
    if (!this.video) return;
    if (this.video.paused) {
      this.video.play().catch(err => {
        console.warn('Auto-play of play interactie geblokkeerd:', err);
      });
    } else {
      this.video.pause();
    }
  },

  updatePlayButtonState(isPlaying) {
    if (!this.playBtn) return;
    const iconSpan = this.playBtn.querySelector('.btn-icon');
    const labelSpan = this.playBtn.querySelector('.btn-label');
    if (isPlaying) {
      if (iconSpan) iconSpan.textContent = '⏸';
      if (labelSpan) labelSpan.textContent = 'Pauze';
      if (this.statusReadout) this.statusReadout.textContent = 'Speelt af';
    } else {
      if (iconSpan) iconSpan.textContent = '▶';
      if (labelSpan) labelSpan.textContent = 'Afspelen';
      if (this.statusReadout) this.statusReadout.textContent = 'Gepauzeerd';
    }
  },

  onTimeUpdate() {
    const cur = this.video.currentTime;
    const dur = this.video.duration || 182; // Fallback op bekende duur als nog niet geladen
    const pct = (cur / dur) * 100;

    if (this.progressFill) {
      this.progressFill.style.width = `${Math.min(100, pct)}%`;
    }
    if (this.timeCurrent) {
      this.timeCurrent.textContent = this.formatTime(cur);
    }

    // Dispatch event voor synchronisatie (Fase 4)
    window.dispatchEvent(new CustomEvent('video-time-change', {
      detail: { currentTime: cur, duration: dur }
    }));
  },

  onMetadataLoaded() {
    if (this.timeDuration) {
      this.timeDuration.textContent = this.formatTime(this.video.duration);
    }
  },

  seekByTrackClick(e) {
    if (!this.video || !this.progressTrack) return;
    const rect = this.progressTrack.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const pct = Math.max(0, Math.min(1, clickX / rect.width));
    const targetTime = pct * (this.video.duration || 182);
    this.seekTo(targetTime);
  },

  seekTo(seconds) {
    if (!this.video) return;
    this.video.currentTime = Math.max(0, seconds);
    this.showOverlayNotice(`Spoelen naar ${this.formatTime(seconds)}`);
  },

  showOverlayNotice(text) {
    if (!this.overlayMsg) return;
    this.overlayMsg.textContent = text;
    this.overlayMsg.classList.add('show');
    clearTimeout(this._overlayTimer);
    this._overlayTimer = setTimeout(() => {
      this.overlayMsg.classList.remove('show');
    }, 1200);
  },

  formatTime(seconds) {
    if (isNaN(seconds)) return '00:00';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
};
