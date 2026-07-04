// ==========================================
// 1. Web Audio API Sound Synthesizer Class
// ==========================================
class SoundSynth {
  constructor() {
    this.ctx = null;
    this.isMuted = false;
  }

  init() {
    if (!this.ctx) {
      // Lazy load AudioContext to comply with browser policies
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    }
  }

  toggleMute() {
    this.isMuted = !this.isMuted;
    return this.isMuted;
  }

  // Synthesize a short mechanical tap/click sound
  playClick() {
    if (this.isMuted) return;
    this.init();
    if (this.ctx.state === 'suspended') this.ctx.resume();

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.connect(gain);
    gain.connect(this.ctx.destination);

    osc.type = 'sine';
    osc.frequency.setValueAtTime(1200, this.ctx.currentTime); // High frequency beep
    gain.gain.setValueAtTime(0.04, this.ctx.currentTime); // Quiet volume

    // Linear ramp down to zero to make a quick click
    gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.05);

    osc.start();
    osc.stop(this.ctx.currentTime + 0.06);
  }

  // Synthesize a pleasant completion chime (C major arpeggio)
  playChime() {
    if (this.isMuted) return;
    this.init();
    if (this.ctx.state === 'suspended') this.ctx.resume();

    const notes = [523.25, 659.25, 783.99, 1046.50]; // C5, E5, G5, C6
    const delay = 0.12;

    notes.forEach((freq, index) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.connect(gain);
      gain.connect(this.ctx.destination);

      osc.type = 'triangle'; // Mellow tone
      osc.frequency.setValueAtTime(freq, this.ctx.currentTime + index * delay);
      
      gain.gain.setValueAtTime(0.08, this.ctx.currentTime + index * delay);
      gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + index * delay + 0.4);

      osc.start(this.ctx.currentTime + index * delay);
      osc.stop(this.ctx.currentTime + index * delay + 0.5);
    });
  }
}

// Instantiate Sound System
const synth = new SoundSynth();

// ==========================================
// 2. DOM Elements & State Setup
// ==========================================
let currentMode = 'stopwatch'; // stopwatch, countdown, pomodoro
let timerState = 'stopped'; // stopped, running, paused

// Stopwatch Variables
let startTime = 0;
let elapsedTime = 0;
let animFrameId = null;

// Countdown Variables
let countdownTotalDuration = 0; // in ms
let countdownRemaining = 0; // in ms
let countdownLastTick = 0;

// Pomodoro Variables
let pomoPhase = 'focus'; // focus (25m), break (5m)
let pomoCompletedCount = 0;
const POMO_FOCUS_TIME = 25 * 60 * 1000; // 25 minutes
const POMO_BREAK_TIME = 5 * 60 * 1000;  // 5 minutes

// Laps Data
let laps = []; // { index, splitTime, totalTime }
let previousLapTotalTime = 0;

// Radial Ring Circumference (matches stroke-dasharray in CSS)
const CIRCUMFERENCE_STOPWATCH = 880; 
const CIRCUMFERENCE_MOBILE = 753;
let currentCircumference = CIRCUMFERENCE_STOPWATCH;

// Cache DOM Elements
const displayTime = document.getElementById('display-time');
const displayMs = document.getElementById('display-ms');
const timerSubText = document.getElementById('timer-sub-text');
const currentModeLabel = document.getElementById('current-mode-label');
const progressCircle = document.getElementById('progress-circle');
const logoClockIcon = document.getElementById('logo-clock-icon');

// Buttons
const mainBtn = document.getElementById('main-btn');
const leftBtn = document.getElementById('left-btn');
const rightBtn = document.getElementById('right-btn');
const soundBtn = document.getElementById('sound-btn');

// Mode Sections
const countdownSelector = document.getElementById('countdown-selector');
const pomoStatsBlock = document.getElementById('pomo-stats-block');

