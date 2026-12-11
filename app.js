(() => {
  'use strict';

  const PALETTE = [
    '#2563eb', '#0891b2', '#059669', '#d97706',
    '#7c3aed', '#db2777', '#4f46e5', '#0d9488',
    '#ea580c', '#65a30d', '#0284c7', '#9333ea'
  ];

  // ---------- Pure IPv4 & VLSM Math ----------

  function parseIpv4(ipStr) {
    if (typeof ipStr !== 'string') return null;
    const trimmed = ipStr.trim();
    const parts = trimmed.split('.');
    if (parts.length !== 4) return null;

    let result = 0;
    for (let i = 0; i < 4; i++) {
      if (!/^\d{1,3}$/.test(parts[i])) return null;
      const num = Number(parts[i]);
      if (num < 0 || num > 255) return null;
      result = (result * 256) + num;
    }
    return result >>> 0;
  }

  function intToIpv4(intVal) {
    const u = intVal >>> 0;
    return [
      (u >>> 24) & 255,
      (u >>> 16) & 255,
      (u >>> 8) & 255,
      u & 255
    ].join('.');
  }

  function cidrToMaskInt(prefix) {
    if (prefix <= 0) return 0;
    if (prefix >= 32) return 0xffffffff >>> 0;
    return ((0xffffffff << (32 - prefix)) >>> 0);
  }

  function requiredHostBits(hostsNeeded) {
    let k = 2;
    while (Math.pow(2, k) - 2 < hostsNeeded) {
      k++;
      if (k > 32) return 33;
    }
    return k;
  }

  /**
   * Computes VLSM allocations for a major IPv4 network and list of host requirements.
   * @param {string} baseIpStr - IPv4 address string (e.g. "192.168.10.0")
   * @param {number} baseCidr - CIDR prefix length (e.g. 24)
   * @param {Array<{name: string, hosts: number}>} requests - Subnet host requirements
   */
  function calculateVlsm(baseIpStr, baseCidr, requests) {
    const rawIpInt = parseIpv4(baseIpStr);
    if (rawIpInt === null) {
      return { ok: false, error: 'Please enter a valid IPv4 address (e.g., 192.168.10.0).' };
    }

    if (!Number.isInteger(baseCidr) || baseCidr < 8 || baseCidr > 30) {
      return { ok: false, error: 'CIDR prefix must be an integer between /8 and /30.' };
    }

    if (!Array.isArray(requests) || requests.length === 0) {
      return { ok: false, error: 'Add at least one subnet with a positive host count.' };
    }

    const normalizedRequests = [];
    for (let i = 0; i < requests.length; i++) {
      const req = requests[i];
      const hosts = Number(req.hosts);
      if (!Number.isInteger(hosts) || hosts < 1) {
        return {
          ok: false,
          error: `Subnet "${req.name || `Subnet ${i + 1}`}" must require at least 1 host (whole number).`
        };
      }
      normalizedRequests.push({
        originalIndex: i,
        name: (req.name || '').trim() || `Subnet ${i + 1}`,
        hostsNeeded: hosts
      });
    }

    const baseMaskInt = cidrToMaskInt(baseCidr);
    const baseNetworkInt = (rawIpInt & baseMaskInt) >>> 0;
    const wasAligned = baseNetworkInt !== rawIpInt;
    const totalSpace = Math.pow(2, 32 - baseCidr);
    const networkEndExclusive = baseNetworkInt + totalSpace;

    // Sort descending by hosts needed (standard VLSM rule: largest block first)
    const sorted = [...normalizedRequests].sort((a, b) => {
      if (b.hostsNeeded !== a.hostsNeeded) return b.hostsNeeded - a.hostsNeeded;
      return a.originalIndex - b.originalIndex;
    });

    const subnets = [];
    let currentIp = baseNetworkInt;
    let totalAllocated = 0;

    for (let i = 0; i < sorted.length; i++) {
      const item = sorted[i];
      const hostBits = requiredHostBits(item.hostsNeeded);
      const prefix = 32 - hostBits;

      if (prefix < baseCidr) {
        const maxUsableInMajor = totalSpace - 2;
        return {
          ok: false,
          error: `Subnet "${item.name}" needs ${item.hostsNeeded.toLocaleString()} hosts (requires /${prefix}), which exceeds the entire /${baseCidr} network (max ${maxUsableInMajor.toLocaleString()} usable hosts).`
        };
      }

      const blockSize = Math.pow(2, hostBits);
      totalAllocated += blockSize;

      if (currentIp + blockSize > networkEndExclusive) {
        const totalNeededBlocks = sorted.reduce(
          (sum, r) => sum + Math.pow(2, requiredHostBits(r.hostsNeeded)),
          0
        );
        return {
          ok: false,
          error: `Not enough IP address space in ${intToIpv4(baseNetworkInt)}/${baseCidr}. Required: ${totalNeededBlocks.toLocaleString()} total IPs across ${sorted.length} subnets; Available: ${totalSpace.toLocaleString()} IPs. Try a shorter prefix (e.g. /${Math.max(8, baseCidr - 1)}) or reduce host counts.`
        };
      }

      const maskInt = cidrToMaskInt(prefix);
      const wildcardInt = (~maskInt) >>> 0;
      const networkInt = currentIp >>> 0;
      const firstUsableInt = (currentIp + 1) >>> 0;
      const lastUsableInt = (currentIp + blockSize - 2) >>> 0;
      const broadcastInt = (currentIp + blockSize - 1) >>> 0;
      const usableHosts = blockSize - 2;

      subnets.push({
        name: item.name,
        hostsNeeded: item.hostsNeeded,
        usableHosts,
        blockSize,
        prefix,
        networkAddress: intToIpv4(networkInt),
        subnetMask: intToIpv4(maskInt),
        wildcardMask: intToIpv4(wildcardInt),
        firstUsable: intToIpv4(firstUsableInt),
        lastUsable: intToIpv4(lastUsableInt),
        broadcastAddress: intToIpv4(broadcastInt),
        color: PALETTE[i % PALETTE.length]
      });

      currentIp += blockSize;
    }

    const remainingIps = totalSpace - totalAllocated;

    return {
      ok: true,
      majorNetwork: {
        inputIp: baseIpStr.trim(),
        networkAddress: intToIpv4(baseNetworkInt),
        cidr: baseCidr,
        subnetMask: intToIpv4(baseMaskInt),
        totalSpace,
        wasAligned
      },
      totalAllocated,
      remainingIps,
      remainingStart: remainingIps > 0 ? intToIpv4(currentIp >>> 0) : null,
      remainingEnd: remainingIps > 0 ? intToIpv4((networkEndExclusive - 1) >>> 0) : null,
      utilizationPct: (totalAllocated / totalSpace) * 100,
      subnets
    };
  }

  // Export for Node.js unit testing if loaded in CommonJS
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { parseIpv4, intToIpv4, cidrToMaskInt, requiredHostBits, calculateVlsm };
  }

  // ---------- Browser UI Controller ----------
  if (typeof document === 'undefined') return;

  const els = {
    form: document.getElementById('vlsmForm'),
    baseIp: document.getElementById('baseIp'),
    baseCidr: document.getElementById('baseCidr'),
    networkMetaBanner: document.getElementById('networkMetaBanner'),
    subnetRows: document.getElementById('subnetRows'),
    errorBanner: document.getElementById('errorBanner'),
    btnAddSubnet: document.getElementById('btnAddSubnet'),
    btnReset: document.getElementById('btnReset'),
    btnLoadExample: document.getElementById('btnLoadExample'),
    btnThemeToggle: document.getElementById('btnThemeToggle'),
    themeIcon: document.getElementById('themeIcon'),
    emptyState: document.getElementById('emptyState'),
    resultsContainer: document.getElementById('resultsContainer'),
    statMajorNetwork: document.getElementById('statMajorNetwork'),
    statMajorMask: document.getElementById('statMajorMask'),
    statTotalSpace: document.getElementById('statTotalSpace'),
    statSubnetCount: document.getElementById('statSubnetCount'),
    statAllocated: document.getElementById('statAllocated'),
    statUtilization: document.getElementById('statUtilization'),
    statRemaining: document.getElementById('statRemaining'),
    statRemainingRange: document.getElementById('statRemainingRange'),
    allocationSummaryLabel: document.getElementById('allocationSummaryLabel'),
    allocationBar: document.getElementById('allocationBar'),
    allocationLegend: document.getElementById('allocationLegend'),
    vlsmTableBody: document.getElementById('vlsmTableBody'),
    chkWildcard: document.getElementById('chkWildcard'),
    btnCopyTable: document.getElementById('btnCopyTable'),
    btnExportCsv: document.getElementById('btnExportCsv'),
    toast: document.getElementById('toast')
  };

  let lastResult = null;
  let toastTimer = null;

  function showToast(message) {
    els.toast.textContent = message;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.classList.remove('show');
    }, 2000);
  }

  function populateCidrSelect() {
    const frag = document.createDocumentFragment();
    for (let prefix = 8; prefix <= 30; prefix++) {
      const opt = document.createElement('option');
      opt.value = String(prefix);
      opt.textContent = String(prefix);
      if (prefix === 24) opt.selected = true;
      frag.appendChild(opt);
    }
    els.baseCidr.appendChild(frag);
  }

  function createSubnetRow(name = '', hosts = '') {
    const row = document.createElement('div');
    row.className = 'subnet-row';

    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.className = 'name-input';
    nameInput.placeholder = `Subnet ${els.subnetRows.children.length + 1}`;
    nameInput.value = name;
    nameInput.setAttribute('aria-label', 'Subnet name');

    const hostsInput = document.createElement('input');
    hostsInput.type = 'number';
    hostsInput.className = 'hosts-input';
    hostsInput.min = '1';
    hostsInput.step = '1';
    hostsInput.placeholder = 'Hosts';
    hostsInput.value = hosts !== '' ? String(hosts) : '';
    hostsInput.required = true;
    hostsInput.setAttribute('aria-label', 'Number of hosts needed');

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'btn-remove';
    removeBtn.title = 'Remove subnet';
    removeBtn.setAttribute('aria-label', 'Remove subnet');
    removeBtn.textContent = '×';
    removeBtn.addEventListener('click', () => {
      if (els.subnetRows.children.length > 1) {
        row.remove();
        updateRemoveButtons();
      }
    });

    row.append(nameInput, hostsInput, removeBtn);
    els.subnetRows.appendChild(row);
    updateRemoveButtons();
    return { row, nameInput, hostsInput };
  }

  function updateRemoveButtons() {
    const rows = els.subnetRows.querySelectorAll('.subnet-row');
    const disable = rows.length <= 1;
    rows.forEach((r) => {
      const btn = r.querySelector('.btn-remove');
      if (btn) btn.disabled = disable;
    });
  }

  function setError(message) {
    if (!message) {
      els.errorBanner.textContent = '';
      els.errorBanner.classList.add('hidden');
    } else {
      els.errorBanner.textContent = message;
      els.errorBanner.classList.remove('hidden');
    }
  }

  function setInfoBanner(message) {
    if (!message) {
      els.networkMetaBanner.textContent = '';
      els.networkMetaBanner.classList.add('hidden');
    } else {
      els.networkMetaBanner.textContent = message;
      els.networkMetaBanner.classList.remove('hidden');
    }
  }

  // Handle pasting "192.168.10.0/24" directly into the IP field
  function handleBaseIpInput() {
    const val = els.baseIp.value.trim();
    const match = val.match(/^(\d{1,3}(?:\.\d{1,3}){3})\s*\/\s*(\d{1,2})$/);
    if (match) {
      const [, ipPart, cidrPart] = match;
      const cidrNum = Number(cidrPart);
      if (cidrNum >= 8 && cidrNum <= 30) {
        els.baseIp.value = ipPart;
        els.baseCidr.value = String(cidrNum);
      }
    }
  }

  function copyToClipboard(text, label) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        showToast(`Copied ${label || text}`);
      }).catch(() => fallbackCopy(text, label));
    } else {
      fallbackCopy(text, label);
    }
  }

  function fallbackCopy(text, label) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showToast(`Copied ${label || text}`);
    } catch (_) {
      showToast('Copy failed');
    }
    document.body.removeChild(ta);
  }

  function makeCopyCell(text, extraHtml = '') {
    const td = document.createElement('td');
    td.className = 'mono';
    const span = document.createElement('span');
    span.className = 'copyable';
    span.title = 'Click to copy';
    span.textContent = text;
    span.addEventListener('click', () => copyToClipboard(text));
    td.appendChild(span);
    if (extraHtml) {
      td.insertAdjacentHTML('beforeend', extraHtml);
    }
    return td;
  }

  function renderResults(res) {
    lastResult = res;
    els.emptyState.classList.add('hidden');
    els.resultsContainer.classList.remove('hidden');

    if (res.majorNetwork.wasAligned) {
      setInfoBanner(
        `Aligned ${res.majorNetwork.inputIp}/${res.majorNetwork.cidr} to its network boundary: ${res.majorNetwork.networkAddress}/${res.majorNetwork.cidr}.`
      );
    } else {
      setInfoBanner('');
    }

    // Summary stats
    els.statMajorNetwork.textContent = `${res.majorNetwork.networkAddress}/${res.majorNetwork.cidr}`;
    els.statMajorMask.textContent = `Mask: ${res.majorNetwork.subnetMask}`;

    els.statTotalSpace.textContent = `${res.majorNetwork.totalSpace.toLocaleString()} IPs`;
    els.statSubnetCount.textContent = `${res.subnets.length} subnet${res.subnets.length === 1 ? '' : 's'} allocated`;

    els.statAllocated.textContent = `${res.totalAllocated.toLocaleString()} IPs`;
    els.statUtilization.textContent = `${res.utilizationPct.toFixed(1)}% of address space`;

    els.statRemaining.textContent = `${res.remainingIps.toLocaleString()} IPs`;
    els.statRemainingRange.textContent = res.remainingIps > 0
      ? `${res.remainingStart} – ${res.remainingEnd}`
      : '100% allocated';

    // Allocation bar
    els.allocationSummaryLabel.textContent = `${res.totalAllocated.toLocaleString()} / ${res.majorNetwork.totalSpace.toLocaleString()} IPs used`;
    els.allocationBar.innerHTML = '';
    els.allocationLegend.innerHTML = '';

    res.subnets.forEach((s) => {
      const pct = (s.blockSize / res.majorNetwork.totalSpace) * 100;
      const seg = document.createElement('div');
      seg.className = 'alloc-segment';
      seg.style.width = `${pct}%`;
      seg.style.backgroundColor = s.color;
      seg.title = `${s.name}: ${s.networkAddress}/${s.prefix} (${s.blockSize.toLocaleString()} IPs, ${pct.toFixed(1)}%)`;
      els.allocationBar.appendChild(seg);

      const legendItem = document.createElement('span');
      legendItem.className = 'legend-item';
      legendItem.innerHTML = `<span class="legend-swatch" style="background:${s.color}"></span><span>${escapeHtml(s.name)} <span class="mono">(/${s.prefix})</span></span>`;
      els.allocationLegend.appendChild(legendItem);
    });

    if (res.remainingIps > 0) {
      const remPct = (res.remainingIps / res.majorNetwork.totalSpace) * 100;
      const remSeg = document.createElement('div');
      remSeg.className = 'alloc-segment unallocated';
      remSeg.style.width = `${remPct}%`;
      remSeg.title = `Unallocated: ${res.remainingIps.toLocaleString()} IPs (${remPct.toFixed(1)}%)`;
      els.allocationBar.appendChild(remSeg);

      const remLegend = document.createElement('span');
      remLegend.className = 'legend-item';
      remLegend.innerHTML = `<span class="legend-swatch unallocated"></span><span>Unallocated (${res.remainingIps.toLocaleString()} IPs)</span>`;
      els.allocationLegend.appendChild(remLegend);
    }

    // Table rows
    const showWildcard = els.chkWildcard.checked;
    els.vlsmTableBody.innerHTML = '';

    res.subnets.forEach((s) => {
      const tr = document.createElement('tr');

      // Subnet Name
      const tdName = document.createElement('td');
      tdName.innerHTML = `<span class="subnet-name-cell"><span class="subnet-dot" style="background:${s.color}"></span>${escapeHtml(s.name)}</span>`;
      tr.appendChild(tdName);

      // Hosts Needed
      const tdNeeded = document.createElement('td');
      tdNeeded.className = 'num mono';
      tdNeeded.textContent = s.hostsNeeded.toLocaleString();
      tr.appendChild(tdNeeded);

      // Usable Hosts
      const tdUsable = document.createElement('td');
      tdUsable.className = 'num mono';
      const eff = Math.round((s.hostsNeeded / s.usableHosts) * 100);
      tdUsable.innerHTML = `${s.usableHosts.toLocaleString()}<span class="efficiency-badge">(${eff}%)</span>`;
      tr.appendChild(tdUsable);

      // Network Address + CIDR
      const tdNet = makeCopyCell(s.networkAddress, `<span class="cidr-pill">/${s.prefix}</span>`);
      tr.appendChild(tdNet);

      // Subnet Mask
      tr.appendChild(makeCopyCell(s.subnetMask));

      // Wildcard Mask
      const tdWildcard = makeCopyCell(s.wildcardMask);
      tdWildcard.classList.add('wildcard-col');
      if (!showWildcard) tdWildcard.classList.add('hidden');
      tr.appendChild(tdWildcard);

      // First Usable
      tr.appendChild(makeCopyCell(s.firstUsable));

      // Last Usable
      tr.appendChild(makeCopyCell(s.lastUsable));

      // Broadcast Address
      tr.appendChild(makeCopyCell(s.broadcastAddress));

      els.vlsmTableBody.appendChild(tr);
    });

    syncWildcardVisibility();
  }

  function syncWildcardVisibility() {
    const show = els.chkWildcard.checked;
    document.querySelectorAll('.wildcard-col').forEach((el) => {
      el.classList.toggle('hidden', !show);
    });
  }

  function escapeHtml(str) {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function runCalculation() {
    setError('');
    setInfoBanner('');
    handleBaseIpInput();

    const baseIp = els.baseIp.value.trim();
    const baseCidr = Number(els.baseCidr.value);
    const rows = Array.from(els.subnetRows.querySelectorAll('.subnet-row'));

    const requests = rows.map((row, idx) => ({
      name: row.querySelector('.name-input').value.trim() || `Subnet ${idx + 1}`,
      hosts: Number(row.querySelector('.hosts-input').value)
    }));

    const result = calculateVlsm(baseIp, baseCidr, requests);
    if (!result.ok) {
      setError(result.error);
      return;
    }

    renderResults(result);
  }

  function loadExample() {
    els.baseIp.value = '192.168.10.0';
    els.baseCidr.value = '24';
    els.subnetRows.innerHTML = '';

    const sampleSubnets = [
      { name: 'Engineering', hosts: 100 },
      { name: 'Sales & Marketing', hosts: 50 },
      { name: 'IT Operations', hosts: 25 },
      { name: 'Management', hosts: 10 },
      { name: 'WAN Link A', hosts: 2 },
      { name: 'WAN Link B', hosts: 2 }
    ];

    sampleSubnets.forEach((s) => createSubnetRow(s.name, s.hosts));
    runCalculation();
  }

  function resetForm() {
    els.baseIp.value = '192.168.1.0';
    els.baseCidr.value = '24';
    els.subnetRows.innerHTML = '';
    createSubnetRow('Subnet 1', '');
    createSubnetRow('Subnet 2', '');
    setError('');
    setInfoBanner('');
    lastResult = null;
    els.resultsContainer.classList.add('hidden');
    els.emptyState.classList.remove('hidden');
  }

  function buildExportRows(includeWildcard) {
    const headers = [
      'Subnet',
      'Hosts Needed',
      'Usable Hosts',
      'Network Address',
      'CIDR',
      'Subnet Mask',
      ...(includeWildcard ? ['Wildcard Mask'] : []),
      'First Usable',
      'Last Usable',
      'Broadcast Address'
    ];

    const dataRows = lastResult.subnets.map((s) => [
      s.name,
      s.hostsNeeded,
      s.usableHosts,
      s.networkAddress,
      `/${s.prefix}`,
      s.subnetMask,
      ...(includeWildcard ? [s.wildcardMask] : []),
      s.firstUsable,
      s.lastUsable,
      s.broadcastAddress
    ]);

    return { headers, dataRows };
  }

  function handleCopyTable() {
    if (!lastResult) return;
    const { headers, dataRows } = buildExportRows(els.chkWildcard.checked);
    const tsv = [headers, ...dataRows].map((r) => r.join('\t')).join('\n');
    copyToClipboard(tsv, 'table to clipboard');
  }

  function handleExportCsv() {
    if (!lastResult) return;
    const { headers, dataRows } = buildExportRows(els.chkWildcard.checked);
    const csvEscape = (v) => `"${String(v).replace(/"/g, '""')}"`;
    const csv = [headers, ...dataRows].map((r) => r.map(csvEscape).join(',')).join('\r\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vlsm-${lastResult.majorNetwork.networkAddress}-${lastResult.majorNetwork.cidr}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Exported CSV file');
  }

  // Theme management
  function initTheme() {
    const saved = localStorage.getItem('vlsm-theme');
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const theme = saved || (prefersDark ? 'dark' : 'light');
    applyTheme(theme);
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    els.themeIcon.textContent = theme === 'dark' ? '☀️' : '🌙';
    localStorage.setItem('vlsm-theme', theme);
  }

  // Event wiring
  populateCidrSelect();
  initTheme();

  els.baseIp.addEventListener('input', () => {
    setInfoBanner('');
    handleBaseIpInput();
  });
  els.baseIp.addEventListener('blur', handleBaseIpInput);
  els.baseCidr.addEventListener('change', () => setInfoBanner(''));

  els.btnAddSubnet.addEventListener('click', () => {
    const { hostsInput } = createSubnetRow();
    hostsInput.focus();
  });

  els.btnReset.addEventListener('click', resetForm);
  els.btnLoadExample.addEventListener('click', loadExample);

  els.btnThemeToggle.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    applyTheme(current === 'dark' ? 'light' : 'dark');
  });

  els.chkWildcard.addEventListener('change', syncWildcardVisibility);
  els.btnCopyTable.addEventListener('click', handleCopyTable);
  els.btnExportCsv.addEventListener('click', handleExportCsv);

  els.form.addEventListener('submit', (e) => {
    e.preventDefault();
    runCalculation();
  });

  // Start with the sample network pre-loaded so the user immediately sees a working VLSM table
  loadExample();
})();
