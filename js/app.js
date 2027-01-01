import {
  SUITS,
  SUIT_SYMBOLS,
  RANK_LABELS,
  isRedSuit,
  createGame,
  restartGame,
  canPlaceOnTableau,
  canPlaceOnFoundation,
  isValidTableauSection,
  drawOrRecycle,
  moveCards,
  sendToFoundation,
  undo,
  canAutoComplete,
  getNextAutoCompleteMove,
  hasConstructiveMoves,
} from './engine.js';
import { sound } from './audio.js';

const STORAGE_PREFS_KEY = 'solitaire_prefs_v1';
const STORAGE_STATS_KEY = 'solitaire_stats_v1';

const DEFAULT_PREFS = {
  drawMode: 1,
  soundEnabled: true,
};

const DEFAULT_STATS = {
  gamesPlayed: 0,
  gamesWon: 0,
  bestTimeSec: null,
};

function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return { ...fallback };
    return { ...fallback, ...JSON.parse(raw) };
  } catch {
    return { ...fallback };
  }
}

function saveJSON(key, data) {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch {
    // Ignore storage errors
  }
}

function formatTime(sec) {
  if (sec === null || sec === undefined) return '--:--';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// DOM refs
const els = {
  modeBadge: document.getElementById('modeBadge'),
  timerValue: document.getElementById('timerValue'),
  btnUndo: document.getElementById('btnUndo'),
  btnRestart: document.getElementById('btnRestart'),
  btnNewGame: document.getElementById('btnNewGame'),
  btnSettings: document.getElementById('btnSettings'),
  tableArea: document.getElementById('tableArea'),
  stockPile: document.getElementById('stockPile'),
  wastePile: document.getElementById('wastePile'),
  tableauBoard: document.getElementById('tableauBoard'),
  foundations: {
    spades: document.getElementById('foundation-spades'),
    hearts: document.getElementById('foundation-hearts'),
    diamonds: document.getElementById('foundation-diamonds'),
    clubs: document.getElementById('foundation-clubs'),
  },
  tableauCols: Array.from(document.querySelectorAll('.tableau-col')),
  autoCompleteBar: document.getElementById('autoCompleteBar'),
  btnAutoComplete: document.getElementById('btnAutoComplete'),
  dragLayer: document.getElementById('dragLayer'),
  flyLayer: document.getElementById('flyLayer'),
  toast: document.getElementById('toast'),
  settingsModal: document.getElementById('settingsModal'),
  btnCloseSettings: document.getElementById('btnCloseSettings'),
  statWinRate: document.getElementById('statWinRate'),
  statBestTime: document.getElementById('statBestTime'),
  winModal: document.getElementById('winModal'),
  winTime: document.getElementById('winTime'),
  winMode: document.getElementById('winMode'),
  btnWinNewGame: document.getElementById('btnWinNewGame'),
  softLockModal: document.getElementById('softLockModal'),
  btnSoftLockUndo: document.getElementById('btnSoftLockUndo'),
  btnSoftLockRestart: document.getElementById('btnSoftLockRestart'),
  btnSoftLockNew: document.getElementById('btnSoftLockNew'),
  btnSoftLockDismiss: document.getElementById('btnSoftLockDismiss'),
};

let prefs = loadJSON(STORAGE_PREFS_KEY, DEFAULT_PREFS);
let stats = loadJSON(STORAGE_STATS_KEY, DEFAULT_STATS);
let state = null;
let elapsedSec = 0;
let timerId = null;
let hasRecordedGameStart = false;
let toastTimer = null;
let selection = null; // { zone: 'tableau'|'waste'|'foundation', col?, index?, suit? }
let isAutoCompleting = false;
let softLockDismissed = false;
let activeDrag = null;
let lastTap = null; // { key, time, x, y }

sound.setEnabled(prefs.soundEnabled);

function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.classList.remove('show');
  }, 2200);
}

