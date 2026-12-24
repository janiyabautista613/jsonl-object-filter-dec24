// Tests for main.ts — run with: node test.mjs
//
// Every case runs the real program the way the grader does: no argument,
// MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR pointing at fresh directories,
// one <id>.in in, one <id>.out expected out, exit code 0. Comparisons
// are byte-for-byte (Buffer.equals), never string-normalised, so CRLF,
// trailing spaces, multibyte UTF-8 and a missing final LF all count.

import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const mainTs = join(here, "main.ts");

let passed = 0;
let failed = 0;
const failures = [];

function runProgram(inputBytes) {
  const root = mkdtempSync(join(tmpdir(), "jsonl-filter-test-"));
  const inputDir = join(root, "input");
  const outputDir = join(root, "output");
  mkdirSync(inputDir);
  mkdirSync(outputDir);
  writeFileSync(join(inputDir, "case.in"), inputBytes);
  const started = Date.now();
  const result = spawnSync(process.execPath, [mainTs], {
    env: { ...process.env, MAKEFUN_INPUT_DIR: inputDir, MAKEFUN_OUTPUT_DIR: outputDir },
    encoding: "buffer",
    timeout: 30000,
  });
  const elapsedMs = Date.now() - started;
  const outputPath = join(outputDir, "case.out");
  const output = existsSync(outputPath) ? readFileSync(outputPath) : null;
  rmSync(root, { recursive: true, force: true });
  return { status: result.status, output, elapsedMs, stderr: result.stderr };
}

function check(name, input, expected) {
  const inputBytes = Buffer.isBuffer(input) ? input : Buffer.from(input, "utf8");
  const expectedBytes = Buffer.isBuffer(expected) ? expected : Buffer.from(expected, "utf8");
  const { status, output, stderr } = runProgram(inputBytes);
  if (status !== 0) {
    failed += 1;
    failures.push(`${name}: exit ${status}, stderr ${stderr}`);
    return;
  }
  if (output === null) {
    failed += 1;
    failures.push(`${name}: no output file written`);
    return;
  }
  if (!output.equals(expectedBytes)) {
    failed += 1;
    failures.push(
      `${name}:\n  input    ${JSON.stringify(inputBytes.toString("utf8").slice(0, 200))}` +
        `\n  expected ${JSON.stringify(expectedBytes.toString("utf8").slice(0, 200))}` +
        `\n  got      ${JSON.stringify(output.toString("utf8").slice(0, 200))}`,
    );
    return;
  }
  passed += 1;
}

// ---- the basics -------------------------------------------------------

check("empty file writes an empty output file", "", "");
check("one object, LF terminated", '{"a":1}\n', '{"a":1}\n');
check("empty object passes", "{}\n", "{}\n");
check("last line without LF is kept and gains one", '{"a":1}', '{"a":1}\n');
check("file ending in LF has no phantom extra line", '{"a":1}\n', '{"a":1}\n');
check("only non-objects: empty output, still written", "[1]\n\"x\"\n42\ntrue\nnull\n", "");
check("blank and whitespace-only lines dropped", "\n   \n\t\n\r\n", "");
check("blank lines between objects leave nothing", '\n{"a":1}\n\n{"b":2}\n\n', '{"a":1}\n{"b":2}\n');
check("repeated identical objects are each kept", '{"a":1}\n{"a":1}\n{"a":1}\n', '{"a":1}\n{"a":1}\n{"a":1}\n');
check("order is input order", '{"z":1}\n{"a":2}\n{"m":3}\n', '{"z":1}\n{"a":2}\n{"m":3}\n');

// ---- top-level values that are not objects ----------------------------

for (const line of [
  "[1,2,3]",
  '[{"a":1}]', // array of objects is not an object
  '"{\\"a\\":1}"', // a string holding an object's text
  '"hello"',
  "0",
  "-1.5e3",
  "1e400",
  "true",
  "false",
  "null",
  "  [1]  ",
  "\t\"x\"\t",
]) {
  check(`top-level non-object dropped: ${line}`, line + "\n", "");
}

// ---- whitespace and line ends -----------------------------------------

