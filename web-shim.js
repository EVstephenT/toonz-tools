// ===== CAPTAIN'S TOONZ TOOLZ — website data layer =====
//
// Stands in for the Chrome extension's background service worker, so popup.js and
// fullscan.js run on the website almost unchanged (they call toonz.runtime.sendMessage).
//
// No Alchemy key lives here. Data comes from:
//   claims.json / detonations.json  snapshots built by GitHub Actions every 30 minutes
//   public Ethereum RPCs            live hasClaimed check for Toonz the snapshot shows unclaimed
//   OpenSea API                     images, traits, wallets, stats, sales, listings

const OG_CONTRACT        = "0x4D7d2e237D64d1484660b55c0A4cC092fa5e6716";
const DETONATED_ADDRESS  = "0xe7908ce48ef4a8dd401d534140a663e9c194b0c2";
const GMGN_CONTRACTS     = ["0x390416aE4324494338293974EE6388E777faC34b", "0xc6b597e492989741f6a15a7ea04ca2d076fea711"];
const OPENSEA_HEADERS    = { "accept": "application/json", "x-api-key": "67e858c342374cad9313259d8321616e" };
const PUBLIC_RPCS        = ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org", "https://1rpc.io/eth"];

// ── Snapshots ─────────────────────────────────────────────────────────────
let claimsPromise = null;
function loadClaims(fresh = false) {
  if (!claimsPromise || fresh) {
    claimsPromise = fetch("claims.json", { cache: "no-cache" }).then(r => {
      if (!r.ok) throw new Error(`Claims snapshot unavailable (${r.status})`);
      return r.json();
    });
    claimsPromise.catch(() => { claimsPromise = null; });
  }
  return claimsPromise;
}

let detPromise = null;
function loadDetonations(fresh = false) {
  if (!detPromise || fresh) {
    detPromise = fetchDetonations(fresh);
    detPromise.catch(() => { detPromise = null; });
  }
  return detPromise;
}

async function fetchDetonations(fresh) {
  const r = await fetch("detonations.json", { cache: fresh ? "reload" : "no-cache" });
  if (!r.ok) throw new Error(`Detonation index unavailable (${r.status})`);
  const d = await r.json();
  const detonationIndex = { builtAt: Date.parse(d.builtAt), fetched: d.count, index: d.index };
  window.toonzDetCount = d.count;
  await toonz.storage.local.set({ detonationIndex, detIndexProgress: d.count });
  return detonationIndex;
}

// ── Live claim check (no key needed) ──────────────────────────────────────
async function hasClaimedLive(contract, tokenId) {
  const data = "0xce516507" + BigInt(tokenId).toString(16).padStart(64, "0");
  for (const url of PUBLIC_RPCS) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: contract, data }, "latest"] }),
      });
      const json = await res.json();
      if (json.result && json.result.length >= 66) return parseInt(json.result.slice(2, 66), 16) === 1;
    } catch (e) { /* try the next RPC */ }
  }
  return null; // every RPC failed
}

async function checkClaimStatus(tokenIds) {
  const claims = await loadClaims();
  const out = [];
  const CONCURRENCY = 4;
  for (let i = 0; i < tokenIds.length; i += CONCURRENCY) {
    const batch = tokenIds.slice(i, i + CONCURRENCY);
    out.push(...await Promise.all(batch.map(async tokenId => {
      if (claims.claimed[tokenId]) return { tokenId, hasClaimed: true, source: "snapshot" };
      // Snapshot says unclaimed — confirm on-chain in case it was claimed in the last few minutes.
      const live = await Promise.all(GMGN_CONTRACTS.map(c => hasClaimedLive(c, tokenId)));
      if (live.includes(true)) return { tokenId, hasClaimed: true, source: "live" };
      return { tokenId, hasClaimed: false, source: live.includes(null) ? "snapshot" : "live" };
    })));
  }
  return out;
}

// ── OpenSea helpers ───────────────────────────────────────────────────────
async function osGet(path) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(`https://api.opensea.io/api/v2/${path}`, { headers: OPENSEA_HEADERS });
    if (res.status === 429) { await new Promise(r => setTimeout(r, 1500 * (attempt + 1))); continue; }
    if (!res.ok) throw new Error(`OpenSea API error: ${res.status}`);
    return res.json();
  }
  throw new Error("OpenSea is rate-limiting requests — try again in a moment.");
}

