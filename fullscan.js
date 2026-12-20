// ===== DEGEN TOONZ — Full Collection Scan =====

const CONTRACT           = "0x4D7d2e237D64d1484660b55c0A4cC092fa5e6716";
const DETONATED_CONTRACT = "0xe7908ce48ef4a8dd401d534140a663e9c194b0c2";
const GMGN         = "0x390416aE4324494338293974EE6388E777faC34b";
const TOTAL_SUPPLY = 8888;
const SELECTOR     = "ce516507"; // hasClaimed(uint256)

// ── State ──────────────────────────────────────────────────────────────────
let allUnclaimed   = [];   // { tokenId, listed, price, marketplace, priceEth }
let isRunning      = false;
let shouldStop     = false;
let claimScanDone  = false;
let listingScanDone = false;
let listingMap     = {};   // tokenId → { price, marketplace }

// ── Claimed Toonz from the snapshot (built by GitHub Actions from both GM GN contracts) ──
let claimsInfo = null;
async function fetchAllClaimEvents() {
  const res = await fetch("claims.json", { cache: "no-cache" });
  if (!res.ok) throw new Error(`Claims snapshot unavailable (${res.status})`);
  claimsInfo = await res.json();
  return new Set(Object.keys(claimsInfo.claimed).map(Number));
}

// ── Listings — Reservoir (OpenSea + Blur aggregated) ──────────────────────
async function fetchAllListings() {
  setPhase("FETCHING LISTINGS FROM OPENSEA...");
  listingMap = {};
  let next = null;
  let page = 0;

  try {
    do {
      let url = `https://api.opensea.io/api/v2/listings/collection/degentoonz-collection/all?limit=100`;
      if (next) url += `&next=${encodeURIComponent(next)}`;

      const res = await fetch(url, {
        headers: { "accept": "application/json", "x-api-key": "67e858c342374cad9313259d8321616e" }
      });
      if (!res.ok) { console.warn("Listings API error:", res.status); break; }
      const data = await res.json();
      const orders = data.listings || data.orders || [];
      if (page === 0) console.log("First listings page:", orders.length, "orders, keys:", Object.keys(data));

      for (const order of orders) {
        // OS2 format: asset.identifier for token ID, price.current.value for price
        const tokenId = parseInt(order.asset?.identifier ?? order.protocol_data?.parameters?.offer?.[0]?.identifierOrCriteria);
        if (isNaN(tokenId)) continue;

        let priceEth;
        if (order.price?.current?.value) {
          priceEth = Number(order.price.current.value) / 1e18;
        } else {
          const params   = order.protocol_data?.parameters;
          const totalWei = (params?.consideration || [])
            .filter(c => c.token === "0x0000000000000000000000000000000000000000")
            .reduce((sum, c) => sum + BigInt(c.startAmount || 0), 0n);
          if (totalWei === 0n) continue;
          priceEth = Number(totalWei) / 1e18;
        }

        const listedAt = order.order_created_at
          ? new Date(order.order_created_at * 1000)
          : null;
        if (!listingMap[tokenId] || priceEth < listingMap[tokenId].priceEth) {
          listingMap[tokenId] = { priceEth, marketplace: "OpenSea", listedAt };
        }
      }

      next = data.next;
      page++;
      setPhase(`FETCHING LISTINGS... PAGE ${page} · ${Object.keys(listingMap).length} found`);

      if (!next || orders.length === 0) break;
      await sleep(200);
    } while (!shouldStop);
  } catch(e) {
    console.warn("Listing fetch error:", e);
  }

  listingScanDone = true;
  setPhase(`LISTINGS LOADED — ${Object.keys(listingMap).length} active listings found`);
}

