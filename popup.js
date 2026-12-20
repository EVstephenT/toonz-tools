// ===== CAPTAIN'S TOONZ TOOLS v2.0 — popup.js =====

const CONTRACT           = "0x4D7d2e237D64d1484660b55c0A4cC092fa5e6716";
const DETONATED_CONTRACT = "0xe7908ce48ef4a8dd401d534140a663e9c194b0c2";

// ── Tab Navigation ────────────────────────────────────────────────────────
document.querySelectorAll('.tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
    tab.classList.add('active');
    document.getElementById(`tab-${tab.dataset.tab}`).classList.add('active');
    toonz.storage.session.set({ activeTab: tab.dataset.tab });
  });
});

// ── Utils ─────────────────────────────────────────────────────────────────
function show(id) { document.getElementById(id)?.classList.remove('hidden'); }
function hide(id) { document.getElementById(id)?.classList.add('hidden'); }
function showError(id, msg) {
  const el = document.getElementById(id);
  if (el) { el.textContent = `⚠ ${msg}`; el.classList.remove('hidden'); }
}
function escapeHtml(str) {
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// =====================================
// STATS TAB
// =====================================
document.getElementById('load-stats-btn').addEventListener('click', loadAllStats);
document.getElementById('refresh-stats-btn')?.addEventListener('click', loadAllStats);

function loadAllStats() {
  hide('stats-degen');
  hide('stats-detonated');
  hide('stats-error');
  show('stats-loading');
  document.getElementById('load-stats-btn').disabled = true;

  // Fetch both collections in parallel
  Promise.all([
    new Promise((res, rej) =>
      toonz.runtime.sendMessage({ type: 'FETCH_COLLECTION_STATS' }, r =>
        r?.success ? res(r.data) : rej(new Error(r?.error))
      )
    ),
    new Promise((res, rej) =>
      toonz.runtime.sendMessage({ type: 'FETCH_DETONATED_STATS' }, r =>
        r?.success ? res(r.data) : rej(new Error(r?.error))
      )
    )
  ]).then(([degenData, detData]) => {
    hide('stats-loading');
    document.getElementById('load-stats-btn').disabled = false;
    renderDegenStats(degenData);
    renderDetonatedStats(detData);
    saveStatsState();
  }).catch(err => {
    hide('stats-loading');
    document.getElementById('load-stats-btn').disabled = false;
    showError('stats-error', err.message || 'Failed to fetch stats.');
  });
}

function renderDegenStats(data) {
  const col = data.collections?.[0];
  if (!col) return;

  const floor    = col.floorPrice != null ? Number(col.floorPrice).toFixed(4) + ' ETH' : '—';
  const supply   = col.tokenCount ? Number(col.tokenCount).toLocaleString() : '8,888';
  const owners   = col.ownerCount ? Number(col.ownerCount).toLocaleString() : '—';
  const vol24h   = col.vol24h  != null ? Number(col.vol24h).toFixed(2)  + ' ETH' : '—';
  const sales24h = col.sales24h != null ? String(col.sales24h) : '—';
  const vol7d    = col.vol7d   != null ? Number(col.vol7d).toFixed(2)   + ' ETH' : '—';

  renderStatsGrid('stats-grid-degen', [
    { label: 'FLOOR PRICE', value: floor,    sub: 'Live · OpenSea' },
    { label: 'OWNERS',      value: owners,   sub: 'Unique holders' },
    { label: '24H VOLUME',  value: vol24h,   sub: 'Trading volume' },
    { label: '24H SALES',   value: sales24h, sub: 'Transactions' },
    { label: '7D VOLUME',   value: vol7d,    sub: '7-day volume' },
    { label: 'SUPPLY',      value: supply,   sub: 'Total tokens' },
  ]);
  show('stats-degen');
  document.getElementById('refresh-stats-btn').style.display = '';
  document.getElementById('load-stats-btn').style.display = 'none';
}

function renderDetonatedStats(data) {
  const total = data.total || {};
  const day   = (data.intervals || []).find(i => i.interval === 'one_day') || {};
  const week  = (data.intervals || []).find(i => i.interval === 'seven_day') || {};

  const floor    = total.floor_price    != null ? Number(total.floor_price).toFixed(4) + ' ETH' : '—';
  const owners   = total.num_owners     != null ? Number(total.num_owners).toLocaleString() : '—';
  const vol24h   = day.volume           != null ? Number(day.volume).toFixed(2) + ' ETH' : '—';
  const sales24h = day.sales            != null ? String(day.sales) : '—';
  const vol7d    = week.volume          != null ? Number(week.volume).toFixed(2) + ' ETH' : '—';

  renderStatsGrid('stats-grid-detonated', [
    { label: 'FLOOR PRICE', value: floor,    sub: 'Live · OpenSea' },
    { label: 'OWNERS',      value: owners,   sub: 'Unique holders' },
    { label: '24H VOLUME',  value: vol24h,   sub: 'Trading volume' },
    { label: '24H SALES',   value: sales24h, sub: 'Transactions' },
    { label: '7D VOLUME',   value: vol7d,    sub: '7-day volume' },
    { label: 'SUPPLY',      value: (window.toonzDetCount || 2966).toLocaleString(),  sub: 'Total tokens' },
  ]);
  show('stats-detonated');
}

function renderStatsGrid(gridId, stats) {
  const grid = document.getElementById(gridId);
  grid.innerHTML = '';
  stats.forEach(s => {
    const card = document.createElement('div');
    card.className = 'stat-card';
    card.innerHTML = `<div class="stat-label">${s.label}</div><div class="stat-value">${s.value}</div><div class="stat-sub">${s.sub}</div>`;
    grid.appendChild(card);
  });
}

// =====================================
// SINGLE TOKEN CHECK (v2)
// =====================================
document.getElementById('dyn-single-btn').addEventListener('click', doSingleCheck);
document.getElementById('dyn-single-input').addEventListener('keydown', e => {
  if (e.key === 'Enter') doSingleCheck();
});

function doSingleCheck() {
  const val = document.getElementById('dyn-single-input').value.trim();
  const tokenId = parseInt(val, 10);
  if (isNaN(tokenId) || tokenId < 0 || tokenId > 8887) {
    showError('dyn-single-error', 'Enter a valid OG Toon ID (0–8887).');
    return;
  }

  hide('dyn-single-result');
  hide('dyn-single-error');
  show('dyn-single-loading');
  document.getElementById('dyn-single-status').textContent = 'Checking claim & detonation status...';
  document.getElementById('dyn-single-btn').disabled = true;

  // Fetch: metadata, claim status, and detonation index in parallel
  Promise.all([
    new Promise((res, rej) =>
      toonz.runtime.sendMessage({ type: 'FETCH_TOKEN', tokenId }, r =>
        r?.success ? res(r.data) : rej(new Error(r?.error))
      )
    ),
    new Promise((res, rej) =>
      toonz.runtime.sendMessage({ type: 'CHECK_CLAIM_STATUS', tokenIds: [tokenId] }, r =>
        r?.success ? res(r.data[0]) : rej(new Error(r?.error))
      )
    ),
    new Promise((res) =>
      toonz.runtime.sendMessage({ type: 'GET_DET_INDEX' }, r =>
        res(r?.data || null)
      )
    )
  ]).then(([tokenData, claimStatus, detIndex]) => {
    hide('dyn-single-loading');
    document.getElementById('dyn-single-btn').disabled = false;
    renderSingleResult(tokenData, claimStatus, detIndex, tokenId);
  }).catch(err => {
    hide('dyn-single-loading');
    document.getElementById('dyn-single-btn').disabled = false;
    showError('dyn-single-error', err.message || 'Check failed.');
  });
}

function renderSingleResult(tokenData, claimStatus, detIndex, tokenId) {
  const nft    = tokenData.nft || tokenData;
  const result = document.getElementById('dyn-single-result');

  // Detonation info from index
  const detInfo   = detIndex?.index?.[tokenId] || null;
  const normalId  = detInfo?.normal      ?? null;
  const radioId   = detInfo?.radioactive ?? null;

  // Build the card
  result.className = 'token-check-card';
  result.innerHTML = `
    <div class="tc-header">
      <img class="tc-img" src="${escapeHtml(nft.image_url || '')}"
           onerror="this.src='data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22><rect fill=%22%230d1a1a%22 width=%2280%22 height=%2280%22/><text x=%2240%22 y=%2245%22 text-anchor=%22middle%22 font-size=%2224%22>🎭</text></svg>'"
           alt="" />
      <div class="tc-meta">
        <div class="tc-name">${escapeHtml(nft.name || `TOON #${tokenId}`)}</div>
        <div class="tc-sale" id="tc-sale-${tokenId}">
          ${nft.lastSalePrice != null
            ? `Last sale: ${Number(nft.lastSalePrice).toFixed(4)} ETH${nft.lastSaleDate ? ' · ' + nft.lastSaleDate : ''}`
            : 'No sales recorded'}
        </div>
        <div class="tc-claim ${claimStatus.hasClaimed ? 'claimed' : 'unclaimed'}">
          ${claimStatus.hasClaimed ? '💥 DYNAMITE CLAIMED' : '🧨 DYNAMITE UNCLAIMED'}
        </div>
      </div>
    </div>

    <div class="tc-detonation-row">
      <div class="tc-det-slot" id="tc-normal-slot">
        <div class="tc-det-label">
          🧨 <span class="det-red">NORMAL DETONATION</span>
        </div>
        <div class="tc-det-status" id="tc-normal-status">
          ${detIndex ? (normalId != null ? 'loading...' : '<span class="not-yet">Not Yet</span>') : '<span class="det-index-needed">Build index first</span>'}
        </div>
      </div>
      <div class="tc-det-slot" id="tc-radio-slot">
        <div class="tc-det-label">
          <svg viewBox="0 0 20 20" width="16" height="16" style="vertical-align:middle;margin-right:3px;"><circle cx="10" cy="10" r="2.2" fill="#39ff14"/><path d="M10 7.8 L7.5 3.5 A6.5 6.5 0 0 0 4.5 7.8 Z" fill="#39ff14"/><path d="M10 7.8 L12.5 3.5 A6.5 6.5 0 0 1 15.5 7.8 Z" fill="#39ff14"/><path d="M10 12.2 L5.5 17 A6.5 6.5 0 0 0 14.5 17 Z" fill="#39ff14"/></svg>
          RADIOACTIVE DETONATION
        </div>
        <div class="tc-det-status" id="tc-radio-status">
          ${detIndex ? (radioId != null ? 'loading...' : '<span class="not-yet">Not Yet</span>') : '<span class="det-index-needed">Build index first</span>'}
        </div>
      </div>
    </div>

    <div class="token-links">
      <a class="token-link" href="https://opensea.io/assets/ethereum/${CONTRACT}/${tokenId}" target="_blank">🌊 OpenSea</a>
      <a class="token-link" href="https://etherscan.io/token/${CONTRACT}?a=${tokenId}" target="_blank">🔍 Etherscan</a>
    </div>
  `;

  show('dyn-single-result');

  // Fetch detonated previews if they exist
  if (normalId != null) fetchAndRenderDetPreview(normalId, 'tc-normal-status', 'normal');
  if (radioId  != null) fetchAndRenderDetPreview(radioId,  'tc-radio-status',  'radioactive');
}

function fetchAndRenderDetPreview(detTokenId, slotId, type) {
  toonz.runtime.sendMessage({ type: 'FETCH_DETONATED_PREVIEW', tokenId: detTokenId }, response => {
    const slot = document.getElementById(slotId);
    if (!slot) return;
    if (!response?.success || !response.data) {
      slot.innerHTML = `<span style="color:var(--text-muted);font-size:9px;">Token #${detTokenId}</span>`;
      return;
    }
    const d = response.data;
    slot.innerHTML = `
      <a href="https://opensea.io/assets/ethereum/${DETONATED_CONTRACT}/${detTokenId}" target="_blank" class="det-preview-link">
        <img src="${escapeHtml(d.image_url)}" class="det-preview-img" alt=""
             onerror="this.src='data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 40 40%22><rect fill=%22%230d1a1a%22 width=%2240%22 height=%2240%22/><text x=%2220%22 y=%2225%22 text-anchor=%22middle%22 font-size=%2216%22>💥</text></svg>'" />
        <div class="det-preview-info">
          <div class="det-preview-name">${escapeHtml(d.name)}</div>
          <div class="det-preview-link-label">View on OpenSea ↗</div>
        </div>
      </a>
    `;
  });
}