function isModalOpen() {
  return (
    !els.settingsModal.classList.contains('hidden') ||
    !els.winModal.classList.contains('hidden') ||
    !els.softLockModal.classList.contains('hidden')
  );
}

function startTimer() {
  stopTimer();
  timerId = setInterval(() => {
    if (state && state.status === 'playing' && state.actionCount > 0 && !isModalOpen()) {
      elapsedSec += 1;
      els.timerValue.textContent = formatTime(elapsedSec);
    }
  }, 1000);
}

function stopTimer() {
  if (timerId !== null) {
    clearInterval(timerId);
    timerId = null;
  }
}

function markGameStartedIfNeeded() {
  if (!hasRecordedGameStart) {
    hasRecordedGameStart = true;
    stats.gamesPlayed += 1;
    saveJSON(STORAGE_STATS_KEY, stats);
    updateSettingsUI();
  }
}

function recordWin() {
  markGameStartedIfNeeded();
  stats.gamesWon += 1;
  if (stats.bestTimeSec === null || elapsedSec < stats.bestTimeSec) {
    stats.bestTimeSec = elapsedSec;
  }
  saveJSON(STORAGE_STATS_KEY, stats);
  updateSettingsUI();
}

function getCardPixelMetrics() {
  const rect = els.stockPile.getBoundingClientRect();
  const cardW = rect.width || 72;
  const cardH = rect.height || cardW * 1.4;
  return { cardW, cardH };
}

/**
 * Computes vertical offsets (in px) for each card in a Tableau column.
 * Dynamically compresses face-up spacing if a column gets very tall so it stays playable.
 */
function computeColumnOffsets(col) {
  const { cardH } = getCardPixelMetrics();
  const faceDownStep = Math.max(8, Math.round(cardH * 0.14));
  let faceUpStep = Math.max(22, Math.round(cardH * 0.27));

  const faceDownCount = col.filter((c) => !c.faceUp).length;
  const faceUpCount = col.length - faceDownCount;

  // Compress gently if column exceeds available viewport height
  const maxColHeight = Math.max(320, window.innerHeight - 260);
  if (faceUpCount > 1) {
    const rawHeight = faceDownCount * faceDownStep + (faceUpCount - 1) * faceUpStep + cardH;
    if (rawHeight > maxColHeight) {
      const availableForFaceUp = maxColHeight - cardH - faceDownCount * faceDownStep;
      faceUpStep = Math.max(18, Math.floor(availableForFaceUp / (faceUpCount - 1)));
    }
  }

  const offsets = [];
  let y = 0;
  for (let i = 0; i < col.length; i += 1) {
    offsets.push(y);
    y += col[i].faceUp ? faceUpStep : faceDownStep;
  }
  return { offsets, faceUpStep, totalHeight: col.length ? offsets[offsets.length - 1] + cardH : cardH };
}

function buildCardFaceEl(card) {
  const el = document.createElement('div');
  const red = isRedSuit(card.suit);
  el.className = `card card-face ${red ? 'red' : 'black'}`;
  el.dataset.cardId = card.id;

  const rankStr = RANK_LABELS[card.rank];
  const suitStr = SUIT_SYMBOLS[card.suit];
  const isCourt = card.rank >= 11;

  el.innerHTML = `
    <div class="card-header">
      <span class="card-rank">${rankStr}</span>
      <span class="card-suit-top">${suitStr}</span>
    </div>
    <div class="card-center ${isCourt ? 'court' : ''}">${isCourt ? rankStr + suitStr : suitStr}</div>
    <div class="card-corner-bottom" aria-hidden="true">
      <span class="card-rank">${rankStr}</span>
      <span class="card-suit-top">${suitStr}</span>
    </div>
  `;
  return el;
}

function buildCardBackEl() {
  const el = document.createElement('div');
  el.className = 'card card-back';
  return el;
}

