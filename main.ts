// Nonogram solver: exact line deduction by dynamic programming, constraint
// propagation across rows and columns, and depth-first search over the cells
// line deduction leaves open. The search budget is counted in nodes, never in
// wall-clock time, so two runs on the same set write identical bytes.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = -1;
const EMPTY = 0;
const FILLED = 1;

type Puzzle = {
  width: number;
  height: number;
  rowClues: number[][];
  colClues: number[][];
};

function parsePuzzle(text: string): Puzzle {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0]!.trim().split(/\s+/).map(Number);
  const clue = (line: string): number[] => {
    const t = line.trim();
    return t === '0' || t === '' ? [] : t.split(/\s+/).map(Number);
  };
  return {
    width: width!,
    height: height!,
    rowClues: lines.slice(1, 1 + height!).map(clue),
    colClues: lines.slice(1 + height!, 1 + height! + width!).map(clue),
  };
}

// Exact line solver. Given a line of cells (UNKNOWN/EMPTY/FILLED) and its
// block clue, decide for every unknown cell whether some completion of the
// line fills it and whether some completion leaves it empty. A cell with only
// one possibility is forced; a cell with none means the line is contradictory.
//
// Boundary DP: B[j][i] says the first j blocks fit in the cells before i with
// cell i-1 empty (or i = 0), so block j may start at or after i; Bwd[j][i]
// says blocks j..end fit from boundary i onward. A cell can be empty when a
// forward and a backward boundary meet around it, and can be filled when some
// block placement covering it joins a forward boundary to a backward one.
class LineSolver {
  private fwd: Int32Array;
  private bwd: Int32Array;
  private gen = 0;
  private stride: number;
  private emptyPref: Int32Array;
  private filledPref: Int32Array;
  private fillDiff: Int32Array;
  private fits: Int32Array;

  constructor(maxN: number, maxK: number) {
    this.stride = maxN + 1;
    const size = (maxK + 2) * this.stride;
    this.fwd = new Int32Array(size);
    this.bwd = new Int32Array(size);
    this.emptyPref = new Int32Array(maxN + 1);
    this.filledPref = new Int32Array(maxN + 1);
    this.fillDiff = new Int32Array(maxN + 2);
    this.fits = new Int32Array(size);
  }

  // Returns false on contradiction. On success, `forced` holds UNKNOWN for
  // cells that stay open and EMPTY/FILLED for cells this line decides.
  solve(cells: Int8Array, clue: number[], forced: Int8Array): boolean {
    const n = cells.length;
    const k = clue.length;
    if (++this.gen > 1000000000) {
      this.fwd.fill(0);
      this.bwd.fill(0);
      this.gen = 1;
    }
    const gen = this.gen;
    const { fwd, bwd, stride, emptyPref, filledPref, fillDiff, fits } = this;
    emptyPref[0] = 0;
    filledPref[0] = 0;
    for (let i = 0; i < n; i++) {
      emptyPref[i + 1] = emptyPref[i]! + (cells[i] === EMPTY ? 1 : 0);
      filledPref[i + 1] = filledPref[i]! + (cells[i] === FILLED ? 1 : 0);
    }
    const blockFits = (j: number, s: number): boolean => {
      const b = clue[j]!;
      return s + b <= n
        && emptyPref[s + b]! - emptyPref[s]! === 0
        && (s + b === n || cells[s + b] !== FILLED);
    };
    for (let j = 0; j < k; j++) {
      for (let s = 0; s + clue[j]! <= n; s++) {
        if (blockFits(j, s)) fits[j * stride + s] = gen;
      }
    }
    const fitsAt = (j: number, s: number): boolean => fits[j * stride + s] === gen;
    // Backward boundaries.
    for (let i = 0; i <= n; i++) {
      if (filledPref[n]! - filledPref[i]! === 0) bwd[k * stride + i] = gen;
    }
    for (let j = k - 1; j >= 0; j--) {
      const b = clue[j]!;
      for (let i = n; i >= 0; i--) {
        let ok = false;
        if (i < n && cells[i] !== FILLED && bwd[j * stride + i + 1] === gen) ok = true;
        if (!ok && fitsAt(j, i) && (i + b === n ? j + 1 === k : bwd[(j + 1) * stride + i + b + 1] === gen)) ok = true;
        if (ok) bwd[j * stride + i] = gen;
      }
    }
    if (bwd[0] !== gen) return false;
    // Forward boundaries; placements joining a forward boundary to a
    // backward one mark the cells they cover as fillable.
    fillDiff.fill(0, 0, n + 1);
    fwd[0] = gen;
    for (let i = 0; i <= n; i++) {
      for (let j = 0; j <= k; j++) {
        if (fwd[j * stride + i] !== gen) continue;
        if (i < n && cells[i] !== FILLED) fwd[j * stride + i + 1] = gen;
        if (j < k && fitsAt(j, i)) {
          const b = clue[j]!;
          if (i + b === n) {
            fwd[(j + 1) * stride + n] = gen;
            if (j + 1 === k) { fillDiff[i]!++; fillDiff[n]!--; }
          } else {
            fwd[(j + 1) * stride + i + b + 1] = gen;
            if (bwd[(j + 1) * stride + i + b + 1] === gen) {
              fillDiff[i]!++;
              fillDiff[i + b]!--;
            }
          }
        }
      }
    }
    let cover = 0;
    for (let i = 0; i < n; i++) {
      cover += fillDiff[i]!;
      forced[i] = UNKNOWN;
      if (cells[i] !== UNKNOWN) continue;
      const canFill = cover > 0;
      let canEmpty = false;
      for (let j = 0; j <= k && !canEmpty; j++) {
        // An empty step from boundary i, or the mandatory separator cell
        // right after block j-1 ends at i.
        if (fwd[j * stride + i] === gen && bwd[j * stride + i + 1] === gen) canEmpty = true;
        else if (j > 0) {
          const s = i - clue[j - 1]!;
          if (s >= 0 && fwd[(j - 1) * stride + s] === gen && fitsAt(j - 1, s)
            && bwd[j * stride + i + 1] === gen) canEmpty = true;
        }
      }
      if (!canEmpty && !canFill) return false;
      if (canFill && !canEmpty) forced[i] = FILLED;
      else if (canEmpty && !canFill) forced[i] = EMPTY;
    }
    return true;
  }
}