check("leading/trailing spaces kept byte-exact", '   {"a":1}   \n', '   {"a":1}   \n');
check("leading tab kept", '\t{"a":1}\n', '\t{"a":1}\n');
check("CRLF: CR is part of the line and is written back", '{"a":1}\r\n', '{"a":1}\r\n');
check("CRLF mix with LF lines", '{"a":1}\r\n{"b":2}\n[1]\r\n{"c":3}\r\n', '{"a":1}\r\n{"b":2}\n{"c":3}\r\n');
check("lone CR inside an object is JSON whitespace", '{"a":\r1}\n', '{"a":\r1}\n');
check("lone CR between two objects is malformed (one line)", '{"a":1}\r{"b":2}\n', "");
check("trailing CR with no LF at EOF", '{"a":1}\r', '{"a":1}\r\n');
check("leading CR before object", '\r{"a":1}\n', '\r{"a":1}\n');
check("no-break space before object is not JSON whitespace", "\u00a0{\"a\":1}\n", "");
check("no-break space after object is malformed", "{\"a\":1}\u00a0\n", "");
check("form feed before object is not JSON whitespace", "\f{\"a\":1}\n", "");
check("vertical tab before object is not JSON whitespace", "\v{\"a\":1}\n", "");
check("U+2028 before object is not JSON whitespace", "\u2028{\"a\":1}\n", "");
check("U+2028 inside a string is fine and does not end the line", '{"a":"x\u2028y"}\n', '{"a":"x\u2028y"}\n');
check("U+2029 inside a string is fine", '{"a":"x\u2029y"}\n', '{"a":"x\u2029y"}\n');
check("NUL beside object is malformed", '{"a":1}\u0000\n', "");
check("byte-order mark at line start is refused", "\ufeff{\"a\":1}\n", "");

// ---- object contents ---------------------------------------------------

check("duplicate keys pass, bytes unchanged", '{"b":2,"a":1,"b":3}\n', '{"b":2,"a":1,"b":3}\n');
check("numeric-looking keys keep their order", '{"10":"x","9":"y","2":"z"}\n', '{"10":"x","9":"y","2":"z"}\n');
check("__proto__ key passes", '{"__proto__":null}\n', '{"__proto__":null}\n');
check("constructor key passes", '{"constructor":1}\n', '{"constructor":1}\n');
check("empty key passes", '{"":1}\n', '{"":1}\n');
check("nested objects and arrays", '{"a":{"b":[1,{"c":2},[]],"d":{}},"e":[[[true]]]}\n',
  '{"a":{"b":[1,{"c":2},[]],"d":{}},"e":[[[true]]]}\n');
check("inner whitespace preserved", '{  "a"  :  [ 1 ,  2 ]  }\n', '{  "a"  :  [ 1 ,  2 ]  }\n');

// ---- numbers: form decides, never size --------------------------------

for (const n of ["1.0", "1e0", "-0", "0", "1E+9", "1e-9", "9007199254740993", "1e400", "-1.5E-400", "123456789012345678901234567890"]) {
  check(`valid number form kept: ${n}`, `{"n":${n}}\n`, `{"n":${n}}\n`);
}
for (const n of ["01", "+1", "1.", ".5", "0x1F", "NaN", "Infinity", "-Infinity", "1e", "1e+", "--1", "1..2", "0b1", "1_000"]) {
  check(`invalid number form dropped: ${n}`, `{"n":${n}}\n`, "");
}

// ---- strings and escapes ----------------------------------------------

