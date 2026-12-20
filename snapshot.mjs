// Captain's Toonz Toolz — snapshot builder (runs in GitHub Actions, never in the page)
//
// Writes two files into the site folder:
//   claims.json      every Toon ID that has claimed its GM GN dynamite, from both GM GN contracts
//   detonations.json OG Toon ID -> its Normal and/or Radioactive Detonated Toon
//
// Claims are permanent, so each run starts from the last published claims.json and only
// scans blocks added since then, in pieces small enough for Alchemy's 10,000-block
// eth_getLogs limit (from Feb 1, 2027). The first run, with no snapshot, scans from deployment.
//
// Usage: ALCHEMY_API_KEY=... node snapshot.mjs <site folder>

import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const KEY = process.env.ALCHEMY_API_KEY;
if (!KEY) { console.error("ALCHEMY_API_KEY is not set."); process.exit(1); }
const OUT = process.argv[2] || ".";

const RPC = `https://eth-mainnet.g.alchemy.com/v2/${KEY}`;
const NFT = `https://eth-mainnet.g.alchemy.com/nft/v3/${KEY}`;

const GMGN = [
  "0x390416aE4324494338293974EE6388E777faC34b", // GM GN Industries contract 1
  "0xc6b597e492989741f6a15a7ea04ca2d076fea711", // GM GN Industries contract 2
];
const CLAIM_TOPIC = "0x35538759d80c1fd7bb450a0d05601db5a99fa8b5d073a07c847a9fd61029b107"; // topic[1] = Toon ID
const DETONATED = "0xe7908ce48ef4a8dd401d534140a663e9c194b0c2";

const CHUNK = 9000;          // blocks per eth_getLogs request (Alchemy limit: 10,000)
const PARALLEL = 6;          // requests in flight at once
const CONFIRMATIONS = 12;    // stay this far behind the chain head so a reorg can't drop a claim
const DETONATIONS_MAX_AGE_H = 24;

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function rpc(method, params, tries = 5) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(RPC, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (json.error) throw new Error(json.error.message || JSON.stringify(json.error));
      return json.result;
    } catch (e) {
      if (i >= tries) throw new Error(`${method} failed: ${e.message}`);
      await sleep(1000 * i);
    }
  }
}

const hex = n => "0x" + n.toString(16);

// First block at which a contract has code (binary search over archive state).
async function deployBlock(address, head) {
  let lo = 0, hi = head;
  if ((await rpc("eth_getCode", [address, hex(hi)])) === "0x") throw new Error(`${address} has no code`);
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    const code = await rpc("eth_getCode", [address, hex(mid)]);
    if (code === "0x") lo = mid + 1; else hi = mid;
  }
  return lo;
}

async function readJson(name) {
  try { return JSON.parse(await readFile(join(OUT, name), "utf8")); } catch { return null; }
}

