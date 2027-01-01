import assert from 'node:assert/strict';
import {
  SUITS,
  createDeck,
  createGame,
  restartGame,
  canPlaceOnTableau,
  canPlaceOnFoundation,
  isValidTableauSection,
  drawOrRecycle,
  moveCards,
  sendToFoundation,
  findAutoMoveTarget,
  undo,
  canAutoComplete,
  getNextAutoCompleteMove,
  getFoundationTotal,
} from '../js/engine.js';

function card(suit, rank, faceUp = true) {
  return { id: `${suit}-${rank}`, suit, rank, faceUp };
}

function testInitialDeal() {
  const state = createGame({ drawMode: 1 });
  assert.equal(state.stock.length, 24);
  assert.equal(state.waste.length, 0);
  assert.equal(getFoundationTotal(state), 0);

  let tableauCount = 0;
  for (let col = 0; col < 7; col += 1) {
    assert.equal(state.tableau[col].length, col + 1);
    tableauCount += state.tableau[col].length;
    for (let i = 0; i < state.tableau[col].length; i += 1) {
      assert.equal(state.tableau[col][i].faceUp, i === col);
    }
  }
  assert.equal(tableauCount, 28);
  assert.equal(state.stock.length + tableauCount, 52);
}

function testDraw1AndUnlimitedRecycleOrder() {
  const deck = createDeck();
  const state = createGame({ drawMode: 1, deck });
  const originalTopThree = [
    state.stock[state.stock.length - 1].id,
    state.stock[state.stock.length - 2].id,
    state.stock[state.stock.length - 3].id,
  ];

  // Draw all 24 stock cards
  const firstPass = [];
  for (let i = 0; i < 24; i += 1) {
    const res = drawOrRecycle(state);
    assert.equal(res.ok, true);
    assert.equal(res.type, 'draw');
    firstPass.push(res.cards[0].id);
  }
  assert.deepEqual(firstPass.slice(0, 3), originalTopThree);
  assert.equal(state.stock.length, 0);
  assert.equal(state.waste.length, 24);

  // Recycle
  const rec = drawOrRecycle(state);
  assert.equal(rec.ok, true);
  assert.equal(rec.type, 'recycle');
  assert.equal(state.stock.length, 24);
  assert.equal(state.waste.length, 0);

  // Second pass must preserve exact original order
  const secondPass = [];
  for (let i = 0; i < 24; i += 1) {
    const res = drawOrRecycle(state);
    secondPass.push(res.cards[0].id);
  }
  assert.deepEqual(secondPass, firstPass);

  // Unlimited recycling: recycle again
  const rec2 = drawOrRecycle(state);
  assert.equal(rec2.ok, true);
  assert.equal(rec2.type, 'recycle');
}

function testDraw3Mode() {
  const state = createGame({ drawMode: 3, deck: createDeck() });
  const res = drawOrRecycle(state);
  assert.equal(res.ok, true);
  assert.equal(res.cards.length, 3);
  assert.equal(state.waste.length, 3);
  assert.equal(state.wasteVisibleCount, 3);
  assert.equal(state.stock.length, 21);
}

function testTableauSectionMovesAndFlip() {
  const state = createGame({ drawMode: 1 });
  state.tableau = [
    [card('spades', 10, false), card('hearts', 7, true), card('clubs', 6, true)],
    [card('spades', 8, true)],
    [],
    [],
    [],
    [],
    [],
  ];

  // Valid section move: H7 + C6 onto S8
  assert.equal(isValidTableauSection(state.tableau[0], 1), true);
  assert.equal(canPlaceOnTableau(state.tableau[0][1], state.tableau[1]), true);

  const res = moveCards(state, { zone: 'tableau', col: 0, index: 1 }, { zone: 'tableau', col: 1 });
  assert.equal(res.ok, true);
  assert.equal(res.flipped, true);
  assert.equal(state.tableau[0].length, 1);
  assert.equal(state.tableau[0][0].faceUp, true); // S10 flipped face-up!
  assert.equal(state.tableau[1].length, 3);

  // Non-King cannot move to empty column
  const badEmpty = moveCards(state, { zone: 'tableau', col: 0, index: 0 }, { zone: 'tableau', col: 2 });
  assert.equal(badEmpty.ok, false);

  // King can move to empty column
  state.tableau[3] = [card('diamonds', 13, true)];
  const kingMove = moveCards(state, { zone: 'tableau', col: 3, index: 0 }, { zone: 'tableau', col: 2 });
  assert.equal(kingMove.ok, true);
  assert.equal(state.tableau[2][0].rank, 13);
}

