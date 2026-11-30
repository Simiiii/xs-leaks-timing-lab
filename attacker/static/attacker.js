const victimOrigin = document.body.dataset.victimOrigin;
const attackerOrigin = document.body.dataset.attackerOrigin;
const timingTargetUrl = `${victimOrigin}/private-group/asset.js`;
const popupTargetUrl = `${victimOrigin}/private-group`;

const liveDot = document.getElementById('liveDot');
const timingStatus = document.getElementById('timingStatus');
const netMedianVal = document.getElementById('netMedianVal');
const netSpreadVal = document.getElementById('netSpreadVal');
const swMedianVal = document.getElementById('swMedianVal');
const swSpreadVal = document.getElementById('swSpreadVal');
const netBars = document.getElementById('netBars');
const swBars = document.getElementById('swBars');
const runTimingBtn = document.getElementById('runTimingBtn');
const clearHistoryBtn = document.getElementById('clearHistoryBtn');

const popupStatus = document.getElementById('popupStatus');
const popupCountVal = document.getElementById('popupCountVal');
const popupVerdictVal = document.getElementById('popupVerdictVal');
const popupBars = document.getElementById('popupBars');
const popupHandleVal = document.getElementById('popupHandleVal');
const popupStateVal = document.getElementById('popupStateVal');
const runPopupBtn = document.getElementById('runPopupBtn');
const clearPopupHistoryBtn = document.getElementById('clearPopupHistoryBtn');

const HISTORY_STORAGE_KEY = 'demoARuns';
const POPUP_STORAGE_KEY = 'demoBRuns';
const MAX_SAMPLES = 10;
const PROBE_INTERVAL_MS = 2000;

const runs = loadSavedList(HISTORY_STORAGE_KEY);
const popupRuns = loadSavedList(POPUP_STORAGE_KEY);
let probeActive = false;
let probeInFlight = false;
let probeTimer = null;
let popupInFlight = false;

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js');
}

function loadSavedList(key) {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(-MAX_SAMPLES) : [];
  } catch {
    return [];
  }
}

function saveList(key, list) {
  try {
    sessionStorage.setItem(key, JSON.stringify(list));
  } catch {
    // Ignore storage errors (e.g. private browsing restrictions).
  }
}

function saveRuns() {
  saveList(HISTORY_STORAGE_KEY, runs);
}

function savePopupRuns() {
  saveList(POPUP_STORAGE_KEY, popupRuns);
}

function setBanner(el, message, isError = false) {
  if (!el) return;
  if (!message) {
    el.hidden = true;
    el.textContent = '';
    el.classList.remove('error');
    return;
  }
  el.hidden = false;
  el.textContent = message;
  el.classList.toggle('error', isError);
}

function setStatus(message, isError = false) {
  setBanner(timingStatus, message, isError);
}

function setPopupStatus(message, isError = false) {
  setBanner(popupStatus, message, isError);
}

function renderLatestMetrics(run) {
  if (!netMedianVal || !netSpreadVal || !swMedianVal || !swSpreadVal) return;
  if (!run) {
    netMedianVal.textContent = '—';
    netSpreadVal.textContent = '';
    swMedianVal.textContent = '—';
    swSpreadVal.textContent = '';
    return;
  }
  netMedianVal.textContent = `${run.netMedian.toFixed(1)} ms`;
  netSpreadVal.textContent = `±${run.netSpread.toFixed(1)} ms`;
  swMedianVal.textContent = `${run.swMedian.toFixed(1)} ms`;
  swSpreadVal.textContent = `±${run.swSpread.toFixed(1)} ms`;
}

function renderSparkBars(container, key, spreadKey, barClass) {
  if (!container) return;
  container.replaceChildren();

  const values = runs.map((r) => r[key]);
  const maxVal = values.length > 0 ? Math.max(...values, 1) : 1;
  const emptyCount = Math.max(0, MAX_SAMPLES - runs.length);

  for (let i = 0; i < emptyCount; i++) {
    const slot = document.createElement('div');
    slot.className = 'spark-slot';
    const bar = document.createElement('div');
    bar.className = 'spark-bar spark-bar-empty';
    slot.appendChild(bar);
    container.appendChild(slot);
  }

  runs.forEach((run, idx) => {
    const val = run[key];
    const spread = run[spreadKey];
    const pct = Math.max(6, Math.round((val / maxVal) * 100));

    const slot = document.createElement('div');
    slot.className = 'spark-slot';
    slot.title = `${val.toFixed(1)} ms (±${spread.toFixed(1)} ms)`;

    const bar = document.createElement('div');
    const isLatest = idx === runs.length - 1;
    bar.className = `spark-bar ${barClass}${isLatest ? ' latest' : ''}`;
    bar.style.height = `${pct}%`;

    slot.appendChild(bar);
    container.appendChild(slot);
  });
}

