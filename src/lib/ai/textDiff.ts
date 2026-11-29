export interface DiffSegment {
  text: string;
  kind: "same" | "removed" | "added";
}

/** Seuil : au-delà, diff par lignes puis par mots sur les lignes modifiées. */
const LINE_DIFF_TOKEN_THRESHOLD = 6_000;

/** Diff mot à mot (Myers) pour surligner les zones problématiques. */
export function diffWords(original: string, proposed: string): DiffSegment[] {
  if (original === proposed) {
    return original ? [{ kind: "same", text: original }] : [];
  }
  const a = tokenize(original);
  const b = tokenize(proposed);
  if (a.length + b.length > LINE_DIFF_TOKEN_THRESHOLD) {
    return diffWordsByLines(original, proposed);
  }
  const ops = myersDiffOps(a, b);
  return opsToSegments(ops, a, b);
}

export function hasMeaningfulDiff(original: string, proposed: string): boolean {
  if (original === proposed) return false;
  const a = tokenize(original);
  const b = tokenize(proposed);
  if (a.length !== b.length) return true;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return true;
  }
  return false;
}

function tokenize(text: string): string[] {
  return text.match(/\s+|[^\s]+/g) ?? [];
}

function tokensExactMatch(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

type DiffOp =
  | { type: "same"; i: number; j: number }
  | { type: "del"; i: number }
  | { type: "ins"; j: number };

function myersDiffOps(a: string[], b: string[]): DiffOp[] {
  const n = a.length;
  const m = b.length;
  if (n === 0 && m === 0) return [];
  if (tokensExactMatch(a, b)) {
    return a.map((_, i) => ({ type: "same" as const, i, j: i }));
  }

  const max = n + m;
  const offset = max;
  const trace: Int32Array[] = [];
  let v = new Int32Array(2 * max + 1);
  v.fill(-1);
  v[offset + 1] = 0;

  let finishD = -1;
  for (let d = 0; d <= max; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x: number;
      if (k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])) {
        x = v[offset + k + 1];
      } else {
        x = v[offset + k - 1] + 1;
      }
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) {
        finishD = d;
        break;
      }
    }
    if (finishD >= 0) break;
  }

  if (finishD < 0) {
    finishD = max;
  }

  let x = n;
  let y = m;
  const rev: DiffOp[] = [];

  for (let d = finishD; d >= 0; d--) {
    const vd = trace[d] ?? v;
    const k = x - y;
    let prevK: number;
    if (k === -d || (k !== d && vd[offset + k - 1] < vd[offset + k + 1])) {
      prevK = k + 1;
    } else {
      prevK = k - 1;
    }
    const prevX = vd[offset + prevK];
    const prevY = prevX - prevK;

    while (x > prevX && y > prevY) {
      x--;
      y--;
      rev.push({ type: "same", i: x, j: y });
    }
    if (d > 0) {
      if (x > prevX) {
        x--;
        rev.push({ type: "del", i: x });
      } else if (y > prevY) {
        y--;
        rev.push({ type: "ins", j: y });
      }
    }
    x = prevX;
    y = prevY;
  }

  rev.reverse();
  return rev;
}

function opsToSegments(ops: DiffOp[], a: string[], b: string[]): DiffSegment[] {
  const segments: DiffSegment[] = [];
  for (const op of ops) {
    if (op.type === "same") {
      pushSeg(segments, "same", a[op.i]);
    } else if (op.type === "del") {
      pushSeg(segments, "removed", a[op.i]);
    } else {
      pushSeg(segments, "added", b[op.j]);
    }
  }
  return mergeAdjacent(segments);
}

function diffWordsByLines(original: string, proposed: string): DiffSegment[] {
  const oLines = original.split("\n");
  const pLines = proposed.split("\n");
  const lineOps = myersDiffOps(oLines, pLines);
  const segments: DiffSegment[] = [];
  let first = true;

  for (let t = 0; t < lineOps.length; t++) {
    const op = lineOps[t];
    if (op.type === "same") {
      const line = oLines[op.i];
      if (!first) pushSeg(segments, "same", "\n");
      pushSeg(segments, "same", line);
      first = false;
    } else if (op.type === "del") {
      const next = lineOps[t + 1];
      if (next?.type === "ins") {
        if (!first) pushSeg(segments, "same", "\n");
        const inner = diffWordsInner(oLines[op.i], pLines[next.j]);
        for (const seg of inner) {
          pushSeg(segments, seg.kind, seg.text);
        }
        t++;
        first = false;
      } else {
        if (!first) pushSeg(segments, "same", "\n");
        pushSeg(segments, "removed", oLines[op.i]);
        first = false;
      }
    } else {
      if (!first) pushSeg(segments, "same", "\n");
      pushSeg(segments, "added", pLines[op.j]);
      first = false;
    }
  }

  return mergeAdjacent(segments);
}

/** Diff mot à mot sans seuil (usage interne). */
function diffWordsInner(original: string, proposed: string): DiffSegment[] {
  if (original === proposed) {
    return original ? [{ kind: "same", text: original }] : [];
  }
  const a = tokenize(original);
  const b = tokenize(proposed);
  const ops = myersDiffOps(a, b);
  return opsToSegments(ops, a, b);
}

function pushSeg(segments: DiffSegment[], kind: DiffSegment["kind"], text: string) {
  const last = segments[segments.length - 1];
  if (last && last.kind === kind) {
    last.text += text;
  } else {
    segments.push({ kind, text });
  }
}

function mergeAdjacent(segments: DiffSegment[]): DiffSegment[] {
  return segments;
}