async function lastSale(contract, tokenId) {
  try {
    const d = await osGet(`events/chain/ethereum/contract/${contract}/nfts/${tokenId}?event_type=sale&limit=1`);
    const ev = d.asset_events?.[0];
    if (!ev) return { lastSalePrice: null, lastSaleDate: null };
    return {
      lastSalePrice: ev.payment?.quantity ? Number(ev.payment.quantity) / 1e18 : null,
      lastSaleDate: ev.closing_date
        ? new Date(ev.closing_date * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
        : null,
    };
  } catch (e) { return { lastSalePrice: null, lastSaleDate: null }; }
}

const osNft = (contract, id) => osGet(`chain/ethereum/contract/${contract}/nfts/${id}`).then(d => d.nft);

// ── Message handlers (same message types as the extension) ────────────────
const handlers = {
  async FETCH_TOKEN({ tokenId }) {
    const [nft, sale] = await Promise.all([osNft(OG_CONTRACT, tokenId), lastSale(OG_CONTRACT, tokenId)]);
    return { nft: {
      identifier: String(tokenId),
      name: nft.name || `TOON #${tokenId}`,
      image_url: nft.display_image_url || nft.image_url || "",
      traits: (nft.traits || []).map(t => ({ trait_type: t.trait_type, value: t.value, trait_count: null })),
      ...sale,
    } };
  },

  async FETCH_COLLECTION_STATS() {
    const s = await osGet("collections/degentoonz-collection/stats").catch(() => null);
    const day = s?.intervals?.find(i => i.interval === "one_day");
    const week = s?.intervals?.find(i => i.interval === "seven_day");
    return { collections: [{
      name: "Degen Toonz", description: "", tokenCount: 8888,
      floorPrice: s?.total?.floor_price ?? null,
      ownerCount: s?.total?.num_owners ?? null,
      vol24h: day?.volume ?? null, sales24h: day?.sales ?? null, vol7d: week?.volume ?? null,
      twitterUsername: null, discordUrl: null, collectionSlug: "degentoonz-collection", safelistStatus: null,
    }] };
  },

  async FETCH_DETONATED_STATS() {
    await loadDetonations().catch(() => {}); // sets the live Detonated supply for the SUPPLY tile
    return osGet("collections/detonated-toonz/stats");
  },

  async CHECK_CLAIM_STATUS({ tokenIds }) { return checkClaimStatus(tokenIds); },
  async BULK_CHECK_CLAIMS({ tokenIds }) { return checkClaimStatus(tokenIds); },

  async GET_DET_INDEX() { return loadDetonations(false); },
  async BUILD_DET_INDEX() { return loadDetonations(true); },

  async FETCH_DETONATED_PREVIEW({ tokenId }) {
    const nft = await osNft(DETONATED_ADDRESS, tokenId).catch(() => null);
    if (!nft) return null;
    return { tokenId, name: nft.name || `DETONATED #${tokenId}`, image_url: nft.display_image_url || nft.image_url || "" };
  },

  async FETCH_DETONATED({ tokenId }) {
    const [nft, sale] = await Promise.all([osNft(DETONATED_ADDRESS, tokenId), lastSale(DETONATED_ADDRESS, tokenId)]);
    const traits = (nft.traits || []).map(t => ({ trait_type: t.trait_type, value: t.value }));
    const desc = nft.description || "";
    const m = desc.match(/from #(\d+)/i);
    return { nft: {
      identifier: String(tokenId),
      name: nft.name || `DETONATED TOONZ #${tokenId}`,
      image_url: nft.display_image_url || nft.image_url || "",
      traits,
      ogToonId: m ? parseInt(m[1], 10) : null,
      detonationType: traits.find(t => t.trait_type?.toLowerCase().includes("detonation"))?.value || null,
      ...sale,
      description: desc,
    } };
  },

  async SCAN_WALLET({ walletAddress }) {
    const tokenIds = [];
    let next = null;
    do {
      let path = `chain/ethereum/account/${walletAddress}/nfts?collection=degentoonz-collection&limit=200`;
      if (next) path += `&next=${encodeURIComponent(next)}`;
      const d = await osGet(path);
      for (const n of d.nfts || []) {
        if (n.contract?.toLowerCase() === OG_CONTRACT.toLowerCase()) tokenIds.push(parseInt(n.identifier, 10));
      }
      next = d.next || null;
    } while (next);
    tokenIds.sort((a, b) => a - b);
    const claimStatus = tokenIds.length ? await checkClaimStatus(tokenIds) : [];
    return { tokenIds, claimStatus };
  },
};

// ── Minimal stand-in for the chrome.* APIs the UI uses ────────────────────
function makeStore(backing) {
  const read = k => { try { const v = backing.getItem("toonz:" + k); return v == null ? undefined : JSON.parse(v); } catch (e) { return undefined; } };
  return {
    get(keys, cb) {
      const list = keys == null ? [] : Array.isArray(keys) ? keys : typeof keys === "string" ? [keys] : Object.keys(keys);
      const out = {};
      for (const k of list) { const v = read(k); if (v !== undefined) out[k] = v; }
      if (cb) cb(out);
      return Promise.resolve(out);
    },
    set(obj, cb) {
      for (const [k, v] of Object.entries(obj)) { try { backing.setItem("toonz:" + k, JSON.stringify(v)); } catch (e) {} }
      if (cb) cb();
      return Promise.resolve();
    },
  };
}
const safeStorage = name => { try { const s = window[name]; s.getItem("x"); return s; } catch (e) { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; } };

const toonz = {
  runtime: {
    sendMessage(message, cb) {
      const h = handlers[message.type];
      const p = h
        ? h(message).then(data => ({ success: true, data }), err => ({ success: false, error: err.message || String(err) }))
        : Promise.resolve({ success: false, error: `Unknown request ${message.type}` });
      if (cb) p.then(cb);
      return p;
    },
    getURL: path => path,
  },
  storage: { local: makeStore(safeStorage("localStorage")), session: makeStore(safeStorage("sessionStorage")) },
  tabs: { create: ({ url }) => window.open(url, "_blank", "noopener") },
};
