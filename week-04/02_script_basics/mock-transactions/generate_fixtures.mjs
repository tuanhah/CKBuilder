import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const binaryPath = path.resolve(
  __dirname,
  "../script-basics/target/riscv64imac-unknown-none-elf/release/script-basics"
);

// Pure JS RFC 7693 Blake2b-256 with CKB personalization ("ckb-default-hash")
const IV = [
  0x6a09e667f3bcc908n, 0xbb67ae8584caa73bn,
  0x3c6ef372fe94f82bn, 0xa54ff53a5f1d36f1n,
  0x510e527fade682d1n, 0x9b05688c2b3e6c1fn,
  0x1f83d9abfb41bd6bn, 0x5be0cd19137e2179n,
];
const SIGMA = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  [14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3],
  [11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4],
  [7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8],
  [9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13],
  [2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9],
  [12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11],
  [13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10],
  [6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5],
  [10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0],
];
const MASK64 = 0xffffffffffffffffn;
const rotr64 = (x, n) => ((x >> BigInt(n)) | (x << BigInt(64 - n))) & MASK64;

function ckbBlake2b256(data) {
  const h = IV.slice();
  // Parameter block: digest_len=32, fanout=1, depth=1, personal="ckb-default-hash"
  h[0] ^= 0x01010020n;
  const personal = Buffer.from("ckb-default-hash", "ascii");
  h[6] ^= personal.readBigUInt64LE(0);
  h[7] ^= personal.readBigUInt64LE(8);

  const compress = (block, t, isLast) => {
    const v = new Array(16);
    for (let i = 0; i < 8; i++) v[i] = h[i];
    for (let i = 0; i < 8; i++) v[i + 8] = IV[i];
    v[12] ^= t & MASK64;
    v[13] ^= (t >> 64n) & MASK64;
    if (isLast) v[14] ^= MASK64;

    const m = new Array(16);
    for (let i = 0; i < 16; i++) m[i] = block.readBigUInt64LE(i * 8);

    const G = (a, b, c, d, x, y) => {
      v[a] = (v[a] + v[b] + x) & MASK64;
      v[d] = rotr64(v[d] ^ v[a], 32);
      v[c] = (v[c] + v[d]) & MASK64;
      v[b] = rotr64(v[b] ^ v[c], 24);
      v[a] = (v[a] + v[b] + y) & MASK64;
      v[d] = rotr64(v[d] ^ v[a], 16);
      v[c] = (v[c] + v[d]) & MASK64;
      v[b] = rotr64(v[b] ^ v[c], 63);
    };

    for (let r = 0; r < 12; r++) {
      const s = SIGMA[r % 10];
      G(0, 4, 8, 12, m[s[0]], m[s[1]]);
      G(1, 5, 9, 13, m[s[2]], m[s[3]]);
      G(2, 6, 10, 14, m[s[4]], m[s[5]]);
      G(3, 7, 11, 15, m[s[6]], m[s[7]]);
      G(0, 5, 10, 15, m[s[8]], m[s[9]]);
      G(1, 6, 11, 12, m[s[10]], m[s[11]]);
      G(2, 7, 8, 13, m[s[12]], m[s[13]]);
      G(3, 4, 9, 14, m[s[14]], m[s[15]]);
    }

    for (let i = 0; i < 8; i++) h[i] ^= v[i] ^ v[i + 8];
  };

  let offset = 0;
  while (data.length - offset > 128) {
    compress(data.subarray(offset, offset + 128), BigInt(offset + 128), false);
    offset += 128;
  }
  const finalBlock = Buffer.alloc(128);
  data.subarray(offset).copy(finalBlock);
  compress(finalBlock, BigInt(data.length), true);

  const out = Buffer.alloc(32);
  for (let i = 0; i < 4; i++) out.writeBigUInt64LE(h[i], i * 8);
  return "0x" + out.toString("hex");
}

if (!fs.existsSync(binaryPath)) {
  console.error(`Compiled binary not found: ${binaryPath}`);
  process.exit(1);
}

const binaryBytes = fs.readFileSync(binaryPath);
const binaryHex = "0x" + binaryBytes.toString("hex");
const codeHash = ckbBlake2b256(binaryBytes);

// Deterministic OutPoint tx_hashes derived via CKB Blake2b-256 of clear labels
const depTxHash = ckbBlake2b256(Buffer.from("ckbuilder-week04-ex02-script-basics-dep"));
const inputTxHash = ckbBlake2b256(Buffer.from("ckbuilder-week04-ex02-script-basics-input"));
const zeroHash = "0x" + "00".repeat(32);

const testCases = [
  { file: "tc01_valid_2026.json",           args: "0xea070000" },
  { file: "tc02_invalid_value_2025.json",   args: "0xe9070000" },
  { file: "tc03_invalid_length_2bytes.json", args: "0xea07" },
  { file: "tc04_empty_args.json",           args: "0x" },
];

for (const tc of testCases) {
  const lockScript = {
    code_hash: codeHash,
    hash_type: "data2",
    args: tc.args,
  };

  const mockTx = {
    mock_info: {
      inputs: [
        {
          input: {
            since: "0x0",
            previous_output: {
              tx_hash: inputTxHash,
              index: "0x0",
            },
          },
          output: {
            capacity: "0x174876e800", // 100 CKB
            lock: lockScript,
            type: null,
          },
          data: "0x",
        },
      ],
      cell_deps: [
        {
          cell_dep: {
            out_point: {
              tx_hash: depTxHash,
              index: "0x0",
            },
            dep_type: "code",
          },
          output: {
            capacity: "0x5d21dba000", // 400 CKB
            lock: {
              code_hash: zeroHash,
              hash_type: "data2",
              args: "0x",
            },
            type: null,
          },
          data: binaryHex,
        },
      ],
      header_deps: [],
    },
    tx: {
      version: "0x0",
      cell_deps: [
        {
          out_point: {
            tx_hash: depTxHash,
            index: "0x0",
          },
          dep_type: "code",
        },
      ],
      header_deps: [],
      inputs: [
        {
          since: "0x0",
          previous_output: {
            tx_hash: inputTxHash,
            index: "0x0",
          },
        },
      ],
      outputs: [
        {
          capacity: "0x174876e800",
          lock: {
            code_hash: zeroHash,
            hash_type: "data2",
            args: "0x",
          },
          type: null,
        },
      ],
      outputs_data: ["0x"],
      witnesses: ["0x"],
    },
  };

  const outPath = path.join(__dirname, tc.file);
  fs.writeFileSync(outPath, JSON.stringify(mockTx, null, 2) + "\n", "utf8");
  console.log(`Generated ${tc.file} (args=${tc.args})`);
}

console.log(`Binary size : ${binaryBytes.length} bytes`);
console.log(`Code hash   : ${codeHash}`);
console.log(`Dep tx_hash : ${depTxHash}`);
console.log(`In  tx_hash : ${inputTxHash}`);