check("all named escapes pass", '{"s":"\\"\\\\\\/\\b\\f\\n\\r\\t"}\n', '{"s":"\\"\\\\\\/\\b\\f\\n\\r\\t"}\n');
check("unicode escape passes", '{"s":"\\u00e9\\u4e2d"}\n', '{"s":"\\u00e9\\u4e2d"}\n');
check("lone escaped surrogate half passes (RFC grammar)", '{"s":"\\ud800"}\n', '{"s":"\\ud800"}\n');
check("escaped surrogate pair passes", '{"s":"\\ud83d\\ude00"}\n', '{"s":"\\ud83d\\ude00"}\n');
check("bad escape \\x dropped", '{"s":"\\x41"}\n', "");
check("bad escape \\' dropped", "{\"s\":\"\\'\"}\n", "");
check("bad unicode escape dropped", '{"s":"\\u00g0"}\n', "");
check("short unicode escape dropped", '{"s":"\\u041"}\n', "");
check("raw tab inside string dropped", '{"s":"a\tb"}\n', "");
check("raw CR inside string dropped", '{"s":"a\rb"}\n', "");
check("raw control character inside string dropped", '{"s":"a\u0001b"}\n', "");
check("raw DEL inside string passes", '{"s":"a\u007fb"}\n', '{"s":"a\u007fb"}\n');
check("braces and brackets inside strings do not nest", '{"s":"}{]["}\n', '{"s":"}{]["}\n');
check("unterminated string dropped", '{"s":"abc}\n', "");
check("multibyte UTF-8 kept byte-exact", '{"s":"café — 中文 😀"}\n', '{"s":"café — 中文 😀"}\n');
check("multibyte key kept byte-exact", '{"ключ":"значение"}\n', '{"ключ":"значение"}\n');

// ---- malformed objects --------------------------------------------------

for (const line of [
  '{"a":1', // missing brace
  '{"a":1}}', // brace too many
  '{"a":1}{"b":2}', // two objects, one line
  '{"a":1},',
  '{"a":1} // note',
  'x{"a":1}',
  "{'a':1}", // single quotes
  "{a:1}", // bare key
  '{"a":1,}', // trailing comma
  '{"a" 1}', // missing colon
  '{"a":}', // missing value
  '{"a":1 "b":2}', // missing comma
  '{"a":tru}',
  '{"a":truex}',
  '{"a":nul}',
  '{"a":nulll}',
  '{"a":[1,2}]', // wrong closing mark inside
  '{"a":{"b":1]', // wrong closing mark inside
  "{,}",
  '{"a":1,,}',
  "not json at all",
  "{",
  "}",
  '{"a":undefined}',
]) {
  check(`malformed dropped: ${line}`, line + "\n", "");
}
check("malformed line does not stop later lines", '{"a":\n{"b":2}\n garbage\n{"c":3}\n', '{"b":2}\n{"c":3}\n');

// ---- deep nesting (rules bound: 1,000 open at once) ---------------------

{
  const deepArray = '{"a":' + "[".repeat(999) + "1" + "]".repeat(999) + "}";
  check("999 nested arrays inside an object (1,000 open)", deepArray + "\n", deepArray + "\n");
  const deepObject = '{"a":' + '{"a":'.repeat(999) + "1" + "}".repeat(999) + "}";
  check("1,000 nested objects", deepObject + "\n", deepObject + "\n");
  const deepMissing = '{"a":' + "[".repeat(999) + "1" + "]".repeat(998) + "}";
  check("deep nesting, last closing mark missing", deepMissing + "\n", "");
  const deepExtra = deepArray + "]";
  check("deep nesting, one closing mark too many", deepExtra + "\n", "");
  const deepWrong = '{"a":' + "[".repeat(999) + "1" + "]".repeat(998) + "}}";
  check("deep nesting, wrong closing mark", deepWrong + "\n", "");
}

// ---- long lines ----------------------------------------------------------

{
  const longString = '{"s":"' + "x".repeat(999_990) + '"}';
  check("~1,000,000-byte line with one long string", longString + "\n", longString + "\n");
  const longBroken = '{"s":"' + "x".repeat(999_990) + '"'; // missing }
  check("~1,000,000-byte line broken only at its end", longBroken + "\n", "");
  const manyMembers = "{" + Array.from({ length: 50000 }, (_, i) => `"k${i}":${i}`).join(",") + "}";
  check("object with 50,000 members", manyMembers + "\n", manyMembers + "\n");
  const spacesThenObject = " ".repeat(100000) + '{"a":1}' + " ".repeat(100000);
  check("object padded with 100k spaces each side", spacesThenObject + "\n", spacesThenObject + "\n");
  check("100k spaces alone dropped", " ".repeat(100000) + "\n", "");
}

// ---- fuzz against an oracle ----------------------------------------------
// Oracle: split bytes on LF, JSON.parse each line's text, keep the lines
// whose value is a non-null, non-array object. That is the reference
// approach the rules describe; the program must match it byte-for-byte
// on thousands of seeded random mutations of JSON-ish lines. This mostly
// exercises the line splitting, the candidate pre-check, and byte
// preservation — the places this program could differ from the oracle.

