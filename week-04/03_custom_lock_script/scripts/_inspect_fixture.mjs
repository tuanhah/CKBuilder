import fs from "node:fs";

const IV = [
  0x6a09e667f3bcc908n, 0xbb67ae8584caa73bn, 0x3c6ef372fe94f82bn, 0xa54ff53a5f1d36f1n,
  0x510e527fade682d1n, 0x9b05688c2b3e6c1fn, 0x1f83d9abfb41bd6bn, 0x5be0cd19137e2179n,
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
const M = 0xffffffffffffffffn;
const r64 = (x, n) => ((x >> BigInt(n)) | (x << BigInt(64 - n))) & M;

function ckbHash(data) {
  const h = IV.slice();
  h[0] ^= 0x01010020n;
  const p = Buffer.from("ckb-default-hash", "ascii");
  h[6] ^= p.readBigUInt64LE(0);
  h[7] ^= p.readBigUInt64LE(8);
  const comp = (b, t, last) => {
    const v = [...h, ...IV];
    v[12] ^= t & M;
    v[13] ^= (t >> 64n) & M;
    if (last) v[14] ^= M;
    const m = Array.from({ length: 16 }, (_, i) => b.readBigUInt64LE(i * 8));
    const G = (a, b, c, d, x, y) => {
      v[a] = (v[a] + v[b] + x) & M; v[d] = r64(v[d] ^ v[a], 32);
      v[c] = (v[c] + v[d]) & M;     v[b] = r64(v[b] ^ v[c], 24);
      v[a] = (v[a] + v[b] + y) & M; v[d] = r64(v[d] ^ v[a], 16);
      v[c] = (v[c] + v[d]) & M;     v[b] = r64(v[b] ^ v[c], 63);
    };
    for (let r = 0; r < 12; r++) {
      const s = SIGMA[r % 10];
      G(0, 4, 8, 12, m[s[0]], m[s[1]]); G(1, 5, 9, 13, m[s[2]], m[s[3]]);
      G(2, 6, 10, 14, m[s[4]], m[s[5]]); G(3, 7, 11, 15, m[s[6]], m[s[7]]);
      G(0, 5, 10, 15, m[s[8]], m[s[9]]); G(1, 6, 11, 12, m[s[10]], m[s[11]]);
      G(2, 7, 8, 13, m[s[12]], m[s[13]]); G(3, 4, 9, 14, m[s[14]], m[s[15]]);
    }
    for (let i = 0; i < 8; i++) h[i] ^= v[i] ^ v[i + 8];
  };
  let off = 0;
  while (data.length - off > 128) {
    comp(data.subarray(off, off + 128), BigInt(off + 128), false);
    off += 128;
  }
  const fb = Buffer.alloc(128);
  data.subarray(off).copy(fb);
  comp(fb, BigInt(data.length), true);
  const out = Buffer.alloc(32);
  for (let i = 0; i < 4; i++) out.writeBigUInt64LE(h[i], i * 8);
  return "0x" + out.toString("hex");
}

function hashScript(script) {
  const htMap = { data: 0, type: 1, data1: 2, data2: 4 };
  const codeHash = Buffer.from(script.code_hash.slice(2), "hex");
  const hashType = Buffer.from([htMap[script.hash_type]]);
  const args = Buffer.from(script.args.slice(2), "hex");
  const argsLen = Buffer.alloc(4);
  argsLen.writeUInt32LE(args.length, 0);
  const argsField = Buffer.concat([argsLen, args]);
  const off0 = 16;
  const off1 = off0 + 32;
  const off2 = off1 + 1;
  const total = off2 + argsField.length;
  const header = Buffer.alloc(16);
  header.writeUInt32LE(total, 0);
  header.writeUInt32LE(off0, 4);
  header.writeUInt32LE(off1, 8);
  header.writeUInt32LE(off2, 12);
  return ckbHash(Buffer.concat([header, codeHash, hashType, argsField]));
}

const [mode, fixturePath] = process.argv.slice(2);
const tx = JSON.parse(fs.readFileSync(fixturePath, "utf8"));

if (mode === "witness") {
  const witnessHex = tx.tx.witnesses[0];
  const wBuf = Buffer.from(witnessHex.slice(2), "hex");
  const totalSize = wBuf.readUInt32LE(0);
  const off0 = wBuf.readUInt32LE(4);
  const off1 = wBuf.readUInt32LE(8);
  const lockSlice = wBuf.subarray(off0, off1);
  const lockLen = lockSlice.readUInt32LE(0);
  const preimageBuf = lockSlice.subarray(4, 4 + lockLen);
  const preimageStr = preimageBuf.toString("utf8");
  const computedHash = ckbHash(preimageBuf);
  const scriptArgs = tx.mock_info.inputs[0].output.lock.args;
  const matches = computedHash === scriptArgs && totalSize === wBuf.length;

  console.log("Educational Preimage  :", preimageStr);
  console.log("Preimage Bytes (hex)  :", "0x" + preimageBuf.toString("hex"), `(${preimageBuf.length} bytes)`);
  console.log("Expected Blake2b-256  :", computedHash);
  console.log("Fixture Script Args   :", scriptArgs);
  console.log("Serialized WitnessArgs:", witnessHex);
  console.log("Decoded Witness.lock  :", preimageStr, `(${lockLen} bytes, Molecule total=${totalSize}B)`);
  console.log("Hash Match Check      :", matches ? "MATCH (fixture args == CKB Blake2b-256(preimage))" : "MISMATCH");
  process.exit(matches ? 0 : 1);
} else if (mode === "group") {
  const inputs = tx.mock_info.inputs;
  const h0 = hashScript(inputs[0].output.lock);
  const h1 = hashScript(inputs[1].output.lock);
  const sameGroup = inputs.length === 2 && h0 === h1;

  console.log("Input Cell Count  :", inputs.length);
  console.log("Input[0] OutPoint :", `${inputs[0].input.previous_output.tx_hash}:${inputs[0].input.previous_output.index}`);
  console.log("Input[1] OutPoint :", `${inputs[1].input.previous_output.tx_hash}:${inputs[1].input.previous_output.index}`);
  console.log("Input[0] LockHash :", h0);
  console.log("Input[1] LockHash :", h1);
  console.log("Same Lock Group   :", sameGroup ? "TRUE (identical Lock Script hash)" : "FALSE");
  console.log("GroupInput[0] Wit :", `${tx.tx.witnesses[0]} (WitnessArgs with preimage)`);
  console.log("GroupInput[1] Wit :", `${tx.tx.witnesses[1]} (empty; group verified via GroupInput[0])`);
  process.exit(sameGroup ? 0 : 1);
} else {
  console.error("Usage: node _inspect_fixture.mjs <witness|group> <fixture.json>");
  process.exit(1);
}