// Analytics Panels
const valFastestLap = document.getElementById('val-fastest-lap');
const valSlowestLap = document.getElementById('val-slowest-lap');
const valTotalLaps = document.getElementById('val-total-laps');
const valAvgLap = document.getElementById('val-avg-lap');
const badgeFastest = document.getElementById('badge-fastest');
const badgeSlowest = document.getElementById('badge-slowest');
const lapListRows = document.getElementById('lap-list-rows');
const lapEmptyText = document.getElementById('lap-empty-text');
const graphContainer = document.getElementById('graph-container');
const graphEmptyText = document.getElementById('graph-empty-text');

// Timer Inputs
const inputHours = document.getElementById('input-hours');
const inputMinutes = document.getElementById('input-minutes');
const inputSeconds = document.getElementById('input-seconds');

// ==========================================
// 3. Helper Functions
// ==========================================

// Detect device size to adjust ring circumference
const updateCircumferenceSize = () => {
  if (window.innerWidth <= 580) {
    currentCircumference = CIRCUMFERENCE_MOBILE;
  } else {
    currentCircumference = CIRCUMFERENCE_STOPWATCH;
  }
};
window.addEventListener('resize', updateCircumferenceSize);
updateCircumferenceSize(); // Run initially

// Helper to format Milliseconds into 2-digit Centiseconds
const formatMs = (ms) => {
  const cs = Math.floor((ms % 1000) / 10);
  return '.' + cs.toString().padStart(2, '0');
};

// Helper to format Time (HH:MM:SS)
const formatTime = (ms) => {
  const hours = Math.floor(ms / 3600000);
  const minutes = Math.floor((ms % 3600000) / 60000);
  const seconds = Math.floor((ms % 60000) / 1000);

  const hh = hours.toString().padStart(2, '0');
  const mm = minutes.toString().padStart(2, '0');
  const ss = seconds.toString().padStart(2, '0');

  return `${hh}:${mm}:${ss}`;
};

// Format split lap time for analytics displays (HH:MM:SS.cs)
const formatFullTime = (ms) => {
  return formatTime(ms) + formatMs(ms);
};

// Render progress circle stroke fill percentage
const setCircleProgress = (percent) => {
  // Clamp percent between 0 and 1
  const clamped = Math.max(0, Math.min(1, percent));
  const offset = currentCircumference * (1 - clamped);
  progressCircle.style.strokeDashoffset = offset;
};

// ==========================================
// 4. Stopwatch Chronometer Logic
// ==========================================
const updateStopwatchTimer = () => {
  const now = performance.now();
  elapsedTime = now - startTime;

  // Render display
  displayTime.textContent = formatTime(elapsedTime);
  displayMs.textContent = formatMs(elapsedTime);

  // Animate the radial ring: fills up every 60 seconds
  const secondsFraction = (elapsedTime % 60000) / 60000;
  setCircleProgress(secondsFraction);

  // Request next frame recursively
  animFrameId = requestAnimationFrame(updateStopwatchTimer);
};

const startStopwatch = () => {
  startTime = performance.now() - elapsedTime;
  logoClockIcon.classList.add('active');
  updateStopwatchTimer();
};

const pauseStopwatch = () => {
  cancelAnimationFrame(animFrameId);
  logoClockIcon.classList.remove('active');
};

const resetStopwatch = () => {
  cancelAnimationFrame(animFrameId);
  elapsedTime = 0;
  logoClockIcon.classList.remove('active');
  displayTime.textContent = '00:00:00';
  displayMs.textContent = '.00';
  setCircleProgress(0);
  
  // Clear laps
  laps = [];
  previousLapTotalTime = 0;
  updateLapAnalytics();
};

const recordLap = () => {
  const currentTotal = elapsedTime;
  const currentSplit = currentTotal - previousLapTotalTime;
  
  const lapItem = {
    index: laps.length + 1,
    splitTime: currentSplit,
    totalTime: currentTotal
  };

  laps.push(lapItem);
  previousLapTotalTime = currentTotal;

  updateLapAnalytics();
};