// ── Main scan ──────────────────────────────────────────────────────────────
async function startScan() {
  if (isRunning) return;
  isRunning   = true;
  shouldStop  = false;
  allUnclaimed = [];
  listingMap  = {};
  claimScanDone   = false;
  listingScanDone = false;

  // UI reset
  document.getElementById('results-tbody').innerHTML = '';
  document.getElementById('results-table').style.display = 'none';
  // Keep empty-state visible so buttons stay — just hide the descriptive text
  const emptySub = document.querySelector('#empty-state .empty-sub');
  const emptyIcon = document.querySelector('#empty-state .empty-icon');
  const emptyTitle = document.querySelector('#empty-state .empty-title');
  if (emptySub)  emptySub.style.display = 'none';
  if (emptyIcon) emptyIcon.style.display = 'none';
  if (emptyTitle) emptyTitle.style.display = 'none';
  document.getElementById('progress-section').classList.add('visible');
  document.getElementById('summary-bar').classList.remove('visible');
  document.getElementById('start-btn').disabled = true;
  document.getElementById('stop-btn').classList.remove('hidden');
  // If header buttons are visible, update them too
  const hdrStart = document.getElementById('start-btn-header');
  const hdrStop  = document.getElementById('stop-btn-header');
  if (hdrStart) hdrStart.disabled = true;
  if (hdrStop)  hdrStop.classList.remove('hidden');

  updateProgress(0, 0, 0);

  // Phase 1 + 2: fetch listings AND claim events in parallel — both are needed
  setPhase("FETCHING LISTINGS & CLAIM EVENTS...");

  let unclaimed = 0;

  // Load detonation index from storage
  let detonationIndex = null;
  let lastSaleMap     = {};
  try {
    const detResp = await toonz.runtime.sendMessage({ type: 'GET_DET_INDEX' });
    if (detResp?.data?.index) detonationIndex = detResp.data.index;
  } catch(e) {}

  try {
    // Run both in parallel — claim events are fast, listings take longer
    const [claimedSet] = await Promise.all([
      fetchAllClaimEvents(),
      fetchAllListings()
    ]);

    const ageMin = claimsInfo?.updatedAt ? Math.max(0, Math.round((Date.now() - Date.parse(claimsInfo.updatedAt)) / 60000)) : null;
    setPhase(`FOUND ${claimedSet.size} CLAIMED (ON-CHAIN TO BLOCK ${claimsInfo?.lastBlock?.toLocaleString() ?? '?'}${ageMin != null ? ', ' + ageMin + ' MIN AGO' : ''}) — BUILDING RESULTS...`);

    for (let id = 0; id < TOTAL_SUPPLY; id++) {
      if (shouldStop) break;
      if (!claimedSet.has(id)) {
        unclaimed++;
        const listing = listingMap[id];
        const entry = {
          tokenId:       id,
          listed:        !!listing,
          priceEth:      listing?.priceEth ?? null,
          marketplace:   listing?.marketplace ?? null,
          listedAt:      listing?.listedAt ?? null,
          lastSalePrice: lastSaleMap[id] ?? null,
          detInfo:       detonationIndex ? (detonationIndex[id] ?? null) : null,
        };
        allUnclaimed.push(entry);
        appendRow(entry);
      }
    }
    updateProgress(TOTAL_SUPPLY, unclaimed, allUnclaimed.filter(t => t.listed).length);
  } catch(e) {
    setPhase(`Error: ${e.message}`);
  }

  claimScanDone = true;
  isRunning = false; // ensure flag is cleared even on error
  finishScan();
}

function enrichWithListings() {
  // Update allUnclaimed with any listing data that arrived after rows were inserted
  for (const entry of allUnclaimed) {
    const listing = listingMap[entry.tokenId];
    if (listing && !entry.listed) {
      entry.listed      = true;
      entry.priceEth    = listing.priceEth;
      entry.marketplace = listing.marketplace;
      entry.listedAt    = listing.listedAt;
    }
  }
  renderTable();
}