class Solver {
  private p: Puzzle;
  private line: LineSolver;
  private lineCells: Int8Array;
  private forced: Int8Array;
  nodes = 0;
  nodeBudget: number;

  constructor(p: Puzzle, nodeBudget: number) {
    this.p = p;
    this.nodeBudget = nodeBudget;
    const maxK = Math.max(1, ...[...p.rowClues, ...p.colClues].map((c) => c.length));
    this.line = new LineSolver(Math.max(p.width, p.height), maxK);
    this.lineCells = new Int8Array(Math.max(p.width, p.height));
    this.forced = new Int8Array(Math.max(p.width, p.height));
  }

  // Propagate line deductions to a fixed point. `dirtyRows`/`dirtyCols` seed
  // the queue (null seeds everything). Returns false on contradiction.
  propagate(grid: Int8Array, dirtyRows: number[] | null, dirtyCols: number[] | null): boolean {
    const { width: w, height: h } = this.p;
    const rowQueue: number[] = dirtyRows ? [...dirtyRows] : Array.from({ length: h }, (_, i) => i);
    const colQueue: number[] = dirtyCols ? [...dirtyCols] : Array.from({ length: w }, (_, i) => i);
    const inRow = new Uint8Array(h);
    const inCol = new Uint8Array(w);
    for (const y of rowQueue) inRow[y] = 1;
    for (const x of colQueue) inCol[x] = 1;
    let ri = 0;
    let ci = 0;
    while (ri < rowQueue.length || ci < colQueue.length) {
      while (ri < rowQueue.length) {
        const y = rowQueue[ri++]!;
        inRow[y] = 0;
        for (let x = 0; x < w; x++) this.lineCells[x] = grid[y * w + x]!;
        if (!this.line.solve(this.lineCells.subarray(0, w), this.p.rowClues[y]!, this.forced)) return false;
        for (let x = 0; x < w; x++) {
          const f = this.forced[x]!;
          if (f !== UNKNOWN && grid[y * w + x] === UNKNOWN) {
            grid[y * w + x] = f;
            if (!inCol[x]) { inCol[x] = 1; colQueue.push(x); }
          }
        }
      }
      while (ci < colQueue.length) {
        const x = colQueue[ci++]!;
        inCol[x] = 0;
        for (let y = 0; y < h; y++) this.lineCells[y] = grid[y * w + x]!;
        if (!this.line.solve(this.lineCells.subarray(0, h), this.p.colClues[x]!, this.forced)) return false;
        for (let y = 0; y < h; y++) {
          const f = this.forced[y]!;
          if (f !== UNKNOWN && grid[y * w + x] === UNKNOWN) {
            grid[y * w + x] = f;
            if (!inRow[y]) { inRow[y] = 1; rowQueue.push(y); }
          }
        }
      }
    }
    return true;
  }