function isCardSelected(zone, info) {
  if (!selection || selection.zone !== zone) return false;
  if (zone === 'waste') return true;
  if (zone === 'foundation') return selection.suit === info.suit;
  if (zone === 'tableau') {
    return selection.col === info.col && info.index >= selection.index;
  }
  return false;
}

function sourceKey(source) {
  if (source.zone === 'waste') return 'waste';
  if (source.zone === 'foundation') return `foundation-${source.suit}`;
  return `tableau-${source.col}-${source.index}`;
}

function getSourceCards(source) {
  if (source.zone === 'waste') {
    return state.waste.length ? [state.waste[state.waste.length - 1]] : [];
  }
  if (source.zone === 'foundation') {
    const pile = state.foundations[source.suit];
    return pile.length ? [pile[pile.length - 1]] : [];
  }
  if (source.zone === 'tableau') {
    const col = state.tableau[source.col];
    if (!isValidTableauSection(col, source.index)) return [];
    return col.slice(source.index);
  }
  return [];
}

function render() {
  // Topbar
  els.modeBadge.textContent = state.drawMode === 3 ? 'Draw 3' : 'Draw 1';
  els.timerValue.textContent = formatTime(elapsedSec);
  els.btnUndo.disabled = state.history.length === 0 || isAutoCompleting;

  // Stock
  els.stockPile.innerHTML = '';
  if (state.stock.length > 0) {
    if (state.stock.length > 10) {
      const d2 = buildCardBackEl();
      d2.classList.add('stock-depth-2');
      els.stockPile.appendChild(d2);
    }
    if (state.stock.length > 3) {
      const d1 = buildCardBackEl();
      d1.classList.add('stock-depth-1');
      els.stockPile.appendChild(d1);
    }
    const topBack = buildCardBackEl();
    topBack.style.cursor = 'pointer';
    els.stockPile.appendChild(topBack);
  } else {
    const rec = document.createElement('div');
    rec.className = `recycle-indicator${state.waste.length === 0 ? ' disabled' : ''}`;
    rec.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M21 12a9 9 0 1 1-2.64-6.36" />
        <polyline points="21 3 21 9 15 9" />
      </svg>
    `;
    els.stockPile.appendChild(rec);
  }

  // Waste (fanned in Draw 3, single in Draw 1)
  els.wastePile.innerHTML = '';
  if (state.waste.length > 0) {
    const visibleCount = state.drawMode === 3 ? Math.min(3, Math.max(1, state.wasteVisibleCount), state.waste.length) : 1;
    const startIdx = state.waste.length - visibleCount;
    const { cardW } = getCardPixelMetrics();
    const fanStep = Math.round(cardW * 0.28);

    for (let i = 0; i < visibleCount; i += 1) {
      const card = state.waste[startIdx + i];
      const isTop = i === visibleCount - 1;
      const wrap = document.createElement('div');
      wrap.className = 'waste-card-wrap';
      wrap.style.left = `${i * fanStep}px`;
      wrap.style.zIndex = String(i + 1);

      const cardEl = buildCardFaceEl(card);
      if (!isTop) {
        cardEl.classList.add('waste-under');
      } else {
        if (isCardSelected('waste', {})) {
          cardEl.classList.add('selected');
        }
        attachCardPointerHandlers(cardEl, { zone: 'waste' });
      }

      wrap.appendChild(cardEl);
      els.wastePile.appendChild(wrap);
    }
  }

  // Foundations
  for (const suit of SUITS) {
    const slot = els.foundations[suit];
    slot.innerHTML = '';
    const pile = state.foundations[suit];
    if (pile.length === 0) {
      const wm = document.createElement('span');
      wm.className = `foundation-watermark${isRedSuit(suit) ? ' red' : ''}`;
      wm.textContent = SUIT_SYMBOLS[suit];
      slot.appendChild(wm);
    } else {
      const topCard = pile[pile.length - 1];
      const cardEl = buildCardFaceEl(topCard);
      if (isCardSelected('foundation', { suit })) {
        cardEl.classList.add('selected');
      }
      attachCardPointerHandlers(cardEl, { zone: 'foundation', suit });
      slot.appendChild(cardEl);
    }
  }

  // Tableau
  for (let colIdx = 0; colIdx < 7; colIdx += 1) {
    const colEl = els.tableauCols[colIdx];
    const col = state.tableau[colIdx];
    colEl.innerHTML = '';

    const emptySlot = document.createElement('div');
    emptySlot.className = 'tableau-empty-slot';
    emptySlot.textContent = 'K';
    colEl.appendChild(emptySlot);

    const { offsets, totalHeight } = computeColumnOffsets(col);
    colEl.style.height = `${totalHeight}px`;

    for (let cardIdx = 0; cardIdx < col.length; cardIdx += 1) {
      const card = col[cardIdx];
      const wrap = document.createElement('div');
      wrap.className = 'tableau-card-wrap';
      wrap.style.top = `${offsets[cardIdx]}px`;
      wrap.style.zIndex = String(cardIdx + 1);

      let cardEl;
      if (card.faceUp) {
        cardEl = buildCardFaceEl(card);
        if (isCardSelected('tableau', { col: colIdx, index: cardIdx })) {
          cardEl.classList.add('selected');
        }
        attachCardPointerHandlers(cardEl, { zone: 'tableau', col: colIdx, index: cardIdx });
      } else {
        cardEl = buildCardBackEl();
      }

      wrap.appendChild(cardEl);
      colEl.appendChild(wrap);
    }
  }

  // Auto-Complete Prompt
  if (!isAutoCompleting && canAutoComplete(state)) {
    els.autoCompleteBar.classList.remove('hidden');
  } else {
    els.autoCompleteBar.classList.add('hidden');
  }
}

/* ---------------- Pointer Dragging, Single-Tap Select, Double-Tap to Foundation ---------------- */

function attachCardPointerHandlers(cardEl, source) {
  cardEl.addEventListener('pointerdown', (e) => {
    if (isAutoCompleting || state.status !== 'playing') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const cards = getSourceCards(source);
    if (cards.length === 0) return;

    e.preventDefault();
    e.stopPropagation();

    const rect = cardEl.getBoundingClientRect();
    activeDrag = {
      pointerId: e.pointerId,
      source,
      cards,
      cardEl,
      startX: e.clientX,
      startY: e.clientY,
      originLeft: rect.left,
      originTop: rect.top,
      dragging: false,
      stackEl: null,
      validTargets: [],
      hoveredTarget: null,
    };
  });
}

function getOriginCardElements(source) {
  if (source.zone === 'waste') {
    const wraps = els.wastePile.querySelectorAll('.waste-card-wrap');
    if (!wraps.length) return [];
    const topCard = wraps[wraps.length - 1].querySelector('.card');
    return topCard ? [topCard] : [];
  }
  if (source.zone === 'foundation') {
    const card = els.foundations[source.suit].querySelector('.card');
    return card ? [card] : [];
  }
  if (source.zone === 'tableau') {
    const wraps = els.tableauCols[source.col].querySelectorAll('.tableau-card-wrap');
    const result = [];
    for (let i = source.index; i < wraps.length; i += 1) {
      const c = wraps[i].querySelector('.card');
      if (c) result.push(c);
    }
    return result;
  }
  return [];
}

function collectValidDropTargets(source, cards) {
  const targets = [];
  const lead = cards[0];

  // Foundations (single card only)
  if (cards.length === 1) {
    const suit = lead.suit;
    if (
      !(source.zone === 'foundation' && source.suit === suit) &&
      canPlaceOnFoundation(lead, state.foundations[suit], suit)
    ) {
      const el = els.foundations[suit];
      targets.push({
        zone: 'foundation',
        suit,
        el,
        rect: el.getBoundingClientRect(),
      });
    }
  }

  // Tableau columns
  for (let colIdx = 0; colIdx < 7; colIdx += 1) {
    if (source.zone === 'tableau' && source.col === colIdx) continue;
    if (canPlaceOnTableau(lead, state.tableau[colIdx])) {
      const colEl = els.tableauCols[colIdx];
      const colRect = colEl.getBoundingClientRect();
      // Extend drop zone generously below column bottom for easy touch drops
      const dropRect = {
        left: colRect.left - 6,
        right: colRect.right + 6,
        top: colRect.top - 6,
        bottom: Math.max(colRect.bottom + 40, colRect.top + 160),
      };
      targets.push({
        zone: 'tableau',
        col: colIdx,
        el: colEl,
        rect: dropRect,
      });
    }
  }

  return targets;
}

function startDragging(drag) {
  drag.dragging = true;

  // Hide original cards in DOM
  const originEls = getOriginCardElements(drag.source);
  originEls.forEach((el) => el.classList.add('dragging-origin'));
  drag.originEls = originEls;

  // Compute step between stacked cards
  const { cardH } = getCardPixelMetrics();
  let step = Math.max(22, Math.round(cardH * 0.27));
  if (drag.source.zone === 'tableau') {
    step = computeColumnOffsets(state.tableau[drag.source.col]).faceUpStep;
  }

  // Build floating stack
  const stackEl = document.createElement('div');
  stackEl.className = 'drag-stack';
  stackEl.style.left = `${drag.originLeft}px`;
  stackEl.style.top = `${drag.originTop}px`;

  drag.cards.forEach((card, i) => {
    const face = buildCardFaceEl(card);
    face.style.top = `${i * step}px`;
    face.style.zIndex = String(i + 1);
    stackEl.appendChild(face);
  });

  els.dragLayer.appendChild(stackEl);
  drag.stackEl = stackEl;
  drag.validTargets = collectValidDropTargets(drag.source, drag.cards);
}

function computeOverlapArea(a, b) {
  const xOverlap = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const yOverlap = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return xOverlap * yOverlap;
}

function findBestTarget(drag, dx, dy) {
  const { cardW, cardH } = getCardPixelMetrics();
  const cardBox = {
    left: drag.originLeft + dx,
    top: drag.originTop + dy,
    right: drag.originLeft + dx + cardW,
    bottom: drag.originTop + dy + cardH,
  };

  let best = null;
  let bestScore = 0;

  for (const t of drag.validTargets) {
    const area = computeOverlapArea(cardBox, t.rect);
    if (area > bestScore) {
      bestScore = area;
      best = t;
    }
  }
  return best;
}

function clearTargetHighlights(targets) {
  targets.forEach((t) => t.el.classList.remove('drop-valid'));
}

window.addEventListener('pointermove', (e) => {
  if (!activeDrag || e.pointerId !== activeDrag.pointerId) return;

  const dx = e.clientX - activeDrag.startX;
  const dy = e.clientY - activeDrag.startY;

  if (!activeDrag.dragging) {
    if (Math.hypot(dx, dy) < 6) return;
    startDragging(activeDrag);
  }

  activeDrag.stackEl.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;

  const best = findBestTarget(activeDrag, dx, dy);
  if (best !== activeDrag.hoveredTarget) {
    clearTargetHighlights(activeDrag.validTargets);
    if (best) best.el.classList.add('drop-valid');
    activeDrag.hoveredTarget = best;
  }
});

function finishDrag(e, cancelled = false) {
  if (!activeDrag || e.pointerId !== activeDrag.pointerId) return;
  const drag = activeDrag;
  activeDrag = null;

  if (drag.dragging) {
    clearTargetHighlights(drag.validTargets);

    if (!cancelled && drag.hoveredTarget) {
      // Valid drop!
      if (drag.stackEl) drag.stackEl.remove();
      const target =
        drag.hoveredTarget.zone === 'foundation'
          ? { zone: 'foundation', suit: drag.hoveredTarget.suit }
          : { zone: 'tableau', col: drag.hoveredTarget.col };

      markGameStartedIfNeeded();
      const res = moveCards(state, drag.source, target);
      selection = null;
      softLockDismissed = false;

      if (res.ok) {
        if (res.targetZone === 'foundation') {
          sound.foundation(res.cards[0].rank);
        } else if (res.flipped) {
          sound.flip();
        } else {
          sound.place();
        }
        render();
        postMoveChecks(res);
      } else {
        render();
      }
    } else {
      // Invalid drop: smooth spring-back animation
      const stackEl = drag.stackEl;
      if (stackEl) {
        stackEl.classList.add('spring-back');
        requestAnimationFrame(() => {
          stackEl.style.transform = 'translate3d(0px, 0px, 0px)';
        });
        setTimeout(() => {
          stackEl.remove();
          if (drag.originEls) {
            drag.originEls.forEach((el) => el.classList.remove('dragging-origin'));
          }
        }, 230);
      } else if (drag.originEls) {
        drag.originEls.forEach((el) => el.classList.remove('dragging-origin'));
      }
    }
    return;
  }

  // Not dragged -> Tap!
  if (!cancelled) {
    handleCardTap(drag.source, drag.cardEl, e.clientX, e.clientY);
  }
}

window.addEventListener('pointerup', (e) => finishDrag(e, false));
window.addEventListener('pointercancel', (e) => finishDrag(e, true));

function handleCardTap(source, cardEl, clientX, clientY) {
  const now = performance.now();
  const key = sourceKey(source);

  const isDoubleTap =
    lastTap &&
    lastTap.key === key &&
    now - lastTap.time < 340 &&
    Math.hypot(clientX - lastTap.x, clientY - lastTap.y) < 32;

  if (isDoubleTap) {
    lastTap = null;
    handleDoubleTapToFoundation(source, cardEl);
    return;
  }

  lastTap = { key, time: now, x: clientX, y: clientY };

  // Single Tap: STRICTLY selection only (toggle if tapping already-selected card). Never auto-move.
  if (selection && sourceKey(selection) === key) {
    selection = null;
  } else {
    selection = { ...source };
    sound.select();
  }
  render();
}

function animateCardFlight(card, fromRect, toRect, duration = 240) {
  return new Promise((resolve) => {
    const flyEl = buildCardFaceEl(card);
    flyEl.classList.add('fly-card');
    flyEl.style.left = `${fromRect.left}px`;
    flyEl.style.top = `${fromRect.top}px`;
    flyEl.style.width = `${fromRect.width}px`;
    flyEl.style.height = `${fromRect.height}px`;
    flyEl.style.transitionDuration = `${duration}ms`;

    els.flyLayer.appendChild(flyEl);
    // Force reflow
    flyEl.getBoundingClientRect();

    const dx = toRect.left - fromRect.left;
    const dy = toRect.top - fromRect.top;
    flyEl.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;

    setTimeout(() => {
      flyEl.remove();
      resolve();
    }, duration + 20);
  });
}

async function handleDoubleTapToFoundation(source, cardEl) {
  // Only top of Waste or bottom-most face-up card of Tableau can double-tap to Foundation
  const isEligible =
    source.zone === 'waste' ||
    (source.zone === 'tableau' && source.index === state.tableau[source.col].length - 1);

  if (!isEligible) {
    triggerShake(cardEl);
    sound.invalid();
    return;
  }

  const fromRect = cardEl.getBoundingClientRect();
  const card =
    source.zone === 'waste'
      ? state.waste[state.waste.length - 1]
      : state.tableau[source.col][source.index];

  const toRect = els.foundations[card.suit].getBoundingClientRect();

  markGameStartedIfNeeded();
  const res = sendToFoundation(state, source);
  if (!res.ok) {
    triggerShake(cardEl);
    sound.invalid();
    return;
  }

  selection = null;
  softLockDismissed = false;
  sound.foundation(card.rank);

  // Render updated state, temporarily hide newly placed card on foundation during flight
  render();
  const destCardEl = els.foundations[card.suit].querySelector('.card');
  if (destCardEl) destCardEl.style.visibility = 'hidden';

  await animateCardFlight(card, fromRect, toRect, 220);

  if (destCardEl) destCardEl.style.visibility = '';
  postMoveChecks(res);
}

function triggerShake(el) {
  if (!el) return;
  el.classList.remove('shake');
  void el.offsetWidth;
  el.classList.add('shake');
}

/* ---------------- Stock, Undo, Auto-Complete, Win & Soft Lock ---------------- */

function handleStockTap() {
  if (isAutoCompleting || state.status !== 'playing') return;
  selection = null;
  lastTap = null;

  if (state.stock.length === 0 && state.waste.length === 0) return;

  markGameStartedIfNeeded();
  const res = drawOrRecycle(state);
  if (!res.ok) return;

  if (res.type === 'draw') {
    sound.draw();
  } else if (res.type === 'recycle') {
    sound.recycle();
  }

  render();
  postMoveChecks({ won: false });
}

function handleUndo() {
  if (isAutoCompleting || state.history.length === 0) return;
  const res = undo(state);
  if (!res.ok) return;
  selection = null;
  lastTap = null;
  softLockDismissed = false;
  sound.undo();
  hideModals();
  render();
}

async function runAutoComplete() {
  if (isAutoCompleting || !canAutoComplete(state)) return;
  isAutoCompleting = true;
  selection = null;
  els.autoCompleteBar.classList.add('hidden');
  els.btnUndo.disabled = true;

  while (state.status === 'playing') {
    const next = getNextAutoCompleteMove(state);
    if (!next) break;

    const colWraps = els.tableauCols[next.col].querySelectorAll('.tableau-card-wrap');
    const srcWrap = colWraps[next.index];
    const fromRect = srcWrap ? srcWrap.getBoundingClientRect() : els.tableauCols[next.col].getBoundingClientRect();
    const toRect = els.foundations[next.card.suit].getBoundingClientRect();

    const res = sendToFoundation(state, { zone: 'tableau', col: next.col, index: next.index });
    if (!res.ok) break;

    sound.foundation(next.card.rank);
    render();

    const destCardEl = els.foundations[next.card.suit].querySelector('.card');
    if (destCardEl) destCardEl.style.visibility = 'hidden';

    animateCardFlight(next.card, fromRect, toRect, 180).then(() => {
      if (destCardEl) destCardEl.style.visibility = '';
    });

    await new Promise((r) => setTimeout(r, 85));
  }

  await new Promise((r) => setTimeout(r, 200));
  isAutoCompleting = false;
  render();

  if (state.status === 'won') {
    handleWin();
  }
}

function postMoveChecks(res) {
  if (res.won || state.status === 'won') {
    handleWin();
    return;
  }

  if (!softLockDismissed && !canAutoComplete(state) && !hasConstructiveMoves(state)) {
    els.softLockModal.classList.remove('hidden');
  }
}

function handleWin() {
  stopTimer();
  recordWin();
  sound.win();
  els.winTime.textContent = formatTime(elapsedSec);
  els.winMode.textContent = state.drawMode === 3 ? 'Draw 3' : 'Draw 1';
  els.winModal.classList.remove('hidden');
}

function hideModals() {
  els.settingsModal.classList.add('hidden');
  els.winModal.classList.add('hidden');
  els.softLockModal.classList.add('hidden');
}

function updateSettingsUI() {
  document.querySelectorAll('.seg-btn').forEach((btn) => {
    const key = btn.dataset.setting;
    const val = btn.dataset.value;
    const current = String(prefs[key]);
    btn.classList.toggle('active', current === val);
  });

  els.statWinRate.textContent = `${stats.gamesWon} / ${stats.gamesPlayed}`;
  els.statBestTime.textContent = formatTime(stats.bestTimeSec);
}

function startNewGame(drawMode = prefs.drawMode) {
  isAutoCompleting = false;
  selection = null;
  lastTap = null;
  softLockDismissed = false;
  hasRecordedGameStart = false;
  elapsedSec = 0;
  hideModals();

  state = createGame({ drawMode });
  render();
  startTimer();
}

function handleRestart() {
  if (!state) return;
  isAutoCompleting = false;
  selection = null;
  lastTap = null;
  softLockDismissed = false;
  elapsedSec = 0;
  hideModals();

  state = restartGame(state);
  render();
  startTimer();
  showToast('Deal restarted');
}

/* ---------------- Event Listeners ---------------- */

els.stockPile.addEventListener('click', handleStockTap);
els.stockPile.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    handleStockTap();
  }
});

// Clicking empty felt clears selection
els.tableArea.addEventListener('pointerdown', (e) => {
  if (e.target === els.tableArea || e.target.classList.contains('board-container') || e.target.classList.contains('tableau-row')) {
    if (selection) {
      selection = null;
      render();
    }
  }
});

els.btnUndo.addEventListener('click', handleUndo);
els.btnRestart.addEventListener('click', handleRestart);
els.btnNewGame.addEventListener('click', () => startNewGame(prefs.drawMode));
els.btnAutoComplete.addEventListener('click', runAutoComplete);

// Settings modal
els.btnSettings.addEventListener('click', () => {
  updateSettingsUI();
  els.settingsModal.classList.remove('hidden');
});
els.modeBadge.addEventListener('click', () => {
  updateSettingsUI();
  els.settingsModal.classList.remove('hidden');
});
els.btnCloseSettings.addEventListener('click', () => els.settingsModal.classList.add('hidden'));
els.settingsModal.addEventListener('click', (e) => {
  if (e.target === els.settingsModal) els.settingsModal.classList.add('hidden');
});

document.querySelectorAll('.seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const key = btn.dataset.setting;
    const rawVal = btn.dataset.value;

    if (key === 'drawMode') {
      const nextMode = Number(rawVal);
      if (prefs.drawMode !== nextMode) {
        prefs.drawMode = nextMode;
        saveJSON(STORAGE_PREFS_KEY, prefs);
        updateSettingsUI();
        startNewGame(nextMode);
        showToast(`Switched to Draw ${nextMode}`);
      }
    } else if (key === 'soundEnabled') {
      prefs.soundEnabled = rawVal === 'true';
      sound.setEnabled(prefs.soundEnabled);
      saveJSON(STORAGE_PREFS_KEY, prefs);
      updateSettingsUI();
    }
  });
});

// Win modal
els.btnWinNewGame.addEventListener('click', () => startNewGame(prefs.drawMode));

// Soft lock modal
els.btnSoftLockUndo.addEventListener('click', handleUndo);
els.btnSoftLockRestart.addEventListener('click', handleRestart);
els.btnSoftLockNew.addEventListener('click', () => startNewGame(prefs.drawMode));
els.btnSoftLockDismiss.addEventListener('click', () => {
  softLockDismissed = true;
  els.softLockModal.classList.add('hidden');
});

// Keyboard shortcuts
window.addEventListener('keydown', (e) => {
  if (isModalOpen()) {
    if (e.key === 'Escape') hideModals();
    return;
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    handleUndo();
  } else if (!e.metaKey && !e.ctrlKey && !e.altKey) {
    if (e.key.toLowerCase() === 'z') {
      handleUndo();
    } else if (e.key === ' ') {
      e.preventDefault();
      handleStockTap();
    }
  }
});

// Re-layout tableau offsets cleanly on resize
window.addEventListener('resize', () => {
  if (state) render();
});

// Init
updateSettingsUI();
startNewGame(prefs.drawMode);