// ==========================================
// 5. Countdown Logic
// ==========================================
const getCountdownInputMs = () => {
  const hrs = parseInt(inputHours.value) || 0;
  const mins = parseInt(inputMinutes.value) || 0;
  const secs = parseInt(inputSeconds.value) || 0;

  return (hrs * 3600 + mins * 60 + secs) * 1000;
};

const updateCountdownTimer = () => {
  if (timerState !== 'running') return;

  const now = performance.now();
  const delta = now - countdownLastTick;
  countdownLastTick = now;

  countdownRemaining -= delta;

  if (countdownRemaining <= 0) {
    // Timer finished!
    countdownRemaining = 0;
    timerState = 'stopped';
    setCircleProgress(1);
    
    // Play sound chimes
    synth.playChime();
    
    // UI resets
    displayTime.textContent = '00:00:00';
    displayMs.textContent = '.00';
    timerSubText.textContent = 'Time Up!';
    logoClockIcon.classList.remove('active');
    
    // Restore inputs
    countdownSelector.style.display = 'block';
    
    // Update main play button state
    mainBtn.innerHTML = `
      <svg id="play-icon" width="30" height="30" fill="currentColor" viewBox="0 0 24 24" style="margin-left: 4px;">
        <path d="M8 5v14l11-7z" />
      </svg>
    `;
    leftBtn.disabled = true;
    rightBtn.disabled = true;
    return;
  }

  // Render display readouts
  displayTime.textContent = formatTime(countdownRemaining);
  displayMs.textContent = formatMs(countdownRemaining);

  // Fill radial ring as time decreases
  const fractionRemaining = countdownRemaining / countdownTotalDuration;
  setCircleProgress(fractionRemaining);

  animFrameId = requestAnimationFrame(updateCountdownTimer);
};

const startCountdown = () => {
  if (timerState === 'stopped') {
    countdownTotalDuration = getCountdownInputMs();
    
    // Verify valid duration
    if (countdownTotalDuration <= 0) {
      alert("Please specify a duration greater than 0.");
      timerState = 'stopped';
      return;
    }
    
    countdownRemaining = countdownTotalDuration;
    countdownSelector.style.display = 'none'; // Hide pickers during run
  }

  countdownLastTick = performance.now();
  logoClockIcon.classList.add('active');
  timerSubText.textContent = 'Focusing...';
  
  timerState = 'running';
  updateCountdownTimer();
};

const pauseCountdown = () => {
  timerState = 'paused';
  logoClockIcon.classList.remove('active');
  timerSubText.textContent = 'Paused';
};

const resetCountdown = () => {
  timerState = 'stopped';
  logoClockIcon.classList.remove('active');
  countdownSelector.style.display = 'block';
  
  const defaultDuration = getCountdownInputMs();
  displayTime.textContent = formatTime(defaultDuration);
  displayMs.textContent = formatMs(defaultDuration);
  setCircleProgress(0);
  timerSubText.textContent = 'Ready';
};

// ==========================================
// 6. Pomodoro Focus Logic
// ==========================================
const updatePomodoroTimer = () => {
  if (timerState !== 'running') return;

  const now = performance.now();
  const delta = now - countdownLastTick;
  countdownLastTick = now;

  countdownRemaining -= delta;

  if (countdownRemaining <= 0) {
    // Phase completed!
    synth.playChime();
    
    if (pomoPhase === 'focus') {
      pomoCompletedCount++;
      // Auto transition to Break state
      pomoPhase = 'break';
      countdownTotalDuration = POMO_BREAK_TIME;
      timerSubText.textContent = 'Break Time!';
    } else {
      // Auto transition to Focus state
      pomoPhase = 'focus';
      countdownTotalDuration = POMO_FOCUS_TIME;
      timerSubText.textContent = 'Work Time!';
    }

    countdownRemaining = countdownTotalDuration;
    updatePomoUIBlock();
  }

  // Update readouts
  displayTime.textContent = formatTime(countdownRemaining);
  displayMs.textContent = formatMs(countdownRemaining);

  // Fill radial ring
  const fractionRemaining = countdownRemaining / countdownTotalDuration;
  setCircleProgress(fractionRemaining);

  animFrameId = requestAnimationFrame(updatePomodoroTimer);
};

