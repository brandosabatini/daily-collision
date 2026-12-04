/*
 * Daily Collision: tests for the puzzle engine.
 * Copyright (C) 2026 Brando Marzio Sabatini. Licensed under GPL-3.0-or-later.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EPOCH,
  addDays,
  checkAttempt,
  configFor,
  findCandidates,
  generatePuzzle,
  mod,
  nextRank,
  puzzleNumber,
  rankFor,
  solve,
  trackHits,
  trackKey,
  trackThrough,
  tracksConflict,
} from './puzzle.ts';

const YEAR = Array.from({ length: 366 }, (_, i) => addDays(EPOCH, i));

test('puzzle numbers count from the epoch', () => {
  assert.equal(puzzleNumber(EPOCH), 1);
  assert.equal(puzzleNumber('2026-12-08'), 8);
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

test('the same date always gives the same event', () => {
  const a = generatePuzzle('2026-12-08', 'fresh-a');
  const b = generatePuzzle('2026-12-08', 'fresh-b');
  const c = generatePuzzle('2026-12-08', 'fresh-a');
  assert.deepEqual(a, c);
  assert.notDeepEqual(
    a.puzzle.hits,
    b.puzzle.hits,
    'a different salt gives a different event'
  );
});

test('a full year of events: every event has exactly one answer', () => {
  for (const date of YEAR) {
    const { puzzle, solution, ghosts } = generatePuzzle(date);
    const cfg = configFor(date);
    assert.equal(solution.length, puzzle.nTracks, date);
    const cands = findCandidates(
      puzzle.hits,
      puzzle.layers,
      puzzle.sectors,
      puzzle.kmax
    );
    const res = solve(cands, puzzle.nTracks, puzzle.layers, puzzle.sectors, 3);
    assert.equal(res.count, 1, `${date} must have a unique answer`);
    const found = new Set(res.first!.map(trackKey));
    for (const p of solution)
      assert.ok(
        found.has(trackKey(p.track)),
        `${date} solver agrees with the generator`
      );
    assert.ok(
      ghosts.length >= cfg.minGhosts && ghosts.length <= cfg.maxGhosts,
      `${date} ghost count in range`
    );
  }
});

test('real tracks never share a hit, and every hit is on the board', () => {
  for (const date of YEAR.slice(0, 60)) {
    const { puzzle, solution } = generatePuzzle(date);
    const hits = new Set(puzzle.hits.map((h) => `${h.l}:${h.s}`));
    for (let i = 0; i < solution.length; i++) {
      for (const h of trackHits(
        solution[i]!.track,
        puzzle.layers,
        puzzle.sectors
      ))
        assert.ok(hits.has(`${h.l}:${h.s}`));
      for (let j = i + 1; j < solution.length; j++) {
        assert.equal(
          tracksConflict(
            solution[i]!.track,
            solution[j]!.track,
            puzzle.layers,
            puzzle.sectors
          ),
          false
        );
      }
    }
  }
});

test('every ghost crosses at least two real tracks', () => {
  for (const date of YEAR.slice(0, 60)) {
    const { puzzle, solution, ghosts } = generatePuzzle(date);
    for (const g of ghosts) {
      const touched = solution.filter((p) =>
        tracksConflict(p.track, g, puzzle.layers, puzzle.sectors)
      ).length;
      assert.ok(
        touched >= 2,
        `${date}: ghost ${trackKey(g)} touches ${touched} real tracks`
      );
    }
  }
});

test('golden muon pairs carry opposite charges', () => {
  for (const date of YEAR) {
    const { solution } = generatePuzzle(date);
    const golden = solution.filter((p) => p.golden);
    if (golden.length >= 2) {
      const plus = golden.filter((p) => p.charge === '+').length;
      assert.equal(plus * 2, golden.length, `${date}: balanced charges`);
    }
  }
});

test('difficulty follows the week: Monday gentle, Sunday hardest', () => {
  assert.equal(configFor('2026-12-07').theme, 'Minimum bias');
  assert.equal(configFor('2026-12-06').theme, 'Higgs Sunday');
  assert.ok(configFor('2026-12-06').nTracks > configFor('2026-12-07').nTracks);
});

test('checkAttempt: a full answer is complete, a partial one is not', () => {
  const gen = generatePuzzle('2026-12-09');
  const answer = gen.solution.map((p) => p.track);
  const full = checkAttempt(gen, answer);
  assert.ok(full.ok && full.allReal && full.complete);

  const part = checkAttempt(gen, answer.slice(0, 2));
  assert.ok(part.ok && part.allReal && !part.complete);

  const rest = checkAttempt(gen, answer.slice(2), answer.slice(0, 2));
  assert.ok(
    rest.ok && rest.allReal && rest.complete,
    'found tracks count toward completion'
  );
});

test('checkAttempt flags every ghost, alone or mixed with real tracks', () => {
  for (const date of YEAR.slice(0, 30)) {
    const gen = generatePuzzle(date);
    for (const g of gen.ghosts) {
      const alone = checkAttempt(gen, [g]);
      assert.ok(
        alone.ok && !alone.allReal && !alone.complete,
        `${date} ghost alone`
      );
      const friend = gen.solution
        .map((p) => p.track)
        .find((t) => !tracksConflict(t, g, 5, gen.puzzle.sectors));
      if (friend) {
        const mixed = checkAttempt(gen, [friend, g]);
        assert.ok(mixed.ok && !mixed.allReal);
        assert.deepEqual(
          mixed.verdicts.map((v) => v.real),
          [true, false]
        );
      }
    }
  }
});

test('no full set of tracks can include a ghost', () => {
  // This is what makes the puzzle fair: draft every track before checking
  // and you can never be wrong.
  for (const date of YEAR.slice(0, 60)) {
    const { puzzle, solution } = generatePuzzle(date);
    const cands = findCandidates(
      puzzle.hits,
      puzzle.layers,
      puzzle.sectors,
      puzzle.kmax
    );
    const { first } = solve(
      cands,
      puzzle.nTracks,
      puzzle.layers,
      puzzle.sectors,
      1
    );
    assert.deepEqual(
      new Set(first!.map(trackKey)),
      new Set(solution.map((p) => trackKey(p.track)))
    );
  }
});

test('checkAttempt rejects bad input', () => {
  const gen = generatePuzzle('2026-12-09');
  const answer = gen.solution.map((p) => p.track);
  assert.equal(checkAttempt(gen, 'nope').ok, false);
  assert.equal(checkAttempt(gen, []).ok, false, 'nothing drafted');
  assert.equal(
    checkAttempt(gen, [...answer, answer[0]]).ok,
    false,
    'too many tracks'
  );
  assert.equal(
    checkAttempt(gen, [answer[1], answer[1]]).ok,
    false,
    'shared hits'
  );
  assert.equal(
    checkAttempt(gen, [answer[1]], [answer[1]]).ok,
    false,
    'clashes with a found track'
  );
  assert.equal(checkAttempt(gen, [{ a: 0, k: 9 }]).ok, false, 'too bent');
  assert.equal(checkAttempt(gen, [{ a: 'x', k: 0 }]).ok, false, 'not numbers');
  const empty = Array.from({ length: gen.puzzle.sectors }, (_, a) => ({
    a,
    k: 0,
  })).find(
    (t) =>
      !findCandidates(gen.puzzle.hits, 5, gen.puzzle.sectors, 2).some(
        (c) => trackKey(c) === trackKey(t)
      )
  )!;
  assert.equal(checkAttempt(gen, [empty]).ok, false, 'not on hits');
});

test('trackThrough finds the one track through two hits', () => {
  assert.deepEqual(trackThrough({ l: 0, s: 3 }, { l: 4, s: 11 }, 24, 2), {
    a: 3,
    k: 2,
  });
  assert.deepEqual(trackThrough({ l: 4, s: 23 }, { l: 0, s: 3 }, 24, 2), {
    a: 3,
    k: -1,
  });
  assert.deepEqual(trackThrough({ l: 1, s: 0 }, { l: 3, s: 22 }, 24, 2), {
    a: 1,
    k: -1,
  });
  assert.equal(
    trackThrough({ l: 0, s: 0 }, { l: 2, s: 1 }, 24, 2),
    null,
    'not a whole step'
  );
  assert.equal(
    trackThrough({ l: 0, s: 0 }, { l: 1, s: 5 }, 24, 2),
    null,
    'too bent'
  );
  assert.equal(
    trackThrough({ l: 1, s: 0 }, { l: 1, s: 5 }, 24, 2),
    null,
    'same layer'
  );
  assert.equal(mod(-1, 24), 23);
});

test('flair ranks climb with solved events', () => {
  assert.equal(rankFor(0), 'Summer Student');
  assert.equal(rankFor(7), 'Shifter');
  assert.equal(rankFor(1000), 'Spokesperson');
  assert.deepEqual(nextRank(5), { title: 'Shifter', at: 7 });
  assert.equal(nextRank(60), null);
});