function renderTelemetry() {
  const latest = runs.length > 0 ? runs[runs.length - 1] : null;
  renderLatestMetrics(latest);
  renderSparkBars(netBars, 'netMedian', 'netSpread', 'spark-bar-net');
  renderSparkBars(swBars, 'swMedian', 'swSpread', 'spark-bar-sw');
}

function appendSample(data) {
  runs.push({
    netMedian: Number(data.netMedian),
    netSpread: Number(data.netSpread),
    swMedian: Number(data.swMedian),
    swSpread: Number(data.swSpread),
  });
  if (runs.length > MAX_SAMPLES) {
    runs.splice(0, runs.length - MAX_SAMPLES);
  }
  saveRuns();
  renderTelemetry();
}

function updateProbeButton() {
  if (!runTimingBtn) return;
  const label = probeActive ? 'Stop Probe' : 'Start Probe';
  runTimingBtn.setAttribute('aria-pressed', String(probeActive));
  runTimingBtn.setAttribute('aria-label', label);
  runTimingBtn.title = label;
  runTimingBtn.classList.toggle('is-running', probeActive);
  if (liveDot) {
    liveDot.classList.toggle('active', probeActive);
  }
}

function scheduleNextProbe() {
  if (!probeActive) return;
  clearTimeout(probeTimer);
  probeTimer = setTimeout(runSingleProbe, PROBE_INTERVAL_MS);
}

function stopProbeLoop() {
  probeActive = false;
  clearTimeout(probeTimer);
  probeTimer = null;
  updateProbeButton();
}

async function runSingleProbe() {
  if (!probeActive || probeInFlight) return;
  if (!('serviceWorker' in navigator)) {
    stopProbeLoop();
    setStatus(`Service Workers unavailable (open via ${attackerOrigin}).`, true);
    return;
  }

  probeInFlight = true;

  try {
    const reg = await navigator.serviceWorker.ready;
    const channel = new MessageChannel();

    channel.port1.onmessage = (event) => {
      probeInFlight = false;
      const d = event.data;
      if (!d.ok) {
        stopProbeLoop();
        setStatus('Error: ' + d.error, true);
        return;
      }

      setStatus('');
      if (probeActive) {
        appendSample(d);
        scheduleNextProbe();
      }
    };

    reg.active.postMessage({ target: timingTargetUrl }, [channel.port2]);
  } catch (err) {
    probeInFlight = false;
    stopProbeLoop();
    setStatus('Error: ' + err, true);
  }
}

function toggleProbeLoop() {
  if (probeActive) {
    stopProbeLoop();
  } else {
    setStatus('');
    probeActive = true;
    updateProbeButton();
    runSingleProbe();
  }
}

function setStatValue(el, text, modifierClass = '') {
  if (!el) return;
  el.textContent = text;
  el.className = `signal-stat-value${modifierClass ? ` ${modifierClass}` : ''}`;
}