function finishScan() {
  isRunning = false;
  shouldStop = false;
  document.getElementById('start-btn').disabled = false;
  document.getElementById('start-btn').textContent = 'RESCAN';
  document.getElementById('stop-btn').classList.add('hidden');
  // Restore empty-state text
  const emptySub = document.querySelector('#empty-state .empty-sub');
  const emptyIcon = document.querySelector('#empty-state .empty-icon');
  const emptyTitle = document.querySelector('#empty-state .empty-title');
  if (emptySub)  emptySub.style.display = '';
  if (emptyIcon) emptyIcon.style.display = '';
  if (emptyTitle) emptyTitle.style.display = '';

  // After first scan: show header buttons, hide empty-state buttons
  const headerControls = document.getElementById('header-controls');
  const emptyBtns = document.querySelector('#empty-state .scan-btns');
  if (headerControls) headerControls.style.display = '';
  if (emptyBtns) emptyBtns.style.display = 'none';

  // Re-enable header buttons
  const hdrStart = document.getElementById('start-btn-header');
  const hdrStop  = document.getElementById('stop-btn-header');
  if (hdrStart) { hdrStart.disabled = false; hdrStart.textContent = 'RESCAN'; }
  if (hdrStop)  hdrStop.classList.add('hidden');

  const listed  = allUnclaimed.filter(t => t.listed);
  const prices  = listed.map(t => t.priceEth).filter(Boolean).sort((a,b) => a-b);
  const floor   = prices.length ? prices[0].toFixed(4) + ' ETH' : '—';
  const pct     = ((allUnclaimed.length / TOTAL_SUPPLY) * 100).toFixed(1) + '%';

  document.getElementById('sum-total').textContent  = allUnclaimed.length.toLocaleString();
  document.getElementById('sum-listed').textContent = listed.length.toLocaleString();
  document.getElementById('sum-floor').textContent  = floor;
  document.getElementById('sum-pct').textContent    = pct;
  document.getElementById('summary-bar').classList.add('visible');

  setPhase(shouldStop ? "SCAN STOPPED BY USER" : `SCAN COMPLETE — ${allUnclaimed.length} unclaimed tokens found`);
  renderTable();
}

// ── Rendering ──────────────────────────────────────────────────────────────
function appendRow(entry) {
  // Show table on first result
  const table = document.getElementById('results-table');
  if (table.style.display === 'none') table.style.display = 'table';

  const tbody = document.getElementById('results-tbody');
  const tr = buildRow(entry);
  tbody.appendChild(tr);
}

function buildRow(entry) {
  const tr = document.createElement('tr');
  tr.dataset.id = entry.tokenId;

  const priceDisplay = entry.priceEth != null
    ? `<span class="price-cell">${Number(entry.priceEth).toFixed(4)} ETH</span>`
    : `<span class="price-cell no-price">—</span>`;

  const lastSaleDisplay = entry.lastSalePrice != null
    ? `<span class="price-cell" style="color:var(--text-muted);font-size:10px;">${Number(entry.lastSalePrice).toFixed(4)} ETH</span>`
    : `<span class="price-cell no-price">—</span>`;

  const listingPill = entry.listed
    ? `<span class="listed-pill listed">🔵 LISTED</span>`
    : `<span class="listed-pill not-listed">NOT LISTED</span>`;

  const marketplace = entry.marketplace
    ? `<span class="marketplace-cell">${entry.marketplace}</span>`
    : `<span class="marketplace-cell">—</span>`;

  let dateDisplay = '—';
  if (entry.listedAt) {
    const d = entry.listedAt;
    dateDisplay = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
      + '<br><span style="color:var(--text-muted);font-size:9px;">'
      + d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
      + '</span>';
  }

  tr.innerHTML = `
    <td class="token-id-cell">
      #${entry.tokenId}
      <button class="copy-id-btn" data-id="${entry.tokenId}" title="Copy ID">⧉</button>
    </td>
    <td>${listingPill}</td>
    <td>${priceDisplay}</td>
    <td>${lastSaleDisplay}</td>
    <td style="font-size:10px;line-height:1.4;">${dateDisplay}</td>
    <td>${marketplace}</td>
    <td class="link-cell">
      <a href="https://opensea.io/assets/ethereum/${CONTRACT}/${entry.tokenId}" target="_blank">OS</a>
      <a href="https://etherscan.io/token/${CONTRACT}?a=${entry.tokenId}" target="_blank">ETH</a>
    </td>
  `;

  // Wire copy button
  tr.querySelector('.copy-id-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    navigator.clipboard.writeText(String(entry.tokenId));
    const btn = e.target;
    btn.textContent = '✓';
    setTimeout(() => btn.textContent = '⧉', 1000);
  });

  return tr;
}