const updatePomoUIBlock = () => {
  document.getElementById('pomo-completed').textContent = `${pomoCompletedCount}/4`;
  const phaseLabel = document.getElementById('pomo-state-text');
  phaseLabel.textContent = pomoPhase.charAt(0).toUpperCase() + pomoPhase.slice(1);
  
  if (pomoPhase === 'focus') {
    phaseLabel.style.color = 'var(--accent-secondary)';
  } else {
    phaseLabel.style.color = 'var(--accent-primary)';
  }
};

const startPomodoro = () => {
  if (timerState === 'stopped') {
    pomoPhase = 'focus';
    countdownTotalDuration = POMO_FOCUS_TIME;
    countdownRemaining = countdownTotalDuration;
    updatePomoUIBlock();
  }
  
  countdownLastTick = performance.now();
  logoClockIcon.classList.add('active');
  timerSubText.textContent = pomoPhase === 'focus' ? 'Keep Focus!' : 'Take Rest';
  
  timerState = 'running';
  updatePomodoroTimer();
};

const pausePomodoro = () => {
  timerState = 'paused';
  logoClockIcon.classList.remove('active');
  timerSubText.textContent = 'Paused';
};

const resetPomodoro = () => {
  timerState = 'stopped';
  logoClockIcon.classList.remove('active');
  pomoPhase = 'focus';
  pomoCompletedCount = 0;
  countdownTotalDuration = POMO_FOCUS_TIME;
  countdownRemaining = countdownTotalDuration;
  
  displayTime.textContent = formatTime(countdownRemaining);
  displayMs.textContent = formatMs(countdownRemaining);
  setCircleProgress(0);
  
  updatePomoUIBlock();
  timerSubText.textContent = 'Ready';
};

