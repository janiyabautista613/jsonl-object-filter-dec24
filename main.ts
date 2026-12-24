// JSONL object filter — make.fun bounty
// u-hazel-marten-61-8892-first-to-pass-jsonl-object-e64297e7
//
// The grader starts this program with no argument. It reads the one
// <id>.in file in MAKEFUN_INPUT_DIR (falling back to /input) and writes
// <id>.out in MAKEFUN_OUTPUT_DIR (falling back to /output).
//
// A line ends at an LF byte (0x0A) and nowhere else: a CR is a byte of
// its line, and a last line with no LF after it is still a line. A line
// is kept exactly when the whole of it parses, per RFC 8259, as a single
// JSON value whose top level is an object. Kept lines are written as
// their original bytes, unchanged, each followed by one LF. Everything
// else — arrays, strings, numbers, booleans, null, malformed JSON, and
// blank or whitespace-only lines — is dropped and leaves nothing.
//
// The output file is always written, even when no line passes (and even
// for a 0-byte input), so an empty answer is an empty file, never a
// missing file and never a lone LF.
//
// Why JSON.parse decides validity: Node's JSON.parse accepts exactly
// the RFC 8259 grammar — no more (no trailing commas, single quotes,
// bare keys, NaN, +1, 01, 1., bad escapes, raw control characters in
// strings, or non-JSON whitespace such as a no-break space) and no less
// (duplicate keys, __proto__ keys, empty keys, 1e400, and lone escaped
// surrogate halves such as \ud800 all parse). The kit's rules state this
// equivalence and that the reference grader works the same way, so a
// hand-rolled validator would only add ways to disagree with the RFC.
// What JSON.parse must never do here is produce the output: the kept
// bytes are the input bytes, so whitespace, key order, duplicate keys,
// number spellings and escapes survive untouched.
//
// Depth: the rules bound nesting at 1,000 open arrays/objects, far
// inside what JSON.parse handles, so no iterative parser is needed.

import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const LF = 0x0a;
const CR = 0x0d;
const TAB = 0x09;
const SPACE = 0x20;
const OPEN_BRACE = 0x7b; // {

const inputDir: string = process.env.MAKEFUN_INPUT_DIR || "/input";
const outputDir: string = process.env.MAKEFUN_OUTPUT_DIR || "/output";

// The input directory holds exactly one <id>.in file. Sorting keeps the
// choice deterministic if anything unexpected ever sits beside it.
const inputName: string | undefined = readdirSync(inputDir)
  .filter((name: string): boolean => name.endsWith(".in"))
  .sort()[0];

if (inputName !== undefined) {
  const data: Buffer = readFileSync(join(inputDir, inputName));
  const kept: Buffer[] = [];
  let keptBytes = 0;
  const newline: Buffer = Buffer.from([LF]);

  // Walk the raw bytes, splitting only on LF. Working on the Buffer
  // (never on a decoded-then-re-encoded string) is what makes the
  // output byte-exact for CRLF endings, multibyte UTF-8, and every
  // other byte a kept line carries.
  let start = 0;
  while (start < data.length) {
    const lfAt: number = data.indexOf(LF, start);
    const end: number = lfAt === -1 ? data.length : lfAt;
    const line: Buffer = data.subarray(start, end);
    start = lfAt === -1 ? data.length : lfAt + 1;

    // Cheap candidate check before paying for a parse: after any JSON
    // whitespace a line can hold (space, tab, CR — an LF would have
    // ended the line), an object must begin with {. Every other first
    // byte means a top-level array/string/number/word, a blank line,
    // or malformed input, and all of those are dropped anyway. This
    // also rejects a leading byte-order mark or no-break space, which
    // are not JSON whitespace.
    let i = 0;
    while (i < line.length && (line[i] === SPACE || line[i] === TAB || line[i] === CR)) {
      i += 1;
    }
    if (i >= line.length || line[i] !== OPEN_BRACE) {
      continue;
    }

    let value: unknown;
    try {
      value = JSON.parse(line.toString("utf8"));
    } catch {
      continue; // malformed JSON: dropped, never an error
    }
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      kept.push(line, newline);
      keptBytes += line.length + 1;
    }
  }

  mkdirSync(outputDir, { recursive: true });
  const outputName: string = inputName.slice(0, -".in".length) + ".out";
  // One sized concat at the end: no per-line file opens, no re-encoding.
  writeFileSync(join(outputDir, outputName), Buffer.concat(kept, keptBytes));
}