// =====================================
// WALLET SCANNER
// =====================================
document.getElementById('wallet-scan-btn').addEventListener('click', doWalletScan);
document.getElementById('wallet-input').addEventListener('keydown', e => {
  if (e.key === 'Enter') doWalletScan();
});

function doWalletScan() {
  const addr = document.getElementById('wallet-input').value.trim();
  if (!addr) return;
  if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) {
    showError('wallet-error', 'Please enter a valid Ethereum wallet address (0x...).');
    return;
  }
  hide('wallet-result'); hide('wallet-error'); show('wallet-loading');
  document.getElementById('wallet-status').textContent = 'Finding Toonz in wallet...';
  document.getElementById('wallet-scan-btn').disabled = true;

  toonz.runtime.sendMessage({ type: 'SCAN_WALLET', walletAddress: addr }, response => {
    hide('wallet-loading');
    document.getElementById('wallet-scan-btn').disabled = false;
    if (!response?.success) { showError('wallet-error', response?.error || 'Scan failed.'); return; }
    renderWalletResults(response.data, addr);
  });
}

async function renderWalletResults({ tokenIds, claimStatus }, walletAddr) {
  // Load detonation index for cross-referencing
  const detResp  = await toonz.runtime.sendMessage({ type: 'GET_DET_INDEX' });
  const detIndex = detResp?.data?.index ?? null;
  const container = document.getElementById('wallet-result');
  if (tokenIds.length === 0) {
    container.innerHTML = '<div class="error-state" style="background:rgba(78,205,196,0.08);border-color:rgba(78,205,196,0.3);color:var(--teal);">⚓ No Degen Toonz found in this wallet.</div>';
    show('wallet-result'); return;
  }
  const unclaimed = claimStatus.filter(t => !t.hasClaimed);
  const claimed   = claimStatus.filter(t =>  t.hasClaimed);
  const short     = walletAddr.slice(0,6) + '...' + walletAddr.slice(-4);

  container.innerHTML =
    '<div class="wallet-header">' +
      '<div class="wallet-addr">' + short + '</div>' +
      '<div class="wallet-stats">' +
        '<span class="wallet-stat-total">' + tokenIds.length + ' TOONZ</span>' +
        '<span class="wallet-stat-unclaimed">🧨 ' + unclaimed.length + ' UNCLAIMED</span>' +
        '<span class="wallet-stat-claimed">💥 ' + claimed.length + ' CLAIMED</span>' +
      '</div>' +
    '</div>' +
    '<div class="wallet-actions">' +
      '<button class="btn-secondary" id="wallet-export-btn">⬇ Export CSV</button>' +
      '<button class="btn-secondary" id="wallet-copy-unclaimed-btn">📋 Copy Unclaimed IDs</button>' +
    '</div>' +
    '<div class="dyn-table-wrap" style="max-height:200px;">' +
      '<table class="dyn-table"><thead><tr>' +
        '<th>TOKEN ID</th>' +
        '<th>DYNAMITE</th>' +
        '<th>DETONATION <span style="font-size:8px;color:var(--text-muted);font-family:sans-serif;">(click each for link to OS)</span></th>' +
      '</tr></thead><tbody>' +
      claimStatus.sort((a,b)=>a.tokenId-b.tokenId).map(t => {
        const detInfo  = detIndex ? (detIndex[t.tokenId] || detIndex[String(t.tokenId)] || detIndex[Number(t.tokenId)] || null) : null;
        const normalId = detInfo?.normal      ?? null;
        const radioId  = detInfo?.radioactive ?? null;

        // Build detonation display — show BOTH normal and radio if both exist
        const parts = [];
        if (normalId != null) {
          parts.push('<a href="https://opensea.io/assets/ethereum/'+DETONATED_CONTRACT+'/'+normalId+'" target="_blank" style="color:var(--accent);text-decoration:none;font-family:var(--font-display);font-size:11px;letter-spacing:1px;">🧨 NORMAL</a>');
        }
        if (radioId != null) {
          parts.push('<a href="https://opensea.io/assets/ethereum/'+DETONATED_CONTRACT+'/'+radioId+'" target="_blank" style="color:#39ff14;text-decoration:none;font-family:var(--font-display);font-size:11px;letter-spacing:1px;">☢ RADIO</a>');
        }
        const detDisplay = parts.length > 0
          ? parts.join(' &nbsp; ')
          : '<span style="color:var(--text-muted);font-size:10px;">—</span>';

        return '<tr>' +
          '<td style="font-family:var(--font-display);color:var(--accent2);font-size:13px;">#'+t.tokenId+'</td>' +
          '<td><span class="status-pill '+(t.hasClaimed?'claimed':'unclaimed')+'">'+(t.hasClaimed?'💥 CLAIMED':'🧨 UNCLAIMED')+'</span></td>' +
          '<td>'+detDisplay+'</td>' +
          '</tr>';
      }).join('') +
      '</tbody></table></div>';

  show('wallet-result');

  document.getElementById('wallet-export-btn').addEventListener('click', () => {
    const rows = ['Token ID,Dynamite Status,OpenSea URL'].concat(
      claimStatus.sort((a,b)=>a.tokenId-b.tokenId).map(t =>
        t.tokenId+','+(t.hasClaimed?'Claimed':'Unclaimed')+',https://opensea.io/assets/ethereum/'+CONTRACT+'/'+t.tokenId
      )
    );
    const blob = new Blob([rows.join('\n')], {type:'text/csv'});
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href=url; a.download='toonz-wallet-'+walletAddr.slice(0,8)+'.csv';
    a.click(); URL.revokeObjectURL(url);
  });
  document.getElementById('wallet-copy-unclaimed-btn').addEventListener('click', () => {
    navigator.clipboard.writeText(unclaimed.map(t=>t.tokenId).join(', ')||'none');
    const btn = document.getElementById('wallet-copy-unclaimed-btn');
    btn.textContent='✅ Copied!';
    setTimeout(()=>btn.textContent='📋 Copy Unclaimed IDs',1800);
  });
}