// ==========================================
// 7. Analytics & comparative Graph renderer
// ==========================================
const updateLapAnalytics = () => {
  if (laps.length === 0) {
    // Reset indicators
    valTotalLaps.textContent = '0';
    valAvgLap.textContent = '--:--.--';
    valFastestLap.textContent = '--:--.--';
    valSlowestLap.textContent = '--:--.--';
    
    badgeFastest.style.display = 'none';
    badgeSlowest.style.display = 'none';
    
    lapEmptyText.style.display = 'block';
    lapListRows.innerHTML = '';
    
    graphEmptyText.style.display = 'block';
    graphContainer.innerHTML = '';
    return;
  }

  lapEmptyText.style.display = 'none';
  graphEmptyText.style.display = 'none';

  // Compute average, min, max
  let totalSplitMs = 0;
  let minLapIndex = 0;
  let minLapTime = Infinity;
  let maxLapIndex = 0;
  let maxLapTime = -Infinity;

  laps.forEach((lap, index) => {
    totalSplitMs += lap.splitTime;
    
    if (lap.splitTime < minLapTime) {
      minLapTime = lap.splitTime;
      minLapIndex = index;
    }
    
    if (lap.splitTime > maxLapTime) {
      maxLapTime = lap.splitTime;
      maxLapIndex = index;
    }
  });

  const avgLapTime = totalSplitMs / laps.length;

  // Update cards text
  valTotalLaps.textContent = laps.length;
  valAvgLap.textContent = formatFullTime(avgLapTime);
  valFastestLap.textContent = formatFullTime(minLapTime);
  valSlowestLap.textContent = formatFullTime(maxLapTime);

  // Setup highlighting badges
  badgeFastest.textContent = `Lap ${minLapIndex + 1}`;
  badgeFastest.style.display = 'inline-block';
  badgeSlowest.textContent = `Lap ${maxLapIndex + 1}`;
  badgeSlowest.style.display = 'inline-block';

  // Render Table rows dynamically (insert latest lap at the top)
  let tableHTML = '';
  // Loop backwards to show recent laps first
  for (let i = laps.length - 1; i >= 0; i--) {
    const lap = laps[i];
    const isMin = lap.splitTime === minLapTime && laps.length > 1;
    const isMax = lap.splitTime === maxLapTime && laps.length > 1;

    let rowClass = '';
    let cellClass = '';
    if (isMin) {
      rowClass = 'class="highlight-fastest"';
      cellClass = 'class="fastest-row"';
    } else if (isMax) {
      rowClass = 'class="highlight-slowest"';
      cellClass = 'class="slowest-row"';
    }

    tableHTML += `
      <tr ${rowClass}>
        <td>Lap ${lap.index}</td>
        <td ${cellClass}>${formatFullTime(lap.splitTime)}</td>
        <td>${formatFullTime(lap.totalTime)}</td>
      </tr>
    `;
  }
  lapListRows.innerHTML = tableHTML;

  // Render comparative graph bars
  graphContainer.innerHTML = '';
  laps.forEach(lap => {
    const barItem = document.createElement('div');
    barItem.className = 'graph-bar-item';
    
    // Percentage relative to slowest (max) lap time
    const percentHeight = maxLapTime > 0 ? (lap.splitTime / maxLapTime) * 100 : 0;
    
    // Color indicators
    let extraClass = '';
    if (lap.splitTime === minLapTime && laps.length > 1) {
      extraClass = 'bar-fastest';
    } else if (lap.splitTime === maxLapTime && laps.length > 1) {
      extraClass = 'bar-slowest';
    }

    barItem.innerHTML = `
      <div class="graph-bar-fill ${extraClass}" style="height: ${percentHeight}%" title="${formatFullTime(lap.splitTime)}"></div>
      <div class="graph-bar-label">L${lap.index}</div>
    `;
    graphContainer.appendChild(barItem);
  });

  // Auto-scroll graph container to the end
  graphContainer.scrollLeft = graphContainer.scrollWidth;
};

// ==========================================
// 8. General UI Event Handlers
// ==========================================

// Global state controller mapping modes
const handleMainBtnAction = () => {
  synth.playClick();

  if (currentMode === 'stopwatch') {
    if (timerState === 'stopped' || timerState === 'paused') {
      timerState = 'running';
      startStopwatch();
      
      // Update Main buttons
      mainBtn.innerHTML = `
        <svg id="pause-icon" width="28" height="28" fill="currentColor" viewBox="0 0 24 24">
          <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
        </svg>
      `;
      leftBtn.disabled = false;
      rightBtn.disabled = true; // Cannot reset while running
      timerSubText.textContent = 'Running';
    } else {
      timerState = 'paused';
      pauseStopwatch();
      
      mainBtn.innerHTML = `
        <svg id="play-icon" width="30" height="30" fill="currentColor" viewBox="0 0 24 24" style="margin-left: 4px;">
          <path d="M8 5v14l11-7z" />
        </svg>
      `;
      rightBtn.disabled = false; // Can reset on pause
      timerSubText.textContent = 'Paused';
    }
  } 
  
  else if (currentMode === 'countdown') {
    if (timerState === 'stopped' || timerState === 'paused') {
      startCountdown();
      
      mainBtn.innerHTML = `
        <svg id="pause-icon" width="28" height="28" fill="currentColor" viewBox="0 0 24 24">
          <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
        </svg>
      `;
      leftBtn.disabled = true; // Auxiliary button not used in countdown
      rightBtn.disabled = false;
    } else {
      pauseCountdown();
      
      mainBtn.innerHTML = `
        <svg id="play-icon" width="30" height="30" fill="currentColor" viewBox="0 0 24 24" style="margin-left: 4px;">
          <path d="M8 5v14l11-7z" />
        </svg>
      `;
    }
  } 
  
  else if (currentMode === 'pomodoro') {
    if (timerState === 'stopped' || timerState === 'paused') {
      startPomodoro();
      
      mainBtn.innerHTML = `
        <svg id="pause-icon" width="28" height="28" fill="currentColor" viewBox="0 0 24 24">
          <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
        </svg>
      `;
      leftBtn.disabled = true;
      rightBtn.disabled = false;
    } else {
      pausePomodoro();
      
      mainBtn.innerHTML = `
        <svg id="play-icon" width="30" height="30" fill="currentColor" viewBox="0 0 24 24" style="margin-left: 4px;">
          <path d="M8 5v14l11-7z" />
        </svg>
      `;
    }
  }
};