function renderTable() {
  const filter  = document.getElementById('filter-listing').value;
  const sortVal = document.getElementById('sort-select').value;
  const search  = document.getElementById('search-id').value.trim();

  let data = [...allUnclaimed];

  // Filter
  if (filter === 'listed')   data = data.filter(t => t.listed);
  if (filter === 'unlisted') data = data.filter(t => !t.listed);

  // Search
  if (search) data = data.filter(t => String(t.tokenId).includes(search));

  // Sort
  if (sortVal === 'id-asc')     data.sort((a,b) => a.tokenId - b.tokenId);
  if (sortVal === 'id-desc')    data.sort((a,b) => b.tokenId - a.tokenId);
  if (sortVal === 'price-asc')  data.sort((a,b) => (a.priceEth ?? Infinity) - (b.priceEth ?? Infinity));
  if (sortVal === 'price-desc') data.sort((a,b) => (b.priceEth ?? -1) - (a.priceEth ?? -1));
  if (sortVal === 'date-desc')     data.sort((a,b) => (b.listedAt ?? 0) - (a.listedAt ?? 0));
  if (sortVal === 'date-asc')      data.sort((a,b) => (a.listedAt ?? Infinity) - (b.listedAt ?? Infinity));
  if (sortVal === 'lastsale-desc') data.sort((a,b) => (b.lastSalePrice ?? -1) - (a.lastSalePrice ?? -1));
  if (sortVal === 'lastsale-asc')  data.sort((a,b) => (a.lastSalePrice ?? Infinity) - (b.lastSalePrice ?? Infinity));

  const tbody = document.getElementById('results-tbody');
  tbody.innerHTML = '';

  const table = document.getElementById('results-table');
  if (data.length === 0) {
    table.style.display = 'none';
    document.getElementById('empty-state').style.display = 'block';
    document.getElementById('empty-state').innerHTML = `
      <div class="empty-icon">🔍</div>
      <div class="empty-title">NO RESULTS</div>
      <div class="empty-sub">No tokens match the current filter.</div>
    `;
  } else {
    table.style.display = 'table';
    document.getElementById('empty-state').style.display = 'none';
    data.forEach(entry => tbody.appendChild(buildRow(entry)));
  }
}

// ── Progress helpers ────────────────────────────────────────────────────────
function updateProgress(checked, unclaimed, listed) {
  const pct = ((checked / TOTAL_SUPPLY) * 100).toFixed(1);
  document.getElementById('progress-bar').style.width = pct + '%';
  document.getElementById('prog-checked').textContent = checked.toLocaleString();
  document.getElementById('prog-unclaimed').textContent = unclaimed.toLocaleString();
  document.getElementById('prog-listed').textContent = listed.toLocaleString();
}

function setPhase(msg) {
  document.getElementById('progress-phase').textContent = msg;
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// ── Export / Copy ──────────────────────────────────────────────────────────
document.getElementById('export-csv-btn').addEventListener('click', () => {
  const rows = ["Token ID,Listed,Price (ETH),Marketplace,OpenSea URL"];
  for (const t of allUnclaimed) {
    rows.push([
      t.tokenId,
      t.listed ? "Yes" : "No",
      t.priceEth != null ? t.priceEth.toFixed(4) : "",
      t.marketplace || "",
      `https://opensea.io/assets/ethereum/${CONTRACT}/${t.tokenId}`
    ].join(","));
  }
  const blob = new Blob([rows.join("\n")], { type: "text/csv" });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url; a.download = "degen-toonz-unclaimed.csv";
  a.click(); URL.revokeObjectURL(url);
});

document.getElementById('copy-ids-btn').addEventListener('click', () => {
  const ids = allUnclaimed.map(t => t.tokenId).join(', ');
  navigator.clipboard.writeText(ids);
  const btn = document.getElementById('copy-ids-btn');
  btn.textContent = '✅ COPIED!';
  setTimeout(() => btn.textContent = '📋 COPY IDS', 2000);
});

// ── Controls ────────────────────────────────────────────────────────────────
document.getElementById('start-btn').addEventListener('click', startScan);
document.getElementById('stop-btn').addEventListener('click', () => {
  shouldStop = true;
  document.getElementById('stop-btn').classList.add('hidden');
  document.getElementById('stop-btn-header')?.classList.add('hidden');
  setPhase("STOPPING...");
});

// Header buttons (shown after first scan completes)
document.getElementById('start-btn-header')?.addEventListener('click', startScan);
document.getElementById('stop-btn-header')?.addEventListener('click', () => {
  shouldStop = true;
  document.getElementById('stop-btn').classList.add('hidden');
  document.getElementById('stop-btn-header')?.classList.add('hidden');
  setPhase("STOPPING...");
});

['filter-listing', 'sort-select', 'search-id'].forEach(id => {
  document.getElementById(id).addEventListener('input', () => {
    if (allUnclaimed.length > 0) renderTable();
  });
});