// =====================================
// SET CHECK
// =====================================
document.getElementById('setcheck-btn').addEventListener('click', doSetCheck);
document.getElementById('setcheck-input').addEventListener('keydown', e => {
  if (e.key === 'Enter') doSetCheck();
});

function doSetCheck() {
  const tokenId = parseInt(document.getElementById('setcheck-input').value.trim(), 10);
  if (isNaN(tokenId) || tokenId < 0) { showError('setcheck-error', 'Enter a valid Detonated Toon ID.'); return; }
  hide('setcheck-result'); hide('setcheck-error'); show('setcheck-loading');
  toonz.runtime.sendMessage({ type: 'FETCH_DETONATED', tokenId }, response => {
    hide('setcheck-loading');
    if (!response?.success) { showError('setcheck-error', response?.error || 'Failed to fetch.'); return; }
    renderSetCheck(response.data, tokenId);
  });
}

function renderSetCheck(data, tokenId) {
  const nft    = data.nft || data;
  const traits = nft.traits || [];
  const result = document.getElementById('setcheck-result');

  const isRadio = nft.detonationType?.toLowerCase().includes('radio');
  const detLabel = isRadio
    ? '<svg viewBox="0 0 20 20" width="16" height="16" style="vertical-align:middle;margin-right:3px;"><circle cx="10" cy="10" r="2.2" fill="#39ff14"/><path d="M10 7.8 L7.5 3.5 A6.5 6.5 0 0 0 4.5 7.8 Z" fill="#39ff14"/><path d="M10 7.8 L12.5 3.5 A6.5 6.5 0 0 1 15.5 7.8 Z" fill="#39ff14"/><path d="M10 12.2 L5.5 17 A6.5 6.5 0 0 0 14.5 17 Z" fill="#39ff14"/></svg> <span class="det-red">RADIOACTIVE DETONATION</span>'
    : '💥 <span class="det-red">NORMAL DETONATION</span>';
  const detColor = isRadio ? '#ff6b35' : 'var(--teal)';

  result.className = 'result-box';
  result.innerHTML = `
    <div class="token-header">
      <img class="token-img" src="${escapeHtml(nft.image_url||'')}"
           onerror="this.src='data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22><rect fill=%22%230d1a1a%22 width=%2280%22 height=%2280%22/><text x=%2240%22 y=%2245%22 text-anchor=%22middle%22 font-size=%2224%22>💥</text></svg>'" alt=""/>
      <div class="token-meta">
        <div class="token-name">${escapeHtml(nft.name||`DETONATED #${tokenId}`)}</div>
        <div style="font-family:var(--font-display);font-size:11px;letter-spacing:1px;color:${detColor};margin-top:3px;">${detLabel}</div>
        ${nft.ogToonId!=null
          ? `<div style="margin-top:5px;font-size:10px;">From OG: <a href="https://opensea.io/assets/ethereum/${CONTRACT}/${nft.ogToonId}" target="_blank" style="color:var(--accent2);text-decoration:none;font-family:var(--font-display);font-size:13px;">TOON #${nft.ogToonId} ↗</a></div>`
          : ''}
        <div class="rarity-badge rarity-rare" style="margin-top:4px;">
          ${nft.lastSalePrice!=null ? `Last sale: ${Number(nft.lastSalePrice).toFixed(4)} ETH${nft.lastSaleDate?' · '+nft.lastSaleDate:''}` : 'No sales recorded'}
        </div>
      </div>
      ${nft.ogToonId!=null
        ? '<div id="og-toon-preview-' + tokenId + '" class="tc-det-slot" style="width:80px;flex-shrink:0;"><div class="tc-det-label" style="color:var(--accent2);">OG TOON</div><div id="og-preview-img-' + tokenId + '"><div class="spinner" style="width:14px;height:14px;border-width:2px;margin:8px auto;"></div></div></div>'
        : ''}
    </div>
    <div class="traits-grid">
      ${traits.map(t=>`<div class="trait-card"><div class="trait-type">${escapeHtml(t.trait_type||'TRAIT')}</div><div class="trait-value">${escapeHtml(String(t.value||'—'))}</div></div>`).join('')}
    </div>
    <div class="token-links">
      <a class="token-link" href="https://opensea.io/assets/ethereum/${DETONATED_CONTRACT}/${tokenId}" target="_blank">🌊 OpenSea</a>
      <a class="token-link" href="https://etherscan.io/token/${DETONATED_CONTRACT}?a=${tokenId}" target="_blank">🔍 Etherscan</a>
    </div>
  `;
  show('setcheck-result');

  // Fetch OG Toon image if we have an ogToonId
  if (nft.ogToonId != null) {
    toonz.runtime.sendMessage({ type: 'FETCH_TOKEN', tokenId: nft.ogToonId }, response => {
      const el = document.getElementById(`og-preview-img-${tokenId}`);
      if (!el) return;
      const ogNft = response?.data?.nft || response?.data;
      if (response?.success && ogNft?.image_url) {
        el.innerHTML =
          `<a href="https://opensea.io/assets/ethereum/${CONTRACT}/${nft.ogToonId}" target="_blank">
            <img src="${escapeHtml(ogNft.image_url)}" class="det-preview-img"
                 style="width:60px;height:60px;border-radius:6px;border:1px solid var(--teal-dark);"
                 onerror="this.src='data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 60 60%22><rect fill=%22%230d1a1a%22 width=%2260%22 height=%2260%22/></svg>'" alt="OG Toon"/>
          </a>`;
      } else {
        el.innerHTML = `<div style="font-size:9px;color:var(--text-muted);">—</div>`;
      }
    });
  }
}

// =====================================
// DETONATION INDEX
// =====================================
let detIndexReady = false;

function checkDetIndex() {
  toonz.runtime.sendMessage({ type: 'GET_DET_INDEX' }, response => {
    if (response?.success && response.data) {
      detIndexReady = true;
      const age  = Math.round((Date.now() - response.data.builtAt) / 60000);
      const when = age < 60 ? `${age}m ago` : age < 1440 ? `${Math.round(age/60)}h ago` : `${Math.round(age/1440)}d ago`;
      document.getElementById('det-index-meta').textContent =
        `Index covers ${response.data.fetched?.toLocaleString() || '—'} tokens · built ${when}`;
      document.getElementById('build-det-index-btn').textContent = '↺ REBUILD DETONATION INDEX';
    }
  });
}

document.getElementById('build-det-index-btn').addEventListener('click', () => {
  hide('det-index-error');
  show('det-index-loading');
  document.getElementById('build-det-index-btn').disabled = true;
  document.getElementById('det-index-status').textContent = 'Scanning all <span class="det-red">Detonated Toonz</span>...';
  document.getElementById('det-index-bar').style.width = '0%';

  const poll = setInterval(() => {
    toonz.storage.local.get('detIndexProgress', r => {
      const n = r.detIndexProgress || 0;
      const pct = Math.min(100, Math.round((n / (window.toonzDetCount || 2966)) * 100));
      document.getElementById('det-index-bar').style.width = pct + '%';
      document.getElementById('det-index-pct').textContent = `${n.toLocaleString()} / ${(window.toonzDetCount || 2966).toLocaleString()}`;
      document.getElementById('det-index-status').innerHTML = `Indexing <span class="det-red">Detonated Toonz</span>... ${pct}% complete`;
    });
  }, 800);

  toonz.runtime.sendMessage({ type: 'BUILD_DET_INDEX' }, response => {
    clearInterval(poll);
    hide('det-index-loading');
    document.getElementById('build-det-index-btn').disabled = false;
    if (!response?.success) {
      showError('det-index-error', response?.error || 'Build failed.');
      return;
    }
    detIndexReady = true;
    document.getElementById('build-det-index-btn').textContent = '↺ REBUILD DETONATION INDEX';
    const meta = document.getElementById('det-index-meta');
    meta.textContent = `Index covers ${response.data.fetched?.toLocaleString() || '—'} tokens · just built`;
  });
});

// ── Full Scan ─────────────────────────────────────────────────────────────
document.getElementById('open-fullscan-btn').addEventListener('click', () => {
  toonz.tabs.create({ url: toonz.runtime.getURL('fullscan.html') });
});

// ── Restore state on load ─────────────────────────────────────────────────
function saveStatsState() {
  const degen = document.getElementById('stats-grid-degen');
  const det   = document.getElementById('stats-grid-detonated');
  if (degen && !document.getElementById('stats-degen').classList.contains('hidden')) {
    toonz.storage.session.set({
      statsState: { degenHtml: degen.innerHTML, detHtml: det?.innerHTML || '' }
    });
  }
}

async function restoreOnLoad() {
  const stored = await new Promise(r =>
    toonz.storage.session.get(['activeTab', 'statsState'], r)
  );

  if (stored.activeTab) {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
    const tab     = document.querySelector(`.tab[data-tab="${stored.activeTab}"]`);
    const content = document.getElementById(`tab-${stored.activeTab}`);
    if (tab) tab.classList.add('active');
    if (content) content.classList.add('active');
  }

  if (stored.statsState) {
    document.getElementById('stats-grid-degen').innerHTML     = stored.statsState.degenHtml;
    document.getElementById('stats-grid-detonated').innerHTML = stored.statsState.detHtml;
    show('stats-degen');
    show('stats-detonated');
  }

  checkDetIndex();
}

restoreOnLoad();