const handleLeftBtnAction = () => {
  synth.playClick();
  
  if (currentMode === 'stopwatch' && timerState === 'running') {
    recordLap();
  }
};

const handleRightBtnAction = () => {
  synth.playClick();

  if (currentMode === 'stopwatch') {
    resetStopwatch();
    timerState = 'stopped';
    leftBtn.disabled = true;
    rightBtn.disabled = true;
    timerSubText.textContent = 'Ready';
  } 
  
  else if (currentMode === 'countdown') {
    resetCountdown();
    mainBtn.innerHTML = `
      <svg id="play-icon" width="30" height="30" fill="currentColor" viewBox="0 0 24 24" style="margin-left: 4px;">
        <path d="M8 5v14l11-7z" />
      </svg>
    `;
    rightBtn.disabled = true;
  } 
  
  else if (currentMode === 'pomodoro') {
    resetPomodoro();
    mainBtn.innerHTML = `
      <svg id="play-icon" width="30" height="30" fill="currentColor" viewBox="0 0 24 24" style="margin-left: 4px;">
        <path d="M8 5v14l11-7z" />
      </svg>
    `;
    rightBtn.disabled = true;
  }
};

// Mode switcher handler
const switchTimerMode = (targetMode) => {
  if (targetMode === currentMode) return;

  synth.playClick();

  // Cancel any running stopwatch frame loops
  if (currentMode === 'stopwatch') {
    cancelAnimationFrame(animFrameId);
  } else {
    cancelAnimationFrame(animFrameId);
  }

  // Force reset status
  logoClockIcon.classList.remove('active');
  timerState = 'stopped';
  elapsedTime = 0;
  previousLapTotalTime = 0;
  laps = [];
  
  // Set mode status
  currentMode = targetMode;

  // Render tab buttons
  document.querySelectorAll('.mode-tab').forEach(tab => {
    if (tab.getAttribute('data-mode') === targetMode) {
      tab.classList.add('active');
    } else {
      tab.classList.remove('active');
    }
  });

  // UI state toggling
  mainBtn.innerHTML = `
    <svg id="play-icon" width="30" height="30" fill="currentColor" viewBox="0 0 24 24" style="margin-left: 4px;">
      <path d="M8 5v14l11-7z" />
    </svg>
  `;
  leftBtn.disabled = true;
  rightBtn.disabled = true;
  timerSubText.textContent = 'Ready';
  setCircleProgress(0);

  if (targetMode === 'stopwatch') {
    currentModeLabel.textContent = 'Stopwatch';
    displayTime.textContent = '00:00:00';
    displayMs.textContent = '.00';
    displayMs.style.display = 'inline-block';
    
    // Toggle selector views
    countdownSelector.style.display = 'none';
    pomoStatsBlock.style.display = 'none';
    
    // Clear analytics splits
    updateLapAnalytics();
  } 
  
  else if (targetMode === 'countdown') {
    currentModeLabel.textContent = 'Countdown';
    
    const initialDuration = getCountdownInputMs();
    displayTime.textContent = formatTime(initialDuration);
    displayMs.textContent = formatMs(initialDuration);
    displayMs.style.display = 'inline-block';

    countdownSelector.style.display = 'block';
    pomoStatsBlock.style.display = 'none';
  } 
  
  else if (targetMode === 'pomodoro') {
    currentModeLabel.textContent = 'Pomodoro';
    
    pomoPhase = 'focus';
    pomoCompletedCount = 0;
    countdownRemaining = POMO_FOCUS_TIME;
    
    displayTime.textContent = formatTime(countdownRemaining);
    displayMs.textContent = formatMs(countdownRemaining);
    displayMs.style.display = 'inline-block';
    
    countdownSelector.style.display = 'none';
    pomoStatsBlock.style.display = 'flex';
    
    updatePomoUIBlock();
  }
};

