/**
 * Pure Klondike Solitaire game engine (zero DOM dependencies).
 */

export const SUITS = ['spades', 'hearts', 'diamonds', 'clubs'];

export const SUIT_SYMBOLS = {
  spades: '♠',
  hearts: '♥',
  diamonds: '♦',
  clubs: '♣',
};

export const RANK_LABELS = {
  1: 'A',
  2: '2',
  3: '3',
  4: '4',
  5: '5',
  6: '6',
  7: '7',
  8: '8',
  9: '9',
  10: '10',
  11: 'J',
  12: 'Q',
  13: 'K',
};

export function isRedSuit(suit) {
  return suit === 'hearts' || suit === 'diamonds';
}

export function createDeck() {
  const deck = [];
  for (const suit of SUITS) {
    for (let rank = 1; rank <= 13; rank += 1) {
      deck.push({
        id: `${suit}-${rank}`,
        suit,
        rank,
        faceUp: false,
      });
    }
  }
  return deck;
}

export function shuffleDeck(deck, rng = Math.random) {
  const copy = deck.map((c) => ({ ...c }));
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function clonePile(pile) {
  return pile.map((c) => ({ ...c }));
}

function cloneBoard(state) {
  return {
    stock: clonePile(state.stock),
    waste: clonePile(state.waste),
    foundations: {
      spades: clonePile(state.foundations.spades),
      hearts: clonePile(state.foundations.hearts),
      diamonds: clonePile(state.foundations.diamonds),
      clubs: clonePile(state.foundations.clubs),
    },
    tableau: state.tableau.map(clonePile),
    wasteVisibleCount: state.wasteVisibleCount,
    status: state.status,
  };
}

function dealFromDeck(orderedDeck, drawMode = 1) {
  const deck = orderedDeck.map((c) => ({ ...c, faceUp: false }));
  const tableau = Array.from({ length: 7 }, () => []);
  let cursor = 0;

  for (let col = 0; col < 7; col += 1) {
    for (let row = 0; row <= col; row += 1) {
      const card = { ...deck[cursor], faceUp: row === col };
      tableau[col].push(card);
      cursor += 1;
    }
  }

  // Remaining 24 cards form Stock (top of stock is end of array for O(1) pop)
  const stock = deck.slice(cursor).reverse().map((c) => ({ ...c, faceUp: false }));

  return {
    drawMode: drawMode === 3 ? 3 : 1,
    initialDeck: orderedDeck.map((c) => ({ ...c, faceUp: false })),
    stock,
    waste: [],
    wasteVisibleCount: 0,
    foundations: {
      spades: [],
      hearts: [],
      diamonds: [],
      clubs: [],
    },
    tableau,
    history: [],
    actionCount: 0,
    status: 'playing', // 'playing' | 'won'
  };
}

export function createGame({ drawMode = 1, deck = null, rng = Math.random } = {}) {
  const ordered = deck ? deck.map((c) => ({ ...c, faceUp: false })) : shuffleDeck(createDeck(), rng);
  return dealFromDeck(ordered, drawMode);
}

export function restartGame(state) {
  return dealFromDeck(state.initialDeck, state.drawMode);
}

function pushHistory(state) {
  state.history.push(cloneBoard(state));
}

export function canPlaceOnTableau(card, targetColumn) {
  if (!card) return false;
  if (targetColumn.length === 0) {
    return card.rank === 13; // Only King on empty column
  }
  const top = targetColumn[targetColumn.length - 1];
  if (!top.faceUp) return false;
  return isRedSuit(card.suit) !== isRedSuit(top.suit) && card.rank === top.rank - 1;
}

export function canPlaceOnFoundation(card, foundationPile, expectedSuit = null) {
  if (!card) return false;
  if (expectedSuit && card.suit !== expectedSuit) return false;
  if (foundationPile.length === 0) {
    return card.rank === 1;
  }
  const top = foundationPile[foundationPile.length - 1];
  return top.suit === card.suit && card.rank === top.rank + 1;
}

/**
 * Checks whether a slice from a tableau column starting at cardIndex is a valid movable section.
 */
export function isValidTableauSection(column, startIndex) {
  if (startIndex < 0 || startIndex >= column.length) return false;
  if (!column[startIndex].faceUp) return false;
  for (let i = startIndex; i < column.length - 1; i += 1) {
    const upper = column[i];
    const lower = column[i + 1];
    if (!lower.faceUp) return false;
    if (isRedSuit(upper.suit) === isRedSuit(lower.suit)) return false;
    if (upper.rank !== lower.rank + 1) return false;
  }
  return true;
}

export function getFoundationTotal(state) {
  return SUITS.reduce((sum, s) => sum + state.foundations[s].length, 0);
}

function checkWin(state) {
  if (getFoundationTotal(state) === 52) {
    state.status = 'won';
    return true;
  }
  return false;
}

function revealExposedTableauTop(column) {
  if (column.length > 0 && !column[column.length - 1].faceUp) {
    column[column.length - 1].faceUp = true;
    return true;
  }
  return false;
}

/**
 * Tap Stock:
 * - If Stock has cards: deal 1 or 3 cards (up to remaining) to Waste.
 * - If Stock is empty and Waste has cards: recycle Waste back into Stock in original order.
 */
export function drawOrRecycle(state) {
  if (state.status !== 'playing') return { ok: false, type: 'ended' };

  if (state.stock.length > 0) {
    pushHistory(state);
    const count = Math.min(state.drawMode, state.stock.length);
    const drawn = [];
    for (let i = 0; i < count; i += 1) {
      const card = state.stock.pop();
      card.faceUp = true;
      state.waste.push(card);
      drawn.push(card);
    }
    state.wasteVisibleCount = count;
    state.actionCount += 1;
    return { ok: true, type: 'draw', cards: drawn };
  }

  if (state.waste.length > 0) {
    pushHistory(state);
    // Reverse waste back onto stock so the first card drawn is drawn first again
    while (state.waste.length > 0) {
      const card = state.waste.pop();
      card.faceUp = false;
      state.stock.push(card);
    }
    state.wasteVisibleCount = 0;
    state.actionCount += 1;
    return { ok: true, type: 'recycle' };
  }

  return { ok: false, type: 'empty' };
}

/**
 * Move cards from source ({ zone: 'tableau'|'waste'|'foundation', col?, index?, suit? })
 * to target ({ zone: 'tableau'|'foundation', col?, suit? }).
 */
export function moveCards(state, source, target) {
  if (state.status !== 'playing') return { ok: false, reason: 'ended' };

  let moving = [];
  if (source.zone === 'waste') {
    if (state.waste.length === 0) return { ok: false, reason: 'empty_source' };
    moving = [state.waste[state.waste.length - 1]];
  } else if (source.zone === 'foundation') {
    const pile = state.foundations[source.suit];
    if (!pile || pile.length === 0) return { ok: false, reason: 'empty_source' };
    moving = [pile[pile.length - 1]];
  } else if (source.zone === 'tableau') {
    const col = state.tableau[source.col];
    if (!col || !isValidTableauSection(col, source.index)) {
      return { ok: false, reason: 'invalid_section' };
    }
    moving = col.slice(source.index);
  } else {
    return { ok: false, reason: 'unknown_source' };
  }

  if (moving.length === 0) return { ok: false, reason: 'empty_moving' };

  // Validate target
  if (target.zone === 'tableau') {
    if (source.zone === 'tableau' && source.col === target.col) {
      return { ok: false, reason: 'same_column' };
    }
    const destCol = state.tableau[target.col];
    if (!destCol || !canPlaceOnTableau(moving[0], destCol)) {
      return { ok: false, reason: 'illegal_tableau' };
    }
  } else if (target.zone === 'foundation') {
    if (moving.length !== 1) return { ok: false, reason: 'foundation_single_only' };
    const targetSuit = target.suit || moving[0].suit;
    if (source.zone === 'foundation' && source.suit === targetSuit) {
      return { ok: false, reason: 'same_foundation' };
    }
    const destPile = state.foundations[targetSuit];
    if (!destPile || !canPlaceOnFoundation(moving[0], destPile, targetSuit)) {
      return { ok: false, reason: 'illegal_foundation' };
    }
  } else {
    return { ok: false, reason: 'unknown_target' };
  }

  // Commit move
  pushHistory(state);

  let flipped = false;
  if (source.zone === 'waste') {
    state.waste.pop();
    if (state.wasteVisibleCount > 1) {
      state.wasteVisibleCount -= 1;
    } else {
      state.wasteVisibleCount = state.waste.length > 0 ? 1 : 0;
    }
  } else if (source.zone === 'foundation') {
    state.foundations[source.suit].pop();
  } else if (source.zone === 'tableau') {
    const srcCol = state.tableau[source.col];
    srcCol.splice(source.index);
    flipped = revealExposedTableauTop(srcCol);
  }

  if (target.zone === 'tableau') {
    state.tableau[target.col].push(...moving);
  } else if (target.zone === 'foundation') {
    const targetSuit = target.suit || moving[0].suit;
    state.foundations[targetSuit].push(moving[0]);
  }

  state.actionCount += 1;
  const won = checkWin(state);

  return {
    ok: true,
    cards: moving,
    flipped,
    won,
    targetZone: target.zone,
    targetSuit: target.zone === 'foundation' ? (target.suit || moving[0].suit) : null,
  };
}

/**
 * Double-tap a playable card (top of Waste or bottom-most face-up card of a Tableau column)
 * to send it to its matching Foundation pile if legal.
 */
export function sendToFoundation(state, source) {
  if (state.status !== 'playing') return { ok: false, reason: 'ended' };

  let card = null;
  if (source.zone === 'waste') {
    if (state.waste.length === 0) return { ok: false, reason: 'empty' };
    card = state.waste[state.waste.length - 1];
  } else if (source.zone === 'tableau') {
    const col = state.tableau[source.col];
    if (!col || col.length === 0) return { ok: false, reason: 'empty' };
    if (source.index !== col.length - 1) return { ok: false, reason: 'not_bottom_card' };
    card = col[col.length - 1];
    if (!card.faceUp) return { ok: false, reason: 'face_down' };
  } else {
    return { ok: false, reason: 'unsupported_zone' };
  }

  return moveCards(state, source, { zone: 'foundation', suit: card.suit });
}

/**
 * Finds the best legal destination for a single-tap auto-move.
 * Priority:
 * 1. Matching Foundation (for single cards from Waste or bottom of Tableau)
 * 2. Non-empty Tableau column (descending rank, alternating color)
 * 3. Empty Tableau column (for Kings; skips pointless empty-to-empty King hops)
 */
export function findAutoMoveTarget(state, source) {
  if (state.status !== 'playing') return null;

  let moving = [];
  if (source.zone === 'waste') {
    if (state.waste.length === 0) return null;
    moving = [state.waste[state.waste.length - 1]];
  } else if (source.zone === 'foundation') {
    const pile = state.foundations[source.suit];
    if (!pile || pile.length === 0) return null;
    moving = [pile[pile.length - 1]];
  } else if (source.zone === 'tableau') {
    const col = state.tableau[source.col];
    if (!col || !isValidTableauSection(col, source.index)) return null;
    moving = col.slice(source.index);
  } else {
    return null;
  }

  const lead = moving[0];

  // 1. Foundation first for single cards (from Waste or bottom of Tableau)
  if (moving.length === 1 && source.zone !== 'foundation') {
    if (canPlaceOnFoundation(lead, state.foundations[lead.suit], lead.suit)) {
      return { zone: 'foundation', suit: lead.suit };
    }
  }

  // 2. Non-empty Tableau columns
  for (let colIdx = 0; colIdx < 7; colIdx += 1) {
    if (source.zone === 'tableau' && source.col === colIdx) continue;
    const destCol = state.tableau[colIdx];
    if (destCol.length > 0 && canPlaceOnTableau(lead, destCol)) {
      return { zone: 'tableau', col: colIdx };
    }
  }

  // 3. Empty Tableau columns (Kings)
  const isBaseKingOnTableau = source.zone === 'tableau' && source.index === 0 && lead.rank === 13;
  if (!isBaseKingOnTableau) {
    for (let colIdx = 0; colIdx < 7; colIdx += 1) {
      if (source.zone === 'tableau' && source.col === colIdx) continue;
      const destCol = state.tableau[colIdx];
      if (destCol.length === 0 && canPlaceOnTableau(lead, destCol)) {
        return { zone: 'tableau', col: colIdx };
      }
    }
  }

  return null;
}

export function undo(state) {
  if (state.history.length === 0) return { ok: false };
  const prev = state.history.pop();
  state.stock = prev.stock;
  state.waste = prev.waste;
  state.wasteVisibleCount = prev.wasteVisibleCount;
  state.foundations = prev.foundations;
  state.tableau = prev.tableau;
  state.status = prev.status;
  return { ok: true };
}

/**
 * Auto-Complete Trigger Conditions (GDD Section 4.1):
 * 1. All cards in the Tableau are face-up.
 * 2. The Stock pile is empty.
 * 3. The Waste pile is empty.
 * (And game is not yet won.)
 */
export function canAutoComplete(state) {
  if (state.status !== 'playing') return false;
  if (state.stock.length > 0 || state.waste.length > 0) return false;
  if (getFoundationTotal(state) === 52) return false;

  for (const col of state.tableau) {
    for (const card of col) {
      if (!card.faceUp) return false;
    }
  }
  return true;
}

/**
 * Picks the next single card to move from Tableau to Foundation during Auto-Complete.
 * Always chooses the lowest-rank legal top card so cards ascend smoothly.
 */
export function getNextAutoCompleteMove(state) {
  let best = null;
  for (let colIdx = 0; colIdx < 7; colIdx += 1) {
    const col = state.tableau[colIdx];
    if (col.length === 0) continue;
    const card = col[col.length - 1];
    if (card.faceUp && canPlaceOnFoundation(card, state.foundations[card.suit], card.suit)) {
      if (!best || card.rank < best.card.rank) {
        best = { col: colIdx, index: col.length - 1, card };
      }
    }
  }
  return best;
}

/**
 * Checks whether any constructive move remains (for soft-lock detection).
 * Conservative: returns true if ANY move to foundation exists, ANY reachable stock/waste card
 * can be placed on tableau or foundation, or ANY tableau move uncovers a face-down card
 * or moves a non-bottom King into an empty column.
 */
export function hasConstructiveMoves(state) {
  if (state.status !== 'playing') return true;

  // 1. Any tableau top card to foundation
  for (let c = 0; c < 7; c += 1) {
    const col = state.tableau[c];
    if (col.length === 0) continue;
    const top = col[col.length - 1];
    if (top.faceUp && canPlaceOnFoundation(top, state.foundations[top.suit], top.suit)) {
      return true;
    }
  }

  // 2. Any reachable waste/stock card to foundation or tableau
  const reachableCards = [];
  if (state.waste.length > 0) {
    reachableCards.push(state.waste[state.waste.length - 1]);
  }
  // Simulate full pass of stock + recycled waste
  const simStock = clonePile(state.stock);
  const simWaste = clonePile(state.waste);
  const totalDeckCards = simStock.length + simWaste.length;
  if (totalDeckCards > 0) {
    // At most 2 full passes to visit all reachable draw positions
    const maxSteps = Math.ceil((totalDeckCards * 2) / state.drawMode) + 4;
    for (let step = 0; step < maxSteps; step += 1) {
      if (simStock.length > 0) {
        const count = Math.min(state.drawMode, simStock.length);
        for (let i = 0; i < count; i += 1) {
          simWaste.push(simStock.pop());
        }
        reachableCards.push(simWaste[simWaste.length - 1]);
      } else if (simWaste.length > 0) {
        while (simWaste.length > 0) {
          simStock.push(simWaste.pop());
        }
      } else {
        break;
      }
    }
  }

  for (const card of reachableCards) {
    if (canPlaceOnFoundation(card, state.foundations[card.suit], card.suit)) {
      return true;
    }
    for (let c = 0; c < 7; c += 1) {
      if (canPlaceOnTableau(card, state.tableau[c])) {
        return true;
      }
    }
  }

  // 3. Any tableau move that uncovers a face-down card, frees a column for a waiting King,
  // or exposes a card that can immediately go to a foundation.
  const hasWaitingKing = state.tableau.some((col) => {
    const firstFaceUp = col.findIndex((c) => c.faceUp);
    return firstFaceUp > 0 && col[firstFaceUp].rank === 13;
  });

  for (let srcIdx = 0; srcIdx < 7; srcIdx += 1) {
    const srcCol = state.tableau[srcIdx];
    const firstFaceUp = srcCol.findIndex((c) => c.faceUp);
    if (firstFaceUp === -1) continue;

    // Check moving the entire face-up stack (uncovers face-down card or frees column)
    const leadCard = srcCol[firstFaceUp];
    for (let dstIdx = 0; dstIdx < 7; dstIdx += 1) {
      if (srcIdx === dstIdx) continue;
      if (!canPlaceOnTableau(leadCard, state.tableau[dstIdx])) continue;

      if (firstFaceUp > 0) {
        return true; // Uncovers a face-down card
      }
      if (state.tableau[dstIdx].length > 0 && hasWaitingKing) {
        return true; // Frees an empty column for a King buried over face-down cards
      }
    }

    // Check splitting a face-up stack to expose a card that can go to foundation
    for (let splitIdx = firstFaceUp + 1; splitIdx < srcCol.length; splitIdx += 1) {
      const exposedCard = srcCol[splitIdx - 1];
      if (!canPlaceOnFoundation(exposedCard, state.foundations[exposedCard.suit], exposedCard.suit)) {
        continue;
      }
      const splitLead = srcCol[splitIdx];
      for (let dstIdx = 0; dstIdx < 7; dstIdx += 1) {
        if (srcIdx === dstIdx) continue;
        if (canPlaceOnTableau(splitLead, state.tableau[dstIdx])) {
          return true;
        }
      }
    }
  }

  return false;
}