// ── Claims ──────────────────────────────────────────────────────────────────
async function updateClaims() {
  const head = parseInt(await rpc("eth_blockNumber", []), 16) - CONFIRMATIONS;
  const prev = await readJson("claims.json");

  let snap;
  if (prev?.version === 1 && prev.claimed && prev.lastBlock) {
    snap = prev;
    console.log(`Previous snapshot: up to block ${prev.lastBlock}, ${prev.total} claimed.`);
  } else {
    console.log("No previous snapshot: finding deployment blocks and scanning full history.");
    const deployed = {};
    for (const a of GMGN) {
      deployed[a] = await deployBlock(a, head);
      console.log(`  ${a} deployed at block ${deployed[a]}`);
    }
    snap = {
      version: 1,
      contracts: GMGN.map(a => ({ address: a, deployBlock: deployed[a] })),
      lastBlock: Math.min(...Object.values(deployed)) - 1,
      claimed: {},
    };
  }

  const before = Object.keys(snap.claimed).length;
  const from = snap.lastBlock + 1;
  if (from > head) { console.log("Claims already up to date."); return snap; }

  const ranges = [];
  for (let s = from; s <= head; s += CHUNK) ranges.push([s, Math.min(s + CHUNK - 1, head)]);
  console.log(`Scanning blocks ${from}–${head} in ${ranges.length} request(s).`);

  const logs = [];
  let done = 0;
  for (let i = 0; i < ranges.length; i += PARALLEL) {
    const batch = ranges.slice(i, i + PARALLEL);
    const results = await Promise.all(batch.map(([a, b]) =>
      rpc("eth_getLogs", [{ address: GMGN, topics: [CLAIM_TOPIC], fromBlock: hex(a), toBlock: hex(b) }])));
    for (const r of results) logs.push(...r);
    done += batch.length;
    if (done % 300 < PARALLEL || done === ranges.length) console.log(`  ${done}/${ranges.length} requests`);
  }

  for (const log of logs) {
    const id = parseInt(log.topics[1], 16);
    const c = GMGN.findIndex(a => a.toLowerCase() === log.address.toLowerCase()) + 1;
    if (!(id >= 0 && id < 8888) || c < 1) { console.warn("Skipping unexpected log", log.transactionHash); continue; }
    if (snap.claimed[id] && snap.claimed[id] !== c) console.warn(`Toon ${id} claimed on both contracts`);
    snap.claimed[id] ??= c;
  }

  const total = Object.keys(snap.claimed).length;
  if (total < before) throw new Error(`Claim count dropped from ${before} to ${total}; refusing to publish.`);
  snap.lastBlock = head;
  snap.total = total;
  snap.byContract = GMGN.map((_, i) => Object.values(snap.claimed).filter(c => c === i + 1).length);
  snap.updatedAt = new Date().toISOString();
  console.log(`Claimed: ${total} (contract 1: ${snap.byContract[0]}, contract 2: ${snap.byContract[1]}) · unclaimed: ${8888 - total}. New this run: ${total - before}.`);
  return snap;
}

// ── Detonations ─────────────────────────────────────────────────────────────
async function updateDetonations() {
  const prev = await readJson("detonations.json");
  if (prev?.builtAt && Date.now() - Date.parse(prev.builtAt) < DETONATIONS_MAX_AGE_H * 3600e3) {
    console.log(`Detonation index is fresh (${prev.count} Detonated Toonz, built ${prev.builtAt}).`);
    return prev;
  }
  const index = {};
  let pageKey = null, count = 0;
  do {
    let url = `${NFT}/getNFTsForContract?contractAddress=${DETONATED}&withMetadata=true&limit=100`;
    if (pageKey) url += `&pageKey=${encodeURIComponent(pageKey)}`;
    let data;
    for (let i = 1; ; i++) {
      const res = await fetch(url, { headers: { accept: "application/json" } });
      if (res.ok) { data = await res.json(); break; }
      if (i >= 5) throw new Error(`getNFTsForContract HTTP ${res.status}`);
      await sleep(1000 * i);
    }
    for (const nft of data.nfts || []) {
      count++;
      const desc = nft.raw?.metadata?.description || "";
      const m = desc.match(/from #(\d+)/i);
      if (!m) continue;
      const og = parseInt(m[1], 10);
      const key = desc.toLowerCase().includes("radioactive") ? "radioactive" : "normal";
      (index[og] ??= {})[key] = parseInt(nft.tokenId, 10);
    }
    pageKey = data.pageKey || null;
  } while (pageKey);

  if (prev?.count && count < prev.count) throw new Error(`Detonated count dropped from ${prev.count} to ${count}; refusing to publish.`);
  console.log(`Detonation index built: ${count} Detonated Toonz, ${Object.keys(index).length} OG Toonz.`);
  return { version: 1, builtAt: new Date().toISOString(), count, index };
}

const claims = await updateClaims();
await writeFile(join(OUT, "claims.json"), JSON.stringify(claims));
try {
  const det = await updateDetonations();
  await writeFile(join(OUT, "detonations.json"), JSON.stringify(det));
} catch (e) {
  console.error("Detonation index not updated:", e.message); // keep the previous file
}