function testDoubleTapToFoundationAndUndo() {
  const state = createGame({ drawMode: 1 });
  state.tableau = [
    [card('hearts', 2, true), card('hearts', 1, true)],
    [],
    [],
    [],
    [],
    [],
    [],
  ];
  state.waste = [card('spades', 1, true)];
  state.stock = [];

  // Double-tap Ace of Hearts (bottom-most card)
  const r1 = sendToFoundation(state, { zone: 'tableau', col: 0, index: 1 });
  assert.equal(r1.ok, true);
  assert.equal(state.foundations.hearts.length, 1);

  // Double-tap 2 of Hearts
  const r2 = sendToFoundation(state, { zone: 'tableau', col: 0, index: 0 });
  assert.equal(r2.ok, true);
  assert.equal(state.foundations.hearts.length, 2);

  // Double-tap Ace of Spades from Waste
  const r3 = sendToFoundation(state, { zone: 'waste' });
  assert.equal(r3.ok, true);
  assert.equal(state.foundations.spades.length, 1);

  // Unlimited undo restores all 3 moves
  assert.equal(undo(state).ok, true);
  assert.equal(state.foundations.spades.length, 0);
  assert.equal(state.waste.length, 1);

  assert.equal(undo(state).ok, true);
  assert.equal(undo(state).ok, true);
  assert.equal(state.foundations.hearts.length, 0);
  assert.equal(state.tableau[0].length, 2);
}

function testAutoCompleteConditionsAndWin() {
  const state = createGame({ drawMode: 1 });
  state.stock = [card('spades', 1, false)];
  state.waste = [];
  state.tableau = [[], [], [], [], [], [], []];
  for (const s of SUITS) state.foundations[s] = [];

  // Stock not empty -> cannot auto-complete
  assert.equal(canAutoComplete(state), false);

  // Move to Waste -> still cannot auto-complete
  state.stock = [];
  state.waste = [card('spades', 1, true)];
  assert.equal(canAutoComplete(state), false);

  // Empty Stock & Waste, but one face-down card in Tableau -> cannot auto-complete
  state.waste = [];
  state.tableau[0] = [card('spades', 1, false)];
  assert.equal(canAutoComplete(state), false);

  // Build full winnable endgame: all 52 cards face-up in Tableau (descending per suit), empty Stock & Waste
  state.tableau = [[], [], [], [], [], [], []];
  SUITS.forEach((suit, idx) => {
    for (let rank = 13; rank >= 1; rank -= 1) {
      state.tableau[idx].push(card(suit, rank, true));
    }
  });

  assert.equal(canAutoComplete(state), true);

  let steps = 0;
  while (state.status === 'playing') {
    const next = getNextAutoCompleteMove(state);
    assert.ok(next, 'Expected an auto-complete move');
    const res = sendToFoundation(state, { zone: 'tableau', col: next.col, index: next.index });
    assert.equal(res.ok, true);
    steps += 1;
  }

  assert.equal(steps, 52);
  assert.equal(state.status, 'won');
  assert.equal(getFoundationTotal(state), 52);
}

function testRestartPreservesDeal() {
  const state = createGame({ drawMode: 3 });
  const initialTop = state.tableau[0][0].id;
  drawOrRecycle(state);
  const restarted = restartGame(state);
  assert.equal(restarted.drawMode, 3);
  assert.equal(restarted.tableau[0][0].id, initialTop);
  assert.equal(restarted.stock.length, 24);
  assert.equal(restarted.waste.length, 0);
}

function testSingleTapAutoMoveTarget() {
  const state = createGame({ drawMode: 1 });
  state.tableau = [
    [card('spades', 10, false), card('hearts', 7, true), card('clubs', 6, true)],
    [card('spades', 8, true)],
    [card('hearts', 1, true)],
    [card('diamonds', 13, true)],
    [],
    [],
    [],
  ];
  state.waste = [card('clubs', 1, true)];
  state.stock = [];

  // Single card Ace on Tableau -> prefers Foundation
  assert.deepEqual(findAutoMoveTarget(state, { zone: 'tableau', col: 2, index: 0 }), {
    zone: 'foundation',
    suit: 'hearts',
  });

  // Single card Ace on Waste -> prefers Foundation
  assert.deepEqual(findAutoMoveTarget(state, { zone: 'waste' }), {
    zone: 'foundation',
    suit: 'clubs',
  });

  // Multi-card section (H7 + C6) -> moves to S8 on col 1
  assert.deepEqual(findAutoMoveTarget(state, { zone: 'tableau', col: 0, index: 1 }), {
    zone: 'tableau',
    col: 1,
  });

  // Base King on col 3 (index 0) -> skips pointless empty-to-empty hop
  assert.equal(findAutoMoveTarget(state, { zone: 'tableau', col: 3, index: 0 }), null);

  // Buried King on col 3 (index 1) -> moves to empty col 4
  state.tableau[3] = [card('clubs', 9, false), card('diamonds', 13, true)];
  assert.deepEqual(findAutoMoveTarget(state, { zone: 'tableau', col: 3, index: 1 }), {
    zone: 'tableau',
    col: 4,
  });
}

testInitialDeal();
testDraw1AndUnlimitedRecycleOrder();
testDraw3Mode();
testTableauSectionMovesAndFlip();
testDoubleTapToFoundationAndUndo();
testAutoCompleteConditionsAndWin();
testRestartPreservesDeal();
testSingleTapAutoMoveTarget();

console.log('All Solitaire engine tests passed!');