function oracle(inputBytes) {
  const kept = [];
  let start = 0;
  while (start < inputBytes.length) {
    const lfAt = inputBytes.indexOf(0x0a, start);
    const end = lfAt === -1 ? inputBytes.length : lfAt;
    const line = inputBytes.subarray(start, end);
    start = lfAt === -1 ? inputBytes.length : lfAt + 1;
    try {
      const value = JSON.parse(line.toString("utf8"));
      if (typeof value === "object" && value !== null && !Array.isArray(value)) {
        kept.push(line, Buffer.from([0x0a]));
      }
    } catch {
      // dropped
    }
  }
  return Buffer.concat(kept);
}

// Small seeded PRNG so the fuzz is identical on every run.
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

{
  const rand = mulberry32(20261224);
  const seeds = [
    '{"a":1,"b":[true,null,"x"],"c":{"d":1.5e3}}',
    '{"__proto__":{},"":0,"10":"y"}',
    '  {"s":"café \\u00e9 \\ud800","n":-0}  ',
    '[{"a":1}]',
    '"just a string"',
    "12345",
    '{"deep":{"a":{"b":{"c":[1,[2,[3]]]}}}}',
    "{}",
    '{"a":1}\r',
    "true",
    "",
    "   ",
  ];
  const alphabet = '{}[]",:0123456789.eE+-truefalsn \\/\t\r\u00a0\u2028xyz';
  const lines = [];
  for (let n = 0; n < 6000; n += 1) {
    let line = seeds[Math.floor(rand() * seeds.length)];
    const mutations = Math.floor(rand() * 4);
    for (let m = 0; m < mutations; m += 1) {
      const op = rand();
      const pos = Math.floor(rand() * (line.length + 1));
      const ch = alphabet[Math.floor(rand() * alphabet.length)];
      if (op < 0.4) line = line.slice(0, pos) + ch + line.slice(pos); // insert
      else if (op < 0.7 && line.length > 0) line = line.slice(0, pos) + line.slice(pos + 1); // delete
      else if (line.length > 0) line = line.slice(0, pos) + ch + line.slice(pos + 1); // replace
    }
    lines.push(line);
  }
  // Join with LF, sometimes CRLF (the CR becomes part of the line),
  // and leave the final line unterminated half the time.
  let text = "";
  for (const line of lines) text += line + (rand() < 0.2 ? "\r\n" : "\n");
  if (rand() < 0.5) text = text.slice(0, -1);
  const inputBytes = Buffer.from(text, "utf8");
  check("fuzz: 6,000 mutated lines match the oracle byte-for-byte", inputBytes, oracle(inputBytes));
}

// ---- performance at the largest size -------------------------------------
// 100,000 lines, exactly 20,000,000 bytes (the rules' largest test):
// log-like object records padded to 199 bytes + LF, with every tenth
// line broken or a non-object. Must finish far inside the 10 s cap.

{
  const lines = [];
  for (let i = 0; i < 100000; i += 1) {
    let line;
    if (i % 10 === 9) line = `{"id":${i},"broken":`;
    else if (i % 10 === 8) line = `[{"id":${i}}]`;
    else line = `{"id":${i},"level":"info","msg":"request handled","ok":true}`;
    line = line.padEnd(199, " ");
    lines.push(line);
  }
  const inputBytes = Buffer.from(lines.join("\n") + "\n", "utf8");
  const { status, output, elapsedMs } = runProgram(inputBytes);
  const expected = oracle(inputBytes);
  if (status === 0 && output !== null && output.equals(expected) && elapsedMs < 5000) {
    passed += 1;
    console.log(`perf: 20,000,000 bytes / 100,000 lines in ${elapsedMs} ms (cap 10,000 ms)`);
  } else {
    failed += 1;
    failures.push(`perf case: status ${status}, ${elapsedMs} ms, output ${output === null ? "missing" : output.length + " bytes"}, expected ${expected.length} bytes`);
  }
}

// ---- summary --------------------------------------------------------------

console.log(`\n${passed} passed, ${failed} failed`);
for (const failure of failures) console.log("FAIL " + failure);
process.exit(failed === 0 ? 0 : 1);