function renderPopupTelemetry() {
  if (!popupCountVal || !popupVerdictVal || !popupBars) return;

  const latest = popupRuns.length > 0 ? popupRuns[popupRuns.length - 1] : null;
  if (!latest) {
    popupCountVal.textContent = '—';
    popupVerdictVal.textContent = '';
    setStatValue(popupHandleVal, '—');
    setStatValue(popupStateVal, '—');
  } else if (latest.outcome === 'severed') {
    popupCountVal.textContent = 'Severed';
    popupVerdictVal.textContent = 'COOP blocked';
    setStatValue(popupHandleVal, 'Severed (COOP)', 'is-blocked');
    setStatValue(popupStateVal, 'Protected', 'is-blocked');
  } else if (latest.outcome === 'leaked') {
    const frames = Number(latest.frames) || 0;
    popupCountVal.textContent = `${frames} frame${frames === 1 ? '' : 's'}`;
    popupVerdictVal.textContent = 'Leaked';
    setStatValue(popupHandleVal, 'Attached', 'is-leaked');
    setStatValue(popupStateVal, 'Logged In', 'is-leaked');
  } else {
    popupCountVal.textContent = '0 frames';
    popupVerdictVal.textContent = 'No leak';
    setStatValue(popupHandleVal, 'Attached', 'is-muted');
    setStatValue(popupStateVal, 'Logged Out / Blocked', 'is-muted');
  }

  popupBars.replaceChildren();
  const emptyCount = Math.max(0, MAX_SAMPLES - popupRuns.length);
  for (let i = 0; i < emptyCount; i++) {
    const slot = document.createElement('div');
    slot.className = 'spark-slot';
    const bar = document.createElement('div');
    bar.className = 'spark-bar spark-bar-empty';
    slot.appendChild(bar);
    popupBars.appendChild(slot);
  }

  const maxFrames = Math.max(3, ...popupRuns.map((r) => Number(r.frames) || 0));
  popupRuns.forEach((sample, idx) => {
    const slot = document.createElement('div');
    slot.className = 'spark-slot';

    const bar = document.createElement('div');
    const isLatest = idx === popupRuns.length - 1;

    if (sample.outcome === 'leaked') {
      const frames = Number(sample.frames) || 1;
      const pct = Math.max(25, Math.round((frames / maxFrames) * 100));
      slot.title = `popup.length = ${frames} · Logged In`;
      bar.className = `spark-bar spark-bar-sw${isLatest ? ' latest' : ''}`;
      bar.style.height = `${pct}%`;
    } else if (sample.outcome === 'severed') {
      slot.title = 'Handle severed · COOP';
      bar.className = `spark-bar spark-bar-blocked${isLatest ? ' latest' : ''}`;
      bar.style.height = '18%';
    } else {
      slot.title = 'popup.length = 0 · Logged Out / Blocked';
      bar.className = `spark-bar spark-bar-net${isLatest ? ' latest' : ''}`;
      bar.style.height = '18%';
    }

    slot.appendChild(bar);
    popupBars.appendChild(slot);
  });
}

function appendPopupSample(sample) {
  popupRuns.push(sample);
  if (popupRuns.length > MAX_SAMPLES) {
    popupRuns.splice(0, popupRuns.length - MAX_SAMPLES);
  }
  savePopupRuns();
  renderPopupTelemetry();
}

function setPopupRunning(running) {
  popupInFlight = running;
  if (runPopupBtn) {
    runPopupBtn.disabled = running;
  }
  if (liveDot) {
    liveDot.classList.toggle('active', running);
  }
}

function runPopupLeak() {
  if (popupInFlight) return;
  setPopupStatus('');

  const win = window.open(popupTargetUrl, '_blank', 'width=400,height=300');
  if (!win) {
    setPopupStatus('Popup blocked by browser (allow popups for this site to run Demo B).', true);
    return;
  }

  setPopupRunning(true);

  setTimeout(() => {
    try {
      if (win.closed) {
        appendPopupSample({ outcome: 'severed', frames: 0 });
      } else {
        const frameCount = win.length;
        win.close();
        appendPopupSample({
          outcome: frameCount > 0 ? 'leaked' : 'empty',
          frames: frameCount,
        });
      }
    } catch (err) {
      setPopupStatus('Blocked by browser: ' + err, true);
    } finally {
      setPopupRunning(false);
    }
  }, 700);
}

if (runTimingBtn && clearHistoryBtn && netBars && swBars) {
  renderTelemetry();
  updateProbeButton();
  runTimingBtn.addEventListener('click', toggleProbeLoop);
  clearHistoryBtn.addEventListener('click', () => {
    runs.length = 0;
    saveRuns();
    setStatus('');
    renderTelemetry();
  });
}

if (runPopupBtn && clearPopupHistoryBtn && popupBars) {
  renderPopupTelemetry();
  runPopupBtn.addEventListener('click', runPopupLeak);
  clearPopupHistoryBtn.addEventListener('click', () => {
    popupRuns.length = 0;
    savePopupRuns();
    setPopupStatus('');
    renderPopupTelemetry();
  });
}
