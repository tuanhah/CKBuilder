import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const binaryPath = path.resolve(
  __dirname,
  "../hash-lock/target/riscv64imac-unknown-none-elf/release/hash-lock"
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
  h[0] ^= 0x01010020n; // digest_len=32, fanout=1, depth=1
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

// Molecule serialization for WitnessArgs { lock: BytesOpt, input_type: BytesOpt, output_type: BytesOpt }
function serializeMoleculeBytes(buf) {
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32LE(buf.length, 0);
  return Buffer.concat([lenBuf, buf]);
}

function serializeWitnessArgs({ lock = null, inputType = null, outputType = null }) {
  const f0 = lock !== null ? serializeMoleculeBytes(lock) : Buffer.alloc(0);
  const f1 = inputType !== null ? serializeMoleculeBytes(inputType) : Buffer.alloc(0);
  const f2 = outputType !== null ? serializeMoleculeBytes(outputType) : Buffer.alloc(0);

  const headerSize = 16; // 4 bytes total_size + 3 * 4 bytes field offsets
  const off0 = headerSize;
  const off1 = off0 + f0.length;
  const off2 = off1 + f1.length;
  const totalSize = off2 + f2.length;

  const header = Buffer.alloc(headerSize);
  header.writeUInt32LE(totalSize, 0);
  header.writeUInt32LE(off0, 4);
  header.writeUInt32LE(off1, 8);
  header.writeUInt32LE(off2, 12);

  return "0x" + Buffer.concat([header, f0, f1, f2]).toString("hex");
}

if (!fs.existsSync(binaryPath)) {
  console.error(`Compiled binary not found: ${binaryPath}`);
  process.exit(1);
}

const binaryBytes = fs.readFileSync(binaryPath);
const binaryHex = "0x" + binaryBytes.toString("hex");
const codeHash = ckbBlake2b256(binaryBytes);

const VALID_PREIMAGE = "CKBuilder-Week04-HashLock";
const WRONG_PREIMAGE = "Wrong-Preimage-Value";
const validPreimageBytes = Buffer.from(VALID_PREIMAGE, "utf8");
const wrongPreimageBytes = Buffer.from(WRONG_PREIMAGE, "utf8");

const expectedHash = ckbBlake2b256(validPreimageBytes);
const shortArgs = expectedHash.slice(0, 2 + 16 * 2); // 16 bytes (< 32 bytes)

const validWitnessHex = serializeWitnessArgs({ lock: validPreimageBytes });
const wrongWitnessHex = serializeWitnessArgs({ lock: wrongPreimageBytes });
const emptyLockWitnessHex = serializeWitnessArgs({ lock: Buffer.alloc(0) });
const malformedWitnessHex = "0xdeadbeef"; // invalid Molecule WitnessArgs (< 16-byte header)

const depTxHash = ckbBlake2b256(Buffer.from("ckbuilder-week04-ex03-hash-lock-dep"));
const inputTxHash0 = ckbBlake2b256(Buffer.from("ckbuilder-week04-ex03-hash-lock-input-0"));
const inputTxHash1 = ckbBlake2b256(Buffer.from("ckbuilder-week04-ex03-hash-lock-input-1"));
const zeroHash = "0x" + "00".repeat(32);

function buildMockTx({ args, witnesses, multiInput = false }) {
  const lockScript = {
    code_hash: codeHash,
    hash_type: "data2",
    args,
  };

  const mockInputs = [
    {
      input: {
        since: "0x0",
        previous_output: {
          tx_hash: inputTxHash0,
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
  ];

  const txInputs = [
    {
      since: "0x0",
      previous_output: {
        tx_hash: inputTxHash0,
        index: "0x0",
      },
    },
  ];

  if (multiInput) {
    mockInputs.push({
      input: {
        since: "0x0",
        previous_output: {
          tx_hash: inputTxHash1,
          index: "0x1",
        },
      },
      output: {
        capacity: "0x2e90edd000", // 200 CKB
        lock: lockScript,
        type: null,
      },
      data: "0x",
    });

    txInputs.push({
      since: "0x0",
      previous_output: {
        tx_hash: inputTxHash1,
        index: "0x1",
      },
    });
  }

  return {
    mock_info: {
      inputs: mockInputs,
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
            capacity: "0x746a528800", // 500 CKB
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
      inputs: txInputs,
      outputs: [
        {
          capacity: multiInput ? "0x45d964b800" : "0x174876e800",
          lock: {
            code_hash: zeroHash,
            hash_type: "data2",
            args: "0x",
          },
          type: null,
        },
      ],
      outputs_data: ["0x"],
      witnesses,
    },
  };
}

const fixtures = [
  { file: "tc01_valid_preimage.json",    args: expectedHash, witnesses: [validWitnessHex], multiInput: false },
  { file: "tc02_invalid_preimage.json",  args: expectedHash, witnesses: [wrongWitnessHex], multiInput: false },
  { file: "tc03_missing_witness.json",   args: expectedHash, witnesses: [], multiInput: false },
  { file: "tc04_empty_preimage.json",    args: expectedHash, witnesses: [emptyLockWitnessHex], multiInput: false },
  { file: "tc05_invalid_args.json",      args: shortArgs,    witnesses: [validWitnessHex], multiInput: false },
  { file: "tc06_malformed_witness.json", args: expectedHash, witnesses: [malformedWitnessHex], multiInput: false },
  { file: "tc07_multi_input_group.json", args: expectedHash, witnesses: [validWitnessHex, "0x"], multiInput: true },
];

for (const fx of fixtures) {
  const outPath = path.join(__dirname, fx.file);
  fs.writeFileSync(outPath, JSON.stringify(buildMockTx(fx), null, 2) + "\n", "utf8");
  console.log(`Generated ${fx.file}`);
}

console.log(`Preimage      : ${VALID_PREIMAGE} (${validPreimageBytes.length} bytes)`);
console.log(`Expected hash : ${expectedHash}`);
console.log(`Binary size   : ${binaryBytes.length} bytes`);
console.log(`Code hash     : ${codeHash}`);
console.log(`WitnessArgs   : ${validWitnessHex}`);