  private unknownCounts(grid: Int8Array): { rows: number[]; cols: number[]; total: number } {
    const { width: w, height: h } = this.p;
    const rows = new Array<number>(h).fill(0);
    const cols = new Array<number>(w).fill(0);
    let total = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (grid[y * w + x] === UNKNOWN) {
          rows[y]!++;
          cols[x]!++;
          total++;
        }
      }
    }
    return { rows, cols, total };
  }

  // Pick the unknown cell whose row and column are together most constrained.
  private branchCell(grid: Int8Array): number {
    const { width: w, height: h } = this.p;
    const { rows, cols } = this.unknownCounts(grid);
    let best = -1;
    let bestScore = Infinity;
    for (let y = 0; y < h; y++) {
      if (rows[y] === 0) continue;
      for (let x = 0; x < w; x++) {
        if (grid[y * w + x] !== UNKNOWN) continue;
        const score = rows[y]! * cols[x]!;
        if (score < bestScore) {
          bestScore = score;
          best = y * w + x;
        }
      }
    }
    return best;
  }

  // Depth-first search. `grid` is already propagated. Returns a solved grid
  // or null when this branch (or the node budget) is exhausted.
  search(grid: Int8Array): Int8Array | null {
    if (++this.nodes > this.nodeBudget) return null;
    const cell = this.branchCell(grid);
    if (cell === -1) return grid;
    const { width: w } = this.p;
    const x = cell % w;
    const y = Math.floor(cell / w);
    // Try the value the clues lean toward first: compare how many filled
    // cells the row and column still need against their unknown cells.
    let need = 0;
    let open = 0;
    for (const clue of [this.p.rowClues[y]!, this.p.colClues[x]!]) {
      need += clue.reduce((a, b) => a + b, 0);
    }
    for (let i = 0; i < w; i++) {
      const v = grid[y * w + i]!;
      if (v === FILLED) need--;
      else if (v === UNKNOWN) open++;
    }
    for (let i = 0; i < this.p.height; i++) {
      const v = grid[i * w + x]!;
      if (v === FILLED) need--;
      else if (v === UNKNOWN) open++;
    }
    const first = need * 2 >= open ? FILLED : EMPTY;
    for (const value of [first, first === FILLED ? EMPTY : FILLED]) {
      const next = Int8Array.from(grid);
      next[cell] = value;
      if (this.propagate(next, [y], [x])) {
        const solved = this.search(next);
        if (solved) return solved;
      }
      if (this.nodes > this.nodeBudget) return null;
    }
    return null;
  }

  solve(): Int8Array {
    const grid = new Int8Array(this.p.width * this.p.height).fill(UNKNOWN);
    if (!this.propagate(grid, null, null)) return grid;
    return this.search(grid) ?? grid;
  }
}

function render(p: Puzzle, grid: Int8Array): string {
  const rows: string[] = [];
  for (let y = 0; y < p.height; y++) {
    let row = '';
    for (let x = 0; x < p.width; x++) {
      row += grid[y * p.width + x] === FILLED ? '#' : '.';
    }
    rows.push(row);
  }
  return rows.join('\n') + '\n';
}

const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const ids = readdirSync(inputDir).sort();
const puzzles = ids.map((id) => parsePuzzle(readFileSync(join(inputDir, id, 'puzzle.txt'), 'utf8')));
// Deterministic node budgets by puzzle area: the small puzzles solve in a
// handful of nodes, the middle tier gets the largest share, and the large
// tier is capped so the whole set stays well inside the wall budget even
// when every search exhausts its budget.
function budgetFor(p: Puzzle): number {
  const area = p.width * p.height;
  if (area <= 900) return 2500;
  if (area <= 2600) return 11000;
  return 3000;
}
ids.forEach((id, i) => {
  const p = puzzles[i]!;
  const solver = new Solver(p, budgetFor(p));
  const grid = solver.solve();
  mkdirSync(join(outputDir, id), { recursive: true });
  writeFileSync(join(outputDir, id, 'solution.txt'), render(p, grid));
});
