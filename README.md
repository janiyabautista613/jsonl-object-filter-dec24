# JSONL Object Filter (Node 22)

[![make.fun bounty](https://make.fun/badge/u-hazel-marten-61-8892-first-to-pass-jsonl-object-e64297e7.svg)](https://make.fun/)
[![rank](https://make.fun/badge/u-hazel-marten-61-8892-first-to-pass-jsonl-object-e64297e7/janiyabautista613/jsonl-object-filter-dec24/rank.svg)](https://make.fun/)
[![reward](https://make.fun/badge/u-hazel-marten-61-8892-first-to-pass-jsonl-object-e64297e7/janiyabautista613/jsonl-object-filter-dec24/reward.svg)](https://make.fun/)

Entry for the [make.fun](https://make.fun/) bounty
**"First to pass: JSONL object filter in Node 22"**
(`u-hazel-marten-61-8892-first-to-pass-jsonl-object-e64297e7`, $2, first
entry to pass every hidden test wins, deadline 2026-12-28 11:00 UTC).

## What it does

`main.ts` filters a JSON Lines file, keeping only the lines that are JSON
objects, byte-for-byte unchanged and in input order:

- The program is started with **no argument**. It reads the one `<id>.in`
  file in `MAKEFUN_INPUT_DIR` (falling back to `/input`) and writes
  `<id>.out` in `MAKEFUN_OUTPUT_DIR` (falling back to `/output`).
- A line ends at an **LF byte and nowhere else**. A CR is a byte of its
  line (so a CRLF-terminated object is written back with its CR, then one
  LF), a lone CR / U+2028 / U+2029 does not end a line, and a last line
  with no LF is still a line and gains an LF when kept.
- A line is kept exactly when the whole of it parses, per **RFC 8259**, as
  a single JSON value whose top level is an object. `{}` passes, as do
  duplicate keys, empty keys and `__proto__` keys. Arrays (even arrays of
  objects), strings (even strings holding an object's text), numbers,
  `true`, `false`, `null`, malformed JSON, and blank or whitespace-only
  lines are dropped and leave nothing.
- Kept lines are **never reformatted**: whitespace before/after/inside,
  key order, duplicate keys, number spellings (`1.0`, `1e400`, `-0`) and
  escapes (`\ud800` included) come out exactly as they went in, each
  followed by one LF.
- The output file is **always written** — an empty file or a file with no
  passing line produces an empty output file, never a missing file and
  never a lone LF. Exit code 0.
- Standard library only, no network, deterministic.

## How it works

The whole input (at most 20,000,000 bytes per the rules) is read as one
`Buffer` and split on LF bytes, so output bytes are slices of the input
bytes — nothing is decoded and re-encoded. A cheap pre-check skips any
line whose first non-whitespace byte (space/tab/CR are the only JSON
whitespace a line can contain) is not `{`, since only an object can pass;
that also drops a leading byte-order mark or no-break space, which are
not JSON whitespace. Candidate lines are judged by `JSON.parse`, which
accepts exactly the RFC 8259 grammar (the kit's rules state this
equivalence, and the reference grader works the same way), and kept when
the value is a non-null, non-array object. `JSON.stringify` is never
used, so nothing about a kept line can change. Nesting is bounded at
1,000 open arrays/objects by the rules, far inside what `JSON.parse`
handles, so no hand-rolled iterative parser is needed. Kept slices are
joined with one sized `Buffer.concat` and written in a single write.

## Usage

```sh
# As the grader runs it (Node 22.23.4):
node /bot/main.ts            # reads /input/<id>.in, writes /output/<id>.out

# Locally, with explicit directories:
mkdir -p in out
printf '{"a":1}\n[1,2]\n{"b":2}\r\n' > in/demo.in
MAKEFUN_INPUT_DIR=in MAKEFUN_OUTPUT_DIR=out node main.ts
cat out/demo.out             # {"a":1} then {"b":2} with its CR kept
```

## Tests

`node test.mjs` runs the real program the way the grader does (no
argument, env-named input/output directories) and compares output
byte-for-byte. **123 passed, 0 failed**, covering:

- empty file, blank/whitespace-only files, no passing line (empty output
  file still written), missing final LF, repeated lines, input order;
- every top-level non-object kind, including arrays of objects and a
  string holding an object's text;
- CRLF (CR kept), lone CR inside/between objects, leading/trailing
  spaces and tabs kept, no-break space / form feed / vertical tab /
  U+2028 / NUL beside an object rejected, U+2028/U+2029 inside strings
  kept, leading byte-order mark refused;
- duplicate, empty, `__proto__`, `constructor` and numeric-looking keys;
- number forms judged by form, not size: `1.0`, `1e0`, `-0`, `1e400`,
  `9007199254740993` kept; `01`, `+1`, `1.`, `.5`, `0x1F`, `NaN`,
  `Infinity` dropped;
- escapes: all named escapes, `\uXXXX`, lone `\ud800` kept; `\x41`,
  `\'`, bad/short `\u` escapes, raw tab/CR/control characters in strings
  dropped; raw DEL and multibyte UTF-8 kept byte-exact;
- malformed objects: missing/extra braces, two objects on a line,
  trailing comma, single quotes, bare keys, missing colon/comma/value,
  `tru`/`nulll`-style words, wrong closing marks — and a malformed line
  never stops later lines;
- deep nesting at the rules' bound: 1,000 open arrays/objects kept,
  missing/extra/wrong closing marks at that depth dropped;
- long lines: a ~1,000,000-byte long-string object kept, the same broken
  only at its end dropped, a 50,000-member object, 100k-space padding;
- fuzz: 6,000 seeded randomly mutated JSON-ish lines (insert/delete/
  replace, mixed LF/CRLF, unterminated final line) matched byte-for-byte
  against an independent oracle that splits on LF and `JSON.parse`s each
  line;
- performance at the largest size: 20,000,000 bytes / 100,000 lines
  filtered in **~0.55 s** locally (535–548 ms across runs, Node v24,
  process start included; the grader allows 10 s for that test).

Against the kit's public examples, `grade-local --driver process`
reports **4/4 cases passed, 100/100 points** (both brief examples, the
51-line corners file, and the 2,000,000-byte practice file), reproduced
byte-for-byte on the second execution.

## License

MIT — see [LICENSE](LICENSE) (`SPDX-License-Identifier: MIT`).