// ==========================================
// 9. Event Listeners Binding
// ==========================================

// Click controls
mainBtn.addEventListener('click', handleMainBtnAction);
leftBtn.addEventListener('click', handleLeftBtnAction);
rightBtn.addEventListener('click', handleRightBtnAction);

// Sound Toggle click
soundBtn.addEventListener('click', () => {
  const isMuted = synth.toggleMute();
  soundBtn.classList.toggle('muted');
  
  if (isMuted) {
    // Speaker off icon
    soundBtn.innerHTML = `
      <svg id="sound-svg" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" d="M17.25 9.75L19.5 12m0 0l2.25 2.25M19.5 12l2.25-2.25M19.5 12l-2.25 2.25m-10.5-6L11.47 3.53a.75.75 0 011.28.53v15.88a.75.75 0 01-1.28.53l-4.72-4.72H4.51c-.88 0-1.704-.507-1.938-1.354A9.01 9.01 0 012.25 12c0-.83.112-1.633.322-2.396C2.806 8.756 3.63 8.25 4.51 8.25H6.75z" />
      </svg>
    `;
  } else {
    // Speaker on icon
    soundBtn.innerHTML = `
      <svg id="sound-svg" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" d="M19.114 5.636a9 9 0 010 12.728M16.463 8.288a5.25 5.25 0 010 7.424M6.75 8.25l4.72-4.72a.75.75 0 011.28.53v15.88a.75.75 0 01-1.28.53l-4.72-4.72H4.51c-.88 0-1.704-.507-1.938-1.354A9.01 9.01 0 012.25 12c0-.83.112-1.633.322-2.396C2.806 8.756 3.63 8.25 4.51 8.25H6.75z" />
      </svg>
    `;
    synth.playClick();
  }
});

// Mode navigation clicks
document.querySelectorAll('.mode-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    const selectedMode = tab.getAttribute('data-mode');
    switchTimerMode(selectedMode);
  });
});

// Dynamic countdown input listeners to instantly update display value on input change
const updateCountdownDisplayFromInput = () => {
  if (currentMode === 'countdown' && timerState === 'stopped') {
    const inputMs = getCountdownInputMs();
    displayTime.textContent = formatTime(inputMs);
    displayMs.textContent = formatMs(inputMs);
    setCircleProgress(0);
  }
};
inputHours.addEventListener('input', updateCountdownDisplayFromInput);
inputMinutes.addEventListener('input', updateCountdownDisplayFromInput);
inputSeconds.addEventListener('input', updateCountdownDisplayFromInput);

// Theme selectors
document.querySelectorAll('.theme-dot').forEach(dot => {
  dot.addEventListener('click', () => {
    const selectedTheme = dot.getAttribute('data-select');
    
    // Play sound click
    synth.playClick();

    // Toggle active theme visual class
    document.querySelectorAll('.theme-dot').forEach(d => {
      d.classList.remove('active');
    });
    dot.classList.add('active');

    // Update html attribute theme binding
    document.documentElement.setAttribute('data-theme', selectedTheme);
  });
});
