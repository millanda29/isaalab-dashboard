/* ==========================================================================
   ISAALAB Dashboard — Client Application
   Lucide Icons + Chart.js Live Telemetry + Optimized Polling
   ========================================================================== */

const i18n = {
    es: {
        tabOverview: 'Resumen', tabControl: 'Control', tabProcesses: 'Procesos',
        tabPorts: 'Puertos', tabServices: 'Servicios', logout: 'Salir',
        cpu: 'CPU', ram: 'RAM', disk: 'DISCO',
        liveTelemetry: 'Telemetría en tiempo real', systemInfo: 'Información del host',
        containers: 'Contenedores Docker', networks: 'Redes', images: 'Imágenes y Disco', prune: 'Limpiar',
        filterAll: 'Todos', filterRunning: 'Activos', filterStopped: 'Detenidos', filterAlerts: 'Alertas',
        name: 'Contenedor / Imagen', statusCol: 'Estado', ports: 'Puertos', actions: 'Acciones',
        loading: 'Cargando...', error: 'Error al cargar datos', online: 'En línea', offline: 'Sin conexión',
        noContainers: 'No hay contenedores para mostrar',
        openPorts: 'Puertos abiertos (TCP / UDP)', systemdServices: 'Servicios systemd',
        searchPlaceholder: 'Buscar contenedor, imagen o puerto...'
    },
    en: {
        tabOverview: 'Overview', tabControl: 'Control', tabProcesses: 'Processes',
        tabPorts: 'Ports', tabServices: 'Services', logout: 'Logout',
        cpu: 'CPU', ram: 'RAM', disk: 'DISK',
        liveTelemetry: 'Live Telemetry', systemInfo: 'Host Information',
        containers: 'Docker Containers', networks: 'Networks', images: 'Images & Disk', prune: 'Prune',
        filterAll: 'All', filterRunning: 'Running', filterStopped: 'Stopped', filterAlerts: 'Alerts',
        name: 'Container / Image', statusCol: 'Status', ports: 'Ports', actions: 'Actions',
        loading: 'Loading...', error: 'Failed to load data', online: 'Online', offline: 'Offline',
        noContainers: 'No containers to display',
        openPorts: 'Open Ports (TCP / UDP)', systemdServices: 'Systemd Services',
        searchPlaceholder: 'Search container, image, or port...'
    }
};

let currentLang = localStorage.getItem('isaalab_lang') || 'es';
let currentTheme = localStorage.getItem('isaalab_theme') || 'dark';
let authToken = sessionStorage.getItem('dashAuth') || null;
let activeTab = 'resumen';

let refreshIntervalMs = 5000;
let autoRefreshPaused = false;
let refreshTimer = null;

let telemetryChart = null;
const telemetryHistory = { labels: [], cpu: [], mem: [] };

let containerData = null;
let containerStatsMap = {};
let containerFilter = 'all';
let allGroupsCollapsed = false;

let cachedProcesses = [];
let processSort = 'cpu';
let cachedPorts = [];
let cachedServices = [];
let serviceFilter = 'all';
let cachedImages = [];

let currentLogId = null;
let logTail = 100;
let rawLogLines = [];
let logFollowTimer = null;

let execTargetId = null;
let wifiTargetSsid = null;
let aptTimer = null;

let dialogResolver = null;
let dialogExpectedText = null;

const RING_CIRCUMFERENCE = 175.93; // 2 * PI * 28

function t(key) {
    return (i18n[currentLang] && i18n[currentLang][key]) || key;
}

function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
        window.lucide.createIcons();
    }
}

/* ==================== THEME & LANGUAGE ==================== */

function applyTheme() {
    document.body.classList.toggle('light', currentTheme === 'light');
    const iconEl = document.getElementById('themeIcon');
    if (iconEl) {
        iconEl.setAttribute('data-lucide', currentTheme === 'light' ? 'moon' : 'sun');
    }
    refreshIcons();
    updateChartTheme();
}

function toggleTheme() {
    currentTheme = currentTheme === 'light' ? 'dark' : 'light';
    localStorage.setItem('isaalab_theme', currentTheme);
    applyTheme();
}

function applyLang() {
    document.getElementById('langLabel').textContent = currentLang.toUpperCase();
    document.querySelectorAll('[data-i18n]').forEach(el => {
        const k = el.dataset.i18n;
        el.textContent = t(k);
    });
    const search = document.getElementById('searchInput');
    if (search) search.placeholder = t('searchPlaceholder');
}

function toggleLang() {
    currentLang = currentLang === 'es' ? 'en' : 'es';
    localStorage.setItem('isaalab_lang', currentLang);
    applyLang();
}

/* ==================== TOAST & CLIPBOARD ==================== */

function toast(msg, type = 'info') {
    const container = document.getElementById('toastContainer');
    const el = document.createElement('div');
    const iconName = type === 'success' ? 'check-circle-2' : type === 'error' ? 'x-circle' : 'info';
    el.className = 'toast ' + type;
    el.innerHTML = `<i data-lucide="${iconName}"></i><span>${escapeHtml(msg)}</span>`;
    container.appendChild(el);
    refreshIcons();
    setTimeout(() => {
        el.classList.add('out');
        setTimeout(() => el.remove(), 240);
    }, 3400);
}

async function copyText(text) {
    if (!text) return;
    try {
        await navigator.clipboard.writeText(text);
        toast('Copiado al portapapeles', 'success');
    } catch {
        toast('No se pudo copiar automáticamente', 'error');
    }
}

/* ==================== MODALS & IN-APP DIALOG ==================== */

function openModal(id) {
    const m = document.getElementById(id);
    if (m) m.classList.add('open');
    refreshIcons();
}

function closeModal(id) {
    const m = document.getElementById(id);
    if (m) m.classList.remove('open');
    if (id === 'logModal') stopLogFollow();
}

window.addEventListener('click', (e) => {
    if (e.target.classList.contains('modal') && e.target.id !== 'loginModal') {
        if (e.target.id === 'dialogModal') {
            resolveDialog(false);
        } else {
            closeModal(e.target.id);
        }
    }
});

window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        const openModals = document.querySelectorAll('.modal.open:not(#loginModal)');
        if (openModals.length) {
            const top = openModals[openModals.length - 1];
            if (top.id === 'dialogModal') resolveDialog(false);
            else closeModal(top.id);
        }
    }
});

function showDialog({ title, message, icon = 'alert-triangle', okLabel = 'Confirmar', okClass = 'btn-primary', infoOnly = false, expectText = null }) {
    return new Promise((resolve) => {
        dialogResolver = resolve;
        dialogExpectedText = expectText;
        document.getElementById('dialogTitle').innerHTML = `<i data-lucide="${icon}"></i> <span>${escapeHtml(title)}</span>`;
        document.getElementById('dialogMessage').textContent = message;

        const promptWrap = document.getElementById('dialogPromptWrap');
        const promptInput = document.getElementById('dialogPromptInput');
        if (expectText) {
            promptWrap.style.display = 'block';
            promptInput.value = '';
            promptInput.placeholder = `Escribe ${expectText} para confirmar`;
            setTimeout(() => promptInput.focus(), 60);
        } else {
            promptWrap.style.display = 'none';
        }

        const cancelBtn = document.getElementById('dialogCancelBtn');
        const okBtn = document.getElementById('dialogOkBtn');
        cancelBtn.style.display = infoOnly ? 'none' : '';
        okBtn.textContent = infoOnly ? 'Entendido' : okLabel;
        okBtn.className = 'btn ' + (infoOnly ? 'btn-primary' : okClass);

        openModal('dialogModal');
    });
}

function resolveDialog(confirmed) {
    if (!dialogResolver) {
        closeModal('dialogModal');
        return;
    }
    if (confirmed && dialogExpectedText) {
        const typed = document.getElementById('dialogPromptInput').value.trim();
        if (typed !== dialogExpectedText) {
            toast(`Debes escribir "${dialogExpectedText}" para continuar`, 'error');
            return;
        }
    }
    const fn = dialogResolver;
    dialogResolver = null;
    dialogExpectedText = null;
    closeModal('dialogModal');
    fn(confirmed);
}

/* ==================== AUTH & API ==================== */

async function apiFetch(url, opts = {}) {
    const o = { ...opts, headers: { ...(opts.headers || {}) } };
    if (authToken) o.headers['Authorization'] = 'Basic ' + authToken;
    const res = await fetch(url, o);
    if (res.status === 401) {
        authToken = null;
        sessionStorage.removeItem('dashAuth');
        document.getElementById('logoutBtn').style.display = 'none';
        stopRefreshLoop();
        showLogin('La sesión expiró, vuelve a iniciar sesión');
        throw new Error('Unauthorized');
    }
    return res;
}

function showLogin(msg) {
    document.getElementById('loginError').textContent = msg || '';
    openModal('loginModal');
    setTimeout(() => document.getElementById('loginUser').focus(), 50);
}

function toggleLoginPassword() {
    const input = document.getElementById('loginPass');
    const icon = document.getElementById('loginPassIcon');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    icon.setAttribute('data-lucide', show ? 'eye-off' : 'eye');
    refreshIcons();
}

async function doLogin() {
    const u = document.getElementById('loginUser').value.trim();
    const p = document.getElementById('loginPass').value;
    const errEl = document.getElementById('loginError');
    errEl.textContent = '';
    if (!u || !p) {
        errEl.textContent = 'Ingresa usuario y contraseña';
        return;
    }
    authToken = btoa(u + ':' + p);
    try {
        const res = await apiFetch('/api/system');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        sessionStorage.setItem('dashAuth', authToken);
        closeModal('loginModal');
        document.getElementById('loginPass').value = '';
        toast('Sesión iniciada correctamente', 'success');
        startApp();
    } catch {
        authToken = null;
        errEl.textContent = 'Credenciales incorrectas';
    }
}

function doLogout() {
    authToken = null;
    sessionStorage.removeItem('dashAuth');
    stopRefreshLoop();
    document.getElementById('logoutBtn').style.display = 'none';
    document.getElementById('loginUser').value = '';
    document.getElementById('loginPass').value = '';
    showLogin('Sesión cerrada');
}

/* ==================== AUTO-REFRESH LOOP ==================== */

function startApp() {
    document.getElementById('logoutBtn').style.display = '';
    initTelemetryChart();
    loadIp();
    loadSystemDetails();
    refreshActiveData();
    startRefreshLoop();
}

function startRefreshLoop() {
    stopRefreshLoop();
    if (autoRefreshPaused || refreshIntervalMs <= 0) return;
    refreshTimer = setInterval(() => {
        if (!document.hidden && authToken) {
            refreshActiveData();
        }
    }, refreshIntervalMs);
}

function stopRefreshLoop() {
    if (refreshTimer) {
        clearInterval(refreshTimer);
        refreshTimer = null;
    }
}

function toggleAutoRefresh() {
    autoRefreshPaused = !autoRefreshPaused;
    const btn = document.getElementById('autoRefreshToggle');
    btn.innerHTML = `<i data-lucide="${autoRefreshPaused ? 'play' : 'pause'}"></i>`;
    btn.title = autoRefreshPaused ? 'Reanudar auto-actualización' : 'Pausar auto-actualización';
    refreshIcons();
    if (autoRefreshPaused) {
        stopRefreshLoop();
        toast('Auto-actualización pausada', 'info');
    } else {
        startRefreshLoop();
        refreshActiveData();
        toast('Auto-actualización activa', 'success');
    }
}

function setRefreshInterval(val) {
    refreshIntervalMs = parseInt(val, 10) || 0;
    if (refreshIntervalMs === 0) {
        stopRefreshLoop();
    } else {
        autoRefreshPaused = false;
        document.getElementById('autoRefreshToggle').innerHTML = '<i data-lucide="pause"></i>';
        refreshIcons();
        startRefreshLoop();
    }
}

async function manualRefresh() {
    const btn = document.getElementById('manualRefreshBtn');
    btn.classList.add('spinning');
    await refreshActiveData();
    setTimeout(() => btn.classList.remove('spinning'), 350);
}

async function refreshActiveData() {
    if (activeTab === 'resumen') {
        await Promise.all([loadSystem(), loadContainers(), loadStats()]);
    } else if (activeTab === 'monitor') {
        await Promise.all([loadSystem(), loadPowerStatus(), loadKeyboardStatus(), loadAptStatus()]);
    } else if (activeTab === 'procesos') {
        await Promise.all([loadSystem(), loadProcesses()]);
    } else if (activeTab === 'puertos') {
        await Promise.all([loadSystem(), loadPorts()]);
    } else if (activeTab === 'servicios') {
        await Promise.all([loadSystem(), loadServices()]);
    } else if (activeTab === 'wifi') {
        await Promise.all([loadSystem(), loadWifiStatus(), loadWifiConnections()]);
    }
}

function switchTab(id) {
    activeTab = id;
    document.querySelectorAll('.nav-tab').forEach(tab => tab.classList.toggle('active', tab.dataset.tab === id));
    document.querySelectorAll('.tab-panel').forEach(panel => panel.classList.toggle('active', panel.id === 'tab-' + id));
    if (id === 'procesos') loadProcesses();
    if (id === 'puertos') loadPorts();
    if (id === 'servicios') loadServices();
    if (id === 'wifi') { loadWifiStatus(); loadWifiConnections(); }
    if (id === 'monitor') { loadPowerStatus(); loadKeyboardStatus(); loadAptStatus(); }
}

/* ==================== TELEMETRY CHART & SYSTEM INFO ==================== */

function initTelemetryChart() {
    const canvas = document.getElementById('telemetryChart');
    if (!canvas || telemetryChart) return;
    const ctx = canvas.getContext('2d');

    const cpuGrad = ctx.createLinearGradient(0, 0, 0, 180);
    cpuGrad.addColorStop(0, 'rgba(56, 189, 248, 0.28)');
    cpuGrad.addColorStop(1, 'rgba(56, 189, 248, 0.0)');

    const memGrad = ctx.createLinearGradient(0, 0, 0, 180);
    memGrad.addColorStop(0, 'rgba(34, 197, 94, 0.25)');
    memGrad.addColorStop(1, 'rgba(34, 197, 94, 0.0)');

    telemetryChart = new Chart(ctx, {
        type: 'line',
        data: {
            labels: telemetryHistory.labels,
            datasets: [
                {
                    label: 'CPU %',
                    data: telemetryHistory.cpu,
                    borderColor: '#38bdf8',
                    backgroundColor: cpuGrad,
                    borderWidth: 2,
                    fill: true,
                    tension: 0.35,
                    pointRadius: 0,
                    pointHoverRadius: 4
                },
                {
                    label: 'RAM %',
                    data: telemetryHistory.mem,
                    borderColor: '#22c55e',
                    backgroundColor: memGrad,
                    borderWidth: 2,
                    fill: true,
                    tension: 0.35,
                    pointRadius: 0,
                    pointHoverRadius: 4
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            animation: { duration: 300 },
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: 'rgba(15, 23, 42, 0.92)',
                    titleColor: '#f1f5f9',
                    bodyColor: '#cbd5e1',
                    borderColor: 'rgba(148,163,184,0.2)',
                    borderWidth: 1,
                    padding: 10,
                    callbacks: {
                        label: (ctx) => `${ctx.dataset.label}: ${ctx.parsed.y.toFixed(1)}%`
                    }
                }
            },
            scales: {
                x: {
                    grid: { display: false },
                    ticks: { color: '#64748b', maxTicksLimit: 6, font: { size: 10, family: 'JetBrains Mono' } }
                },
                y: {
                    min: 0,
                    max: 100,
                    grid: { color: 'rgba(148, 163, 184, 0.1)' },
                    ticks: {
                        color: '#64748b',
                        stepSize: 25,
                        font: { size: 10, family: 'JetBrains Mono' },
                        callback: (v) => v + '%'
                    }
                }
            }
        }
    });
    updateChartTheme();
}

function updateChartTheme() {
    if (!telemetryChart) return;
    const tickColor = currentTheme === 'light' ? '#64748b' : '#64748b';
    const gridColor = currentTheme === 'light' ? 'rgba(15, 23, 42, 0.07)' : 'rgba(148, 163, 184, 0.1)';
    telemetryChart.options.scales.x.ticks.color = tickColor;
    telemetryChart.options.scales.y.ticks.color = tickColor;
    telemetryChart.options.scales.y.grid.color = gridColor;
    telemetryChart.update('none');
}

function pushTelemetryPoint(cpu, mem) {
    const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    telemetryHistory.labels.push(now);
    telemetryHistory.cpu.push(cpu);
    telemetryHistory.mem.push(mem);
    if (telemetryHistory.labels.length > 30) {
        telemetryHistory.labels.shift();
        telemetryHistory.cpu.shift();
        telemetryHistory.mem.shift();
    }
    if (telemetryChart) telemetryChart.update('none');
}

function setGauge(circleId, textId, percent, color) {
    const clamped = Math.max(0, Math.min(100, percent || 0));
    const circle = document.getElementById(circleId);
    const text = document.getElementById(textId);
    if (text) text.textContent = clamped.toFixed(1) + '%';
    if (circle) {
        circle.style.strokeDashoffset = (RING_CIRCUMFERENCE - (clamped / 100) * RING_CIRCUMFERENCE).toFixed(2);
        circle.style.stroke = color;
    }
}

function formatGiB(bytes) {
    return (bytes / 1073741824).toFixed(1) + ' GiB';
}

function formatCompactUptime(uptimeStr) {
    if (!uptimeStr) return '—';
    const d = uptimeStr.match(/(\d+)\s*day/);
    const h = uptimeStr.match(/(\d+)\s*hour/);
    const m = uptimeStr.match(/(\d+)\s*min/);
    const parts = [];
    if (d) parts.push(d[1] + 'd');
    if (h) parts.push(h[1] + 'h');
    if (!d && m) parts.push(m[1] + 'm');
    return parts.length ? parts.join(' ') : uptimeStr.split(',')[0];
}

async function loadSystem() {
    const statusPill = document.getElementById('serverStatus');
    const statusText = document.getElementById('serverStatusText');
    try {
        const res = await apiFetch('/api/system');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const info = await res.json();
        if (info.error) throw new Error(info.error);

        const cpu = info.cpuPercent || 0;
        const mem = info.memoryPercent || 0;
        const disk = info.diskPercent || 0;

        setGauge('cpuCircle', 'cpuText', cpu, cpu > 80 ? '#ef4444' : cpu > 55 ? '#eab308' : '#38bdf8');
        setGauge('memCircle', 'memText', mem, mem > 85 ? '#ef4444' : mem > 65 ? '#eab308' : '#22c55e');
        setGauge('diskCircle', 'diskText', disk, disk > 85 ? '#ef4444' : disk > 70 ? '#eab308' : '#a78bfa');

        document.getElementById('cpuDetail').textContent = `Load: ${info.loadAvg || '—'} · ${info.cpuCores || '?'} cores`;
        document.getElementById('memDetail').textContent = `${formatGiB(info.memoryUsed)} / ${formatGiB(info.memoryTotal)}`;
        document.getElementById('diskDetail').textContent = `${formatGiB(info.diskUsed)} / ${formatGiB(info.diskTotal)}`;
        document.getElementById('uptimeText').textContent = formatCompactUptime(info.uptime);
        document.getElementById('uptimeDetail').textContent = info.uptime || '—';

        const swapBadge = document.getElementById('swapBadge');
        if (swapBadge) {
            const swapPct = (info.swapPercent || 0).toFixed(0);
            swapBadge.textContent = `Swap: ${swapPct}% (${formatGiB(info.swapUsed || 0)})`;
        }

        statusPill.classList.remove('offline');
        statusText.textContent = t('online');

        pushTelemetryPoint(cpu, mem);
    } catch {
        statusPill.classList.add('offline');
        statusText.textContent = t('offline');
    }
}

async function loadIp() {
    try {
        const res = await apiFetch('/api/system/ip');
        if (!res.ok) return;
        const data = await res.json();
        const local = (data.local && data.local !== 'unknown') ? data.local : (data.hostname || window.location.hostname);
        const label = data.hostname ? `${data.hostname} · ${local}` : local;
        const ipChip = document.getElementById('serverIp');
        ipChip.dataset.copy = local;
        document.getElementById('serverIpText').textContent = label;

        const ts = (data.tailscale || '').trim();
        const tsChip = document.getElementById('tailscaleIp');
        if (ts) {
            tsChip.style.display = '';
            tsChip.dataset.copy = ts;
            document.getElementById('tailscaleIpText').textContent = 'TS ' + ts;
        }
    } catch {}
}

async function loadSystemDetails() {
    try {
        const res = await apiFetch('/api/system/details');
        if (!res.ok) return;
        const d = await res.json();
        const rows = [
            ['server', 'Hostname', d.hostname],
            ['terminal', 'Sistema', d.os],
            ['cpu', 'Procesador', d.cpuModel],
            ['layers', 'Kernel', `${d.kernel} (${d.architecture || 'x86_64'})`],
            ['gauge', 'Núcleos / Load', `${d.cpuCores} cores · ${d.load}`]
        ];
        document.getElementById('systemDetails').innerHTML = rows.map(([ic, k, v]) => `
            <div class="spec-row">
                <span class="spec-key"><i data-lucide="${ic}"></i> ${escapeHtml(k)}</span>
                <span class="spec-val" title="${escapeHtml(v)}">${escapeHtml(v || '—')}</span>
            </div>
        `).join('');
        refreshIcons();
    } catch {}
}

/* ==================== DOCKER CONTAINERS ==================== */

async function loadContainers() {
    try {
        const res = await apiFetch('/api/docker/containers/grouped');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        containerData = await res.json();
        document.getElementById('tabContainerCount').textContent = `${containerData.running}/${containerData.total}`;
        renderContainers();
    } catch {
        document.getElementById('containers').innerHTML = `<tr><td colspan="7" class="empty-cell text-danger">${t('error')}</td></tr>`;
    }
}

function getCollapsedGroups() {
    const set = new Set();
    document.querySelectorAll('#containers tr.group-header.collapsed').forEach(h => set.add(h.dataset.group));
    return set;
}

function toggleAllGroups() {
    allGroupsCollapsed = !allGroupsCollapsed;
    document.querySelectorAll('#containers tr.group-header').forEach(h => {
        h.classList.toggle('collapsed', allGroupsCollapsed);
    });
    filterContainers();
}

function setContainerFilter(f) {
    containerFilter = f;
    document.querySelectorAll('#containerFilters .filter-pill').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.filter === f);
    });
    filterContainers();
}

function formatPortsHtml(portsStr) {
    if (!portsStr || !portsStr.trim()) return '<span class="text-muted">—</span>';
    const host = window.location.hostname || '127.0.0.1';
    const seen = new Set();
    const chips = [];

    portsStr.split(',').forEach(part => {
        const p = part.trim();
        const m = p.match(/(?:[\d.:[\]]+):(\d+)->(\d+)\/(\w+)/);
        if (m) {
            const hostPort = m[1];
            const proto = m[3];
            const key = hostPort + '/' + proto;
            if (seen.has(key)) return;
            seen.add(key);
            if (proto === 'tcp' && ['80', '443', '8080', '8082', '8085', '8181', '8222', '8880', '5380', '3000', '9000'].includes(hostPort)) {
                const scheme = hostPort === '443' ? 'https' : 'http';
                chips.push(`<a class="port-chip" href="${scheme}://${escapeHtml(host)}:${hostPort}" target="_blank" rel="noopener" title="Abrir :${hostPort}">:${hostPort} <i data-lucide="external-link" style="width:11px;height:11px;"></i></a>`);
            } else {
                chips.push(`<span class="port-chip internal" title="${escapeHtml(p)}">:${hostPort}/${proto}</span>`);
            }
        }
    });

    if (!chips.length) {
        const internal = portsStr.split(',').slice(0, 2).map(s => `<span class="port-chip internal">${escapeHtml(s.trim())}</span>`);
        return internal.join('');
    }
    return chips.slice(0, 4).join('') + (chips.length > 4 ? `<span class="port-chip internal">+${chips.length - 4}</span>` : '');
}

function renderContainers() {
    const tbody = document.getElementById('containers');
    const data = containerData;
    if (!data || data.total === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="empty-cell">${t('noContainers')}</td></tr>`;
        return;
    }

    const collapsed = getCollapsedGroups();
    let html = '';

    data.groups.forEach(g => {
        html += groupHeaderRow(g, g.project, collapsed.has(g.project));
        g.containers.forEach(c => { html += containerRow(c, g.project); });
    });

    if (data.standalone && data.standalone.length) {
        const sum = {
            total: data.standalone.length,
            running: data.standalone.filter(c => c.state === 'running').length,
            exited: data.standalone.filter(c => c.state === 'exited').length,
            paused: data.standalone.filter(c => c.state === 'paused').length,
            unhealthy: data.standalone.filter(c => c.health === 'unhealthy').length
        };
        html += groupHeaderRow({ project: '__standalone__', summary: sum }, 'Individuales', collapsed.has('__standalone__'));
        data.standalone.forEach(c => { html += containerRow(c, '__standalone__'); });
    }

    tbody.innerHTML = html;
    applyStatsToDom();
    filterContainers();
    refreshIcons();
}

function groupHeaderRow(g, displayName, isCollapsed) {
    const key = escapeHtml(g.project);
    const name = escapeHtml(displayName || g.project);
    const sum = g.summary;
    return `
        <tr class="group-header ${isCollapsed ? 'collapsed' : ''}" data-group="${key}" onclick="toggleGroup(this)">
            <td colspan="7">
                <div class="group-row-inner">
                    <span class="group-title">
                        <i data-lucide="chevron-down" class="group-chevron"></i>
                        <i data-lucide="folder-kanban" style="color:var(--accent);"></i>
                        <span>${name}</span>
                        <span class="badge badge-green">${sum.running}/${sum.total} activos</span>
                        ${sum.exited > 0 ? `<span class="badge badge-red">${sum.exited} detenidos</span>` : ''}
                        ${sum.unhealthy > 0 ? `<span class="badge badge-yellow">${sum.unhealthy} unhealthy</span>` : ''}
                    </span>
                    <span class="action-group" onclick="event.stopPropagation()">
                        <button class="act-btn green" title="Iniciar grupo" onclick="execGroup('start','${key}')"><i data-lucide="play"></i></button>
                        <button class="act-btn red" title="Detener grupo" onclick="execGroup('stop','${key}')"><i data-lucide="square"></i></button>
                        <button class="act-btn yellow" title="Reiniciar grupo" onclick="execGroup('restart','${key}')"><i data-lucide="rotate-cw"></i></button>
                    </span>
                </div>
            </td>
        </tr>
    `;
}

function containerRow(c, groupKey) {
    const isUp = c.state === 'running';
    const isPaused = c.state === 'paused';
    const dotCls = isUp ? 'green' : isPaused ? 'yellow' : 'red';
    const safeName = escapeHtml(c.name);
    const jsName = c.name.replace(/'/g, "\\'");

    let healthBadge = '';
    if (c.health === 'healthy') healthBadge = '<span class="badge badge-green"><i data-lucide="heart-pulse" style="width:11px;height:11px;"></i> healthy</span>';
    else if (c.health === 'unhealthy') healthBadge = '<span class="badge badge-red"><i data-lucide="alert-circle" style="width:11px;height:11px;"></i> unhealthy</span>';
    else if (c.health === 'starting') healthBadge = '<span class="badge badge-yellow">starting</span>';

    const cleanStatus = escapeHtml(c.status.replace(/\s*\((healthy|unhealthy|health: starting)\)/g, ''));

    return `
        <tr class="group-container"
            data-name="${escapeHtml((c.name + ' ' + c.image + ' ' + (c.ports || '') + ' ' + groupKey).toLowerCase())}"
            data-state="${escapeHtml(c.state)}"
            data-health="${escapeHtml(c.health || 'none')}"
            data-group="${escapeHtml(groupKey)}">
            <td><span class="state-dot ${dotCls}" title="${escapeHtml(c.state)}"></span></td>
            <td>
                <div class="container-name-cell">
                    <div class="container-name-main">
                        <span>${safeName}</span>
                        ${healthBadge}
                    </div>
                    <span class="container-image-sub" title="${escapeHtml(c.image)}">${escapeHtml(c.image)}</span>
                </div>
            </td>
            <td><span class="${isUp ? '' : 'text-muted'}" style="font-size:0.8rem;">${cleanStatus}</span></td>
            <td>${formatPortsHtml(c.ports)}</td>
            <td>
                <div class="mini-metric">
                    <span class="mini-metric-val" id="cpu-${safeName}">—</span>
                    <div class="mini-bar"><div class="mini-bar-fill" id="cpubar-${safeName}" style="width:0%;"></div></div>
                </div>
            </td>
            <td>
                <div class="mini-metric">
                    <span class="mini-metric-val" id="mem-${safeName}">—</span>
                    <div class="mini-bar"><div class="mini-bar-fill" id="membar-${safeName}" style="width:0%;background:#22c55e;"></div></div>
                </div>
            </td>
            <td>
                <div class="action-group">
                    <button class="act-btn blue" onclick="showLogs('${jsName}')" title="Ver logs"><i data-lucide="scroll-text"></i></button>
                    <button class="act-btn purple" onclick="showDetails('${jsName}')" title="Inspeccionar JSON"><i data-lucide="file-code-2"></i></button>
                    ${isUp ? `<button class="act-btn blue" onclick="showExec('${jsName}')" title="Terminal Exec"><i data-lucide="terminal"></i></button>` : ''}
                    ${!isUp ? `<button class="act-btn green" onclick="execAction('start','${jsName}')" title="Iniciar"><i data-lucide="play"></i></button>` : ''}
                    ${isPaused ? `<button class="act-btn green" onclick="execAction('unpause','${jsName}')" title="Reanudar"><i data-lucide="play-circle"></i></button>` : ''}
                    ${isUp ? `<button class="act-btn yellow" onclick="execAction('pause','${jsName}')" title="Pausar"><i data-lucide="pause"></i></button>` : ''}
                    ${isUp ? `<button class="act-btn red" onclick="execAction('stop','${jsName}')" title="Detener"><i data-lucide="square"></i></button>` : ''}
                    <button class="act-btn yellow" onclick="execAction('restart','${jsName}')" title="Reiniciar"><i data-lucide="rotate-cw"></i></button>
                    <button class="act-btn red" onclick="removeContainer('${jsName}')" title="Eliminar"><i data-lucide="trash-2"></i></button>
                </div>
            </td>
        </tr>
    `;
}

function toggleGroup(header) {
    header.classList.toggle('collapsed');
    filterContainers();
}

function filterContainers() {
    const q = (document.getElementById('searchInput').value || '').toLowerCase().trim();
    const visibleByGroup = {};

    document.querySelectorAll('#containers tr.group-container').forEach(tr => {
        const textMatch = !q || (tr.dataset.name || '').includes(q);
        const st = tr.dataset.state;
        const hl = tr.dataset.health;
        let statusMatch = true;
        if (containerFilter === 'running') statusMatch = st === 'running';
        else if (containerFilter === 'stopped') statusMatch = st !== 'running';
        else if (containerFilter === 'unhealthy') statusMatch = hl === 'unhealthy' || st === 'restarting' || st === 'dead';

        const header = document.querySelector(`#containers tr.group-header[data-group="${CSS.escape(tr.dataset.group)}"]`);
        const isCollapsed = !q && containerFilter === 'all' && header && header.classList.contains('collapsed');

        const matchesFilters = textMatch && statusMatch;
        if (matchesFilters) visibleByGroup[tr.dataset.group] = (visibleByGroup[tr.dataset.group] || 0) + 1;
        tr.style.display = (matchesFilters && !isCollapsed) ? '' : 'none';
    });

    document.querySelectorAll('#containers tr.group-header').forEach(h => {
        const count = visibleByGroup[h.dataset.group] || 0;
        h.style.display = (q || containerFilter !== 'all') && count === 0 ? 'none' : '';
    });
}

async function loadStats() {
    try {
        const res = await apiFetch('/api/docker/stats');
        if (!res.ok) return;
        const list = await res.json();
        containerStatsMap = {};
        list.forEach(s => { containerStatsMap[s.name] = s; });
        applyStatsToDom();
    } catch {}
}

function applyStatsToDom() {
    Object.values(containerStatsMap).forEach(s => {
        const cpuEl = document.getElementById('cpu-' + s.name);
        const memEl = document.getElementById('mem-' + s.name);
        const cpuBar = document.getElementById('cpubar-' + s.name);
        const memBar = document.getElementById('membar-' + s.name);
        if (cpuEl) cpuEl.textContent = s.cpu;
        if (memEl) memEl.textContent = (s.memory || '').split('/')[0].trim();
        if (cpuBar) {
            const pct = Math.min(100, parseFloat(s.cpu) || 0);
            cpuBar.style.width = pct + '%';
            cpuBar.style.background = pct > 75 ? '#ef4444' : pct > 45 ? '#eab308' : '#38bdf8';
        }
        if (memBar) {
            const pct = Math.min(100, parseFloat(s.memoryPerc) || 0);
            memBar.style.width = pct + '%';
            memBar.style.background = pct > 80 ? '#ef4444' : pct > 55 ? '#eab308' : '#22c55e';
        }
    });
}

async function execAction(action, id) {
    const labels = { restart: 'reiniciar', start: 'iniciar', stop: 'detener', pause: 'pausar', unpause: 'reanudar' };
    const ok = await showDialog({
        title: `¿${labels[action].charAt(0).toUpperCase() + labels[action].slice(1)} contenedor?`,
        message: `Se ejecutará "${action}" sobre el contenedor "${id}".`,
        icon: action === 'stop' ? 'square' : 'rotate-cw',
        okLabel: labels[action].charAt(0).toUpperCase() + labels[action].slice(1),
        okClass: action === 'stop' ? 'btn-danger' : 'btn-primary'
    });
    if (!ok) return;
    try {
        const res = await apiFetch(`/api/docker/${action}/${encodeURIComponent(id)}`, { method: 'POST' });
        const data = await res.json();
        if (data.status === 'ok') {
            toast(`Acción "${action}" ejecutada en ${id}`, 'success');
            await Promise.all([loadContainers(), loadStats()]);
        } else {
            toast(data.error || 'Operación fallida', 'error');
        }
    } catch { toast('Error ejecutando acción', 'error'); }
}

async function execGroup(action, key) {
    let ids = [];
    if (key === '__standalone__') ids = (containerData.standalone || []).map(c => c.name);
    else {
        const g = (containerData.groups || []).find(x => x.project === key);
        if (g) ids = g.containers.map(c => c.name);
    }
    if (!ids.length) { toast('No hay contenedores en este grupo', 'info'); return; }

    const label = { start: 'iniciar', stop: 'detener', restart: 'reiniciar' }[action];
    const ok = await showDialog({
        title: `Acción sobre el stack "${key}"`,
        message: `¿Seguro que deseas ${label} los ${ids.length} contenedores de este grupo?`,
        icon: 'folder-kanban',
        okLabel: label.charAt(0).toUpperCase() + label.slice(1),
        okClass: action === 'stop' ? 'btn-danger' : 'btn-warning'
    });
    if (!ok) return;

    try {
        const res = await apiFetch('/api/docker/batch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action, ids })
        });
        const d = await res.json();
        if (d.status === 'ok') {
            toast(`Stack "${key}" actualizado correctamente`, 'success');
            loadContainers();
        } else toast(d.error || d.output || 'Error', 'error');
    } catch { toast('Error ejecutando acción de grupo', 'error'); }
}

async function removeContainer(id) {
    const ok = await showDialog({
        title: `Eliminar contenedor "${id}"`,
        message: 'Esta acción eliminará el contenedor (forzando si está activo). Los volúmenes persistentes se conservan.',
        icon: 'trash-2',
        okLabel: 'Eliminar',
        okClass: 'btn-danger'
    });
    if (!ok) return;
    try {
        const res = await apiFetch(`/api/docker/remove/${encodeURIComponent(id)}?force=true`, { method: 'POST' });
        const d = await res.json();
        if (d.status === 'ok') {
            toast(`Contenedor ${id} eliminado`, 'success');
            loadContainers();
        } else toast(d.error || 'No se pudo eliminar', 'error');
    } catch { toast('Error eliminando contenedor', 'error'); }
}

async function pruneContainers() {
    const ok = await showDialog({
        title: 'Limpiar contenedores detenidos',
        message: 'Se ejecutará "docker container prune -f" para eliminar contenedores que estén detenidos.',
        icon: 'trash-2',
        okLabel: 'Limpiar',
        okClass: 'btn-warning'
    });
    if (!ok) return;
    try {
        const res = await apiFetch('/api/docker/prune', { method: 'POST' });
        const d = await res.json();
        toast(d.output ? 'Limpieza completada' : 'Sin contenedores por limpiar', 'success');
        loadContainers();
    } catch { toast('Error al limpiar', 'error'); }
}

/* ==================== LOGS, INSPECT, EXEC, NETWORKS, IMAGES ==================== */

async function showLogs(id) {
    currentLogId = id;
    logTail = parseInt(document.getElementById('logTailSelect').value, 10) || 100;
    document.getElementById('logFilterInput').value = '';
    document.getElementById('logTitle').innerHTML = `<i data-lucide="scroll-text"></i> <span>Logs · ${escapeHtml(id)}</span>`;
    document.getElementById('logContent').textContent = t('loading');
    openModal('logModal');
    await fetchLogs();
}

async function fetchLogs() {
    if (!currentLogId) return;
    try {
        const res = await apiFetch(`/api/docker/logs/${encodeURIComponent(currentLogId)}?tail=${logTail}`);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        rawLogLines = await res.json();
        renderLogContent();
    } catch {
        document.getElementById('logContent').textContent = 'Error al obtener logs';
    }
}

function renderLogContent() {
    const filter = (document.getElementById('logFilterInput').value || '').toLowerCase();
    const lines = filter ? rawLogLines.filter(l => l.toLowerCase().includes(filter)) : rawLogLines;
    const html = lines.map(line => {
        const safe = escapeHtml(line);
        if (/error|exception|fatal|crit/i.test(line)) return `<span class="log-line-err">${safe}</span>`;
        if (/warn/i.test(line)) return `<span class="log-line-warn">${safe}</span>`;
        if (/\binfo\b/i.test(line)) return `<span class="log-line-info">${safe}</span>`;
        return safe;
    }).join('\n');
    const pre = document.getElementById('logContent');
    pre.innerHTML = html || '<span class="text-muted">Sin líneas de log</span>';
    pre.scrollTop = pre.scrollHeight;
}

function changeLogTail(val) {
    logTail = parseInt(val, 10) || 100;
    fetchLogs();
}

function toggleLogFollow() {
    const btn = document.getElementById('logFollowBtn');
    if (logFollowTimer) {
        stopLogFollow();
    } else {
        btn.classList.add('btn-success');
        logFollowTimer = setInterval(fetchLogs, 3000);
        fetchLogs();
    }
}

function stopLogFollow() {
    if (logFollowTimer) {
        clearInterval(logFollowTimer);
        logFollowTimer = null;
    }
    const btn = document.getElementById('logFollowBtn');
    if (btn) btn.classList.remove('btn-success');
}

function downloadLogs() {
    const blob = new Blob([rawLogLines.join('\n')], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${currentLogId || 'container'}-logs.txt`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast('Logs descargados', 'success');
}

async function showDetails(id) {
    document.getElementById('detailTitle').innerHTML = `<i data-lucide="file-code-2"></i> <span>Inspect · ${escapeHtml(id)}</span>`;
    document.getElementById('detailContent').textContent = t('loading');
    openModal('detailModal');
    try {
        const res = await apiFetch(`/api/docker/inspect/${encodeURIComponent(id)}`);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        document.getElementById('detailContent').textContent = JSON.stringify(await res.json(), null, 2);
    } catch {
        document.getElementById('detailContent').textContent = 'Error al inspeccionar contenedor';
    }
}

function showExec(id) {
    execTargetId = id;
    document.getElementById('execTitle').innerHTML = `<i data-lucide="terminal"></i> <span>Exec · ${escapeHtml(id)}</span>`;
    document.getElementById('execCommand').value = '';
    document.getElementById('execResult').textContent = '—';
    document.getElementById('execMeta').textContent = 'Listo';
    document.getElementById('execMeta').className = 'badge badge-neutral';
    openModal('execModal');
    setTimeout(() => document.getElementById('execCommand').focus(), 60);
}

function setExecCmd(cmd) {
    document.getElementById('execCommand').value = cmd;
    runExec();
}

async function runExec() {
    const command = document.getElementById('execCommand').value.trim();
    if (!command || !execTargetId) return;
    document.getElementById('execResult').textContent = 'Ejecutando...';
    try {
        const res = await apiFetch(`/api/docker/exec/${encodeURIComponent(execTargetId)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ command })
        });
        const d = await res.json();
        const meta = document.getElementById('execMeta');
        meta.textContent = `exit ${d.exitCode ?? '?'}`;
        meta.className = 'badge ' + (d.exitCode === 0 ? 'badge-green' : 'badge-red');
        document.getElementById('execResult').textContent = d.output || d.error || '(sin salida)';
    } catch {
        document.getElementById('execResult').textContent = 'Error ejecutando comando';
    }
}

async function showNetworks() {
    document.getElementById('networkList').innerHTML = '<div class="empty-cell">Cargando redes...</div>';
    openModal('networkModal');
    try {
        const res = await apiFetch('/api/docker/networks');
        const networks = await res.json();
        const details = await Promise.all(networks.map(async net => {
            const nr = await apiFetch(`/api/docker/networks/${encodeURIComponent(net.id)}`);
            return { net, detail: await nr.json() };
        }));
        document.getElementById('networkList').innerHTML = details.map(({ net, detail }) => {
            const ct = Object.values(detail.Containers || {});
            const subnet = (detail.IPAM && detail.IPAM.Config && detail.IPAM.Config[0] && detail.IPAM.Config[0].Subnet) || '—';
            return `
                <div class="control-card" style="padding:0.95rem 1.1rem;gap:0.5rem;">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;">
                        <div>
                            <strong>${escapeHtml(net.name)}</strong>
                            <span class="badge badge-neutral" style="margin-left:0.4rem;">${escapeHtml(net.driver)}</span>
                            <span class="text-mono text-muted" style="margin-left:0.4rem;">${escapeHtml(subnet)}</span>
                        </div>
                        <span class="badge badge-blue">${ct.length} contenedores</span>
                    </div>
                    <div style="font-size:0.78rem;color:var(--text-secondary);">
                        ${ct.length ? ct.map(c => escapeHtml(c.Name)).join(' · ') : 'Sin contenedores conectados'}
                    </div>
                </div>
            `;
        }).join('') || '<div class="empty-cell">Sin redes</div>';
    } catch {
        document.getElementById('networkList').innerHTML = '<div class="empty-cell text-danger">Error al cargar redes</div>';
    }
}

async function showImages() {
    document.getElementById('dockerDiskSummary').innerHTML = '';
    document.getElementById('imagesList').innerHTML = '<div class="empty-cell">Cargando imágenes y almacenamiento...</div>';
    document.getElementById('imageSearchInput').value = '';
    openModal('imagesModal');
    try {
        const [imgRes, diskRes] = await Promise.all([
            apiFetch('/api/docker/images'),
            apiFetch('/api/docker/disk')
        ]);
        cachedImages = await imgRes.json();
        const disk = await diskRes.json();

        document.getElementById('dockerDiskSummary').innerHTML = (Array.isArray(disk) ? disk : []).map(d => `
            <div class="disk-mini-card">
                <div class="d-type">${escapeHtml(d.type)}</div>
                <div class="d-size">${escapeHtml(d.size)}</div>
                <div class="d-meta">${escapeHtml(d.active)}/${escapeHtml(d.total)} activos · liberable ${escapeHtml(d.reclaimable)}</div>
            </div>
        `).join('');

        renderImagesList();
    } catch {
        document.getElementById('imagesList').innerHTML = '<div class="empty-cell text-danger">Error cargando imágenes</div>';
    }
}

function renderImagesList() {
    const q = (document.getElementById('imageSearchInput').value || '').toLowerCase();
    const list = cachedImages.filter(i => `${i.repository}:${i.tag} ${i.id}`.toLowerCase().includes(q));
    if (!list.length) {
        document.getElementById('imagesList').innerHTML = '<div class="empty-cell">Sin imágenes</div>';
        return;
    }
    document.getElementById('imagesList').innerHTML = `
        <div class="table-card">
            <div class="table-scroll">
                <table>
                    <thead><tr><th>Imagen</th><th>ID</th><th>Antigüedad</th><th>Tamaño</th><th></th></tr></thead>
                    <tbody>
                        ${list.map(i => `
                            <tr>
                                <td><strong>${escapeHtml(i.repository)}</strong>:<span class="text-muted">${escapeHtml(i.tag)}</span></td>
                                <td class="text-mono text-muted">${escapeHtml(i.id)}</td>
                                <td class="text-muted">${escapeHtml(i.created || '—')}</td>
                                <td class="text-mono">${escapeHtml(i.size)}</td>
                                <td>
                                    <button class="act-btn red" onclick="removeDockerImage('${escapeHtml(i.id)}','${escapeHtml(i.repository + ':' + i.tag)}')" title="Eliminar imagen">
                                        <i data-lucide="trash-2"></i>
                                    </button>
                                </td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        </div>
    `;
    refreshIcons();
}

async function removeDockerImage(id, label) {
    const ok = await showDialog({
        title: 'Eliminar imagen Docker',
        message: `¿Eliminar la imagen "${label}"? Solo se eliminará si no está en uso por ningún contenedor.`,
        icon: 'trash-2',
        okLabel: 'Eliminar',
        okClass: 'btn-danger'
    });
    if (!ok) return;
    try {
        const res = await apiFetch(`/api/docker/images/remove/${encodeURIComponent(id)}`, { method: 'POST' });
        const d = await res.json();
        if (d.status === 'ok') { toast('Imagen eliminada', 'success'); showImages(); }
        else toast(d.error || 'Imagen en uso o error al eliminar', 'error');
    } catch { toast('Error eliminando imagen', 'error'); }
}

async function pruneDockerImages() {
    const ok = await showDialog({
        title: 'Limpiar imágenes huérfanas',
        message: 'Se ejecutará "docker image prune -f" para liberar espacio de imágenes sin etiqueta.',
        icon: 'trash-2',
        okLabel: 'Limpiar',
        okClass: 'btn-warning'
    });
    if (!ok) return;
    const res = await apiFetch('/api/docker/prune/images', { method: 'POST' });
    const d = await res.json();
    toast(d.status === 'ok' ? 'Imágenes limpiadas' : (d.error || 'Error'), d.status === 'ok' ? 'success' : 'error');
    showImages();
}

async function pruneDockerBuilder() {
    const ok = await showDialog({
        title: 'Limpiar Build Cache',
        message: 'Se ejecutará "docker builder prune -f" para liberar caché de compilación Docker.',
        icon: 'eraser',
        okLabel: 'Limpiar cache',
        okClass: 'btn-warning'
    });
    if (!ok) return;
    const res = await apiFetch('/api/docker/prune/builder', { method: 'POST' });
    const d = await res.json();
    toast(d.status === 'ok' ? 'Build cache limpiado' : (d.error || 'Error'), d.status === 'ok' ? 'success' : 'error');
    showImages();
}

/* ==================== CONTROL / POWER / MONITOR / APT ==================== */

function setPowerPreset(mins) {
    document.getElementById('powerMinutes').value = mins;
    document.querySelectorAll('.preset-chip').forEach(c => c.classList.toggle('active', c.textContent === mins + 'm'));
}

async function monitorOn() {
    try {
        await apiFetch('/api/system/monitor/on', { method: 'POST' });
        toast('Señal DPMS ON enviada', 'success');
        loadMonitorStatus();
    } catch { toast('Error al encender monitor', 'error'); }
}

async function monitorOff() {
    try {
        await apiFetch('/api/system/monitor/off', { method: 'POST' });
        toast('Señal DPMS OFF enviada', 'info');
        loadMonitorStatus();
    } catch { toast('Error al apagar monitor', 'error'); }
}

async function loadMonitorStatus() {
    try {
        const res = await apiFetch('/api/system/monitor/status');
        const d = await res.json();
        window._monitorInfo = d;
        const badgeCls = d.screen === 'encendido' ? 'badge-green' : d.screen === 'apagado' ? 'badge-red' : 'badge-neutral';
        const extra = (d.backlight !== undefined && d.max_brightness) ? `Brillo ${d.backlight}/${d.max_brightness}` : '';
        document.getElementById('monitorStatus').innerHTML = `
            <span class="badge ${badgeCls}">${escapeHtml(d.screen || 'desconocido')}</span>
            <span>${escapeHtml(extra)}</span>
            <button class="btn btn-sm" onclick="monitorInfo()"><i data-lucide="info"></i> Detalle</button>
        `;
        refreshIcons();
    } catch {
        document.getElementById('monitorStatus').innerHTML = '<span class="text-muted">No disponible</span>';
    }
}

function monitorInfo() {
    const d = window._monitorInfo;
    if (!d) { toast('Sin datos de monitor', 'info'); return; }
    showDialog({
        title: 'Detalle de pantalla',
        icon: 'monitor',
        infoOnly: true,
        message: `Estado: ${d.screen}\nConectadas: ${d.connected || 'ninguna'}\nBrillo: ${d.backlight}/${d.max_brightness}\nvbetool: ${d.has_vbetool ? 'disponible' : 'no disponible'}\nSesión gráfica: ${d.graphical_session || 'ninguna'}\n\n${d.note || ''}`
    });
}

function cardInfo(card) {
    const info = {
        monitor: {
            title: 'Control de Monitor',
            message: 'Ejecuta "vbetool dpms on/off" para despertar o suspender la pantalla. En modo servidor sin sesión gráfica (headless), el efecto depende del firmware y backlight del equipo.'
        },
        keyboard: {
            title: 'Teclado físico de la laptop',
            message: 'Activa o desactiva el atributo "inhibited" del controlador i8042 en el kernel Linux. Útil para evitar pulsaciones accidentales en el teclado integrado del servidor.'
        },
        schedule: {
            title: 'Energía programada',
            message: 'Programa un reinicio o apagado usando "shutdown -r / -h +N". Puedes cancelarlo en cualquier momento antes de que venza el temporizador.'
        },
        inmediate: {
            title: 'Acciones inmediatas',
            message: 'Reinicia o apaga el servidor inmediatamente. Requiere confirmación explícita ya que desconectará todos los servicios temporalmente.'
        },
        apt: {
            title: 'Actualizaciones seguras (APT)',
            message: 'Actualiza el índice (apt update) o instala paquetes del sistema manteniendo en hold Docker, Tailscale, cloudflared y el kernel para evitar cortes en tus contenedores.'
        }
    };
    const item = info[card];
    if (item) showDialog({ title: item.title, message: item.message, icon: 'info', infoOnly: true });
}

async function loadKeyboardStatus() {
    try {
        const res = await apiFetch('/api/system/keyboard/status');
        const d = await res.json();
        document.getElementById('keyboardStatus').innerHTML = `
            <span>Estado actual</span>
            <span class="badge ${d.enabled ? 'badge-green' : 'badge-yellow'}">${d.enabled ? 'Activo' : 'Bloqueado'}</span>
        `;
    } catch {}
}

async function keyboardOff() {
    const ok = await showDialog({
        title: 'Bloquear teclado físico',
        message: 'Se deshabilitará el teclado integrado de la laptop. Podrás reactivarlo desde este panel o por SSH.',
        icon: 'lock',
        okLabel: 'Bloquear',
        okClass: 'btn-warning'
    });
    if (!ok) return;
    const res = await apiFetch('/api/system/keyboard/off', { method: 'POST' });
    const d = await res.json();
    toast(d.status === 'ok' ? 'Teclado físico bloqueado' : (d.output || 'Error'), d.status === 'ok' ? 'info' : 'error');
    loadKeyboardStatus();
}

async function keyboardOn() {
    const res = await apiFetch('/api/system/keyboard/on', { method: 'POST' });
    const d = await res.json();
    toast(d.status === 'ok' ? 'Teclado físico activado' : (d.output || 'Error'), d.status === 'ok' ? 'success' : 'error');
    loadKeyboardStatus();
}

async function powerAction(action) {
    const isShutdown = action === 'shutdown';
    const ok = await showDialog({
        title: isShutdown ? 'Apagar servidor ahora' : 'Reiniciar servidor ahora',
        message: `Esta acción ${isShutdown ? 'apagará' : 'reiniciará'} el servidor inmediatamente y detendrá todos los contenedores.`,
        icon: 'power',
        okLabel: isShutdown ? 'Apagar' : 'Reiniciar',
        okClass: 'btn-danger',
        expectText: isShutdown ? 'APAGAR' : 'REINICIAR'
    });
    if (!ok) return;
    try {
        const res = await apiFetch('/api/system/power/' + action, { method: 'POST' });
        const data = await res.json();
        document.getElementById('powerLog').textContent = JSON.stringify(data, null, 2);
        toast('Comando de energía enviado', 'info');
    } catch { toast('Error ejecutando comando', 'error'); }
}

async function schedulePower(mode) {
    const minutes = parseInt(document.getElementById('powerMinutes').value, 10) || 1;
    const label = mode === 'reboot' ? 'reinicio' : 'apagado';
    const ok = await showDialog({
        title: `Programar ${label}`,
        message: `Se programará el ${label} del servidor en ${minutes} minuto(s).`,
        icon: 'timer',
        okLabel: 'Programar',
        okClass: mode === 'reboot' ? 'btn-warning' : 'btn-danger'
    });
    if (!ok) return;
    try {
        const res = await apiFetch(`/api/system/power/${mode}/schedule?minutes=${minutes}`, { method: 'POST' });
        const d = await res.json();
        document.getElementById('powerLog').textContent = JSON.stringify(d, null, 2);
        if (d.status === 'ok') { toast(`Programado en ${minutes} min`, 'info'); loadPowerStatus(); }
        else toast(d.output || 'Error', 'error');
    } catch { toast('Error', 'error'); }
}

async function cancelPower() {
    try {
        const res = await apiFetch('/api/system/power/cancel', { method: 'POST' });
        const d = await res.json();
        document.getElementById('powerLog').textContent = JSON.stringify(d, null, 2);
        toast('Programación cancelada', 'info');
        loadPowerStatus();
    } catch { toast('Error', 'error'); }
}

async function loadPowerStatus() {
    try {
        const res = await apiFetch('/api/system/power/status');
        const d = await res.json();
        const el = document.getElementById('powerScheduleStatus');
        if (d.scheduled) {
            const when = new Date(d.when).toLocaleString();
            const mins = d.timestamp ? Math.max(0, Math.round((d.timestamp / 1000 - Date.now()) / 60000)) : '?';
            el.innerHTML = `
                <span class="badge badge-yellow">Programado: ${escapeHtml(when)} (${mins}m)</span>
                <button class="btn btn-sm btn-danger" onclick="cancelPower()"><i data-lucide="x"></i> Cancelar</button>
            `;
            refreshIcons();
        } else {
            el.innerHTML = '<span>Sin programación activa</span>';
        }
    } catch {}
    loadMonitorStatus();
}

async function loadAptStatus() {
    try {
        const res = await apiFetch('/api/system/apt/status');
        const d = await res.json();
        const el = document.getElementById('aptStatus');
        if (d.running) {
            el.innerHTML = '<span class="badge badge-yellow">Ejecutando actualización APT...</span>';
            if (!aptTimer) aptTimer = setInterval(loadAptStatus, 4000);
        } else {
            const pend = parseInt(d.pending, 10) || 0;
            el.innerHTML = pend > 0
                ? `<span class="badge badge-yellow">${pend} paquetes actualizables</span>`
                : '<span class="badge badge-green">Sistema actualizado (0 pendientes)</span>';
            if (aptTimer) { clearInterval(aptTimer); aptTimer = null; }
        }
        document.getElementById('aptLog').textContent = d.log || 'Sin registros recientes.';
    } catch {}
}

async function aptUpdate() {
    try {
        await apiFetch('/api/system/apt/update', { method: 'POST' });
        toast('Actualizando índice de paquetes...', 'info');
        loadAptStatus();
    } catch { toast('Error ejecutando apt update', 'error'); }
}

async function aptUpgrade() {
    const ok = await showDialog({
        title: 'Instalar actualizaciones seguras',
        message: 'Actualiza los paquetes del host excluyendo Docker, Tailscale, cloudflared y kernel para evitar cortes en tus contenedores.',
        icon: 'package-check',
        okLabel: 'Actualizar',
        okClass: 'btn-warning',
        expectText: 'CONFIRMAR'
    });
    if (!ok) return;
    try {
        await apiFetch('/api/system/apt/upgrade', { method: 'POST' });
        toast('Actualización en curso', 'info');
        loadAptStatus();
    } catch { toast('Error iniciando actualización', 'error'); }
}

/* ==================== WI-FI ==================== */

async function loadWifiStatus() {
    try {
        const res = await apiFetch('/api/wifi/status');
        const s = await res.json();
        document.getElementById('wifiEnabled').checked = !!s.enabled;
        document.getElementById('wifiStatusDetail').textContent = `${s.enabled ? 'Activa' : 'Desactivada'} · ${s.device || '—'}`;
        document.getElementById('wifiConnected').innerHTML = s.connected
            ? `<span>Conectado a <strong>${escapeHtml(s.ssid)}</strong></span><span class="badge badge-green">${escapeHtml(s.ip || 'OK')}</span>`
            : '<span>Sin conexión Wi-Fi activa</span>';
    } catch {
        document.getElementById('wifiStatusDetail').textContent = 'No disponible';
    }
}

async function toggleWifi(on) {
    try {
        const res = await apiFetch('/api/wifi/' + (on ? 'enable' : 'disable'), { method: 'POST' });
        const d = await res.json();
        toast(d.status === 'ok' ? (on ? 'Wi-Fi activado' : 'Wi-Fi desactivado') : (d.output || 'Error'), d.status === 'ok' ? 'success' : 'error');
        loadWifiStatus();
    } catch { toast('Error', 'error'); loadWifiStatus(); }
}

async function scanWifi() {
    const body = document.getElementById('wifiNetworks');
    body.innerHTML = '<tr><td colspan="5" class="empty-cell">Escaneando redes cercanas...</td></tr>';
    try {
        const res = await apiFetch('/api/wifi/scan');
        const nets = await res.json();
        if (!nets.length) {
            body.innerHTML = '<tr><td colspan="5" class="empty-cell">No se encontraron redes</td></tr>';
            return;
        }
        body.innerHTML = nets.map(n => {
            const pct = parseInt(n.signal, 10) || 0;
            const wifiIcon = pct > 65 ? 'wifi' : pct > 35 ? 'wifi-high' : 'wifi-low';
            const jsSsid = n.ssid.replace(/'/g, "\\'");
            return `
                <tr>
                    <td class="text-mono"><i data-lucide="${wifiIcon}" style="color:var(--accent);margin-right:0.35rem;"></i> ${pct}%</td>
                    <td><strong>${escapeHtml(n.ssid)}</strong> ${n.connected ? '<span class="badge badge-green">Conectado</span>' : ''}</td>
                    <td>${n.security === 'Abierta'
                        ? '<span class="badge badge-green"><i data-lucide="unlock" style="width:11px;height:11px;"></i> Abierta</span>'
                        : `<span class="badge badge-yellow"><i data-lucide="lock" style="width:11px;height:11px;"></i> ${escapeHtml(n.security)}</span>`}</td>
                    <td class="text-mono">CH ${escapeHtml(n.channel)} · ${n.freq >= 5000 ? '5 GHz' : '2.4 GHz'}</td>
                    <td><button class="act-btn green" onclick="openConnectModal('${jsSsid}','${escapeHtml(n.security)}')"><i data-lucide="link"></i> Conectar</button></td>
                </tr>
            `;
        }).join('');
        refreshIcons();
    } catch {
        body.innerHTML = '<tr><td colspan="5" class="empty-cell text-danger">Error al escanear redes</td></tr>';
    }
}

function openConnectModal(ssid, security) {
    wifiTargetSsid = ssid;
    document.getElementById('wifiConnectSsid').value = ssid;
    document.getElementById('wifiConnectPass').value = '';
    document.getElementById('wifiConnectPass').disabled = (security === 'Abierta');
    document.getElementById('wifiConnectTitle').innerHTML = `<i data-lucide="wifi"></i> <span>Conectar a ${escapeHtml(ssid)}</span>`;
    openModal('wifiConnectModal');
}

async function connectWifi() {
    if (!wifiTargetSsid) return;
    const password = document.getElementById('wifiConnectPass').value;
    try {
        const res = await apiFetch('/api/wifi/connect', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ssid: wifiTargetSsid, password })
        });
        const d = await res.json();
        if (d.status === 'ok') {
            toast(`Conectado a ${wifiTargetSsid}`, 'success');
            closeModal('wifiConnectModal');
            loadWifiStatus();
        } else toast(d.output || 'No se pudo conectar', 'error');
    } catch { toast('Error al conectar', 'error'); }
}

async function disconnectWifi() {
    const res = await apiFetch('/api/wifi/disconnect', { method: 'POST' });
    const d = await res.json();
    toast(d.status === 'ok' ? 'Desconectado del Wi-Fi' : 'Error', 'info');
    loadWifiStatus();
}

async function loadWifiConnections() {
    const body = document.getElementById('wifiSaved');
    try {
        const res = await apiFetch('/api/wifi/connections');
        const cons = await res.json();
        if (!cons.length) {
            body.innerHTML = '<tr><td colspan="5" class="empty-cell">No hay redes guardadas</td></tr>';
            return;
        }
        body.innerHTML = cons.map(c => {
            const jsName = c.name.replace(/'/g, "\\'");
            return `
                <tr>
                    <td><strong>${escapeHtml(c.name)}</strong></td>
                    <td class="text-mono">${escapeHtml(c.id || '—')}</td>
                    <td class="text-mono text-muted">${escapeHtml(c.flags || '—')}</td>
                    <td><span class="badge badge-blue">Guardada</span></td>
                    <td><button class="act-btn red" onclick="forgetWifi('${jsName}')" title="Olvidar red"><i data-lucide="trash-2"></i></button></td>
                </tr>
            `;
        }).join('');
        refreshIcons();
    } catch {
        body.innerHTML = '<tr><td colspan="5" class="empty-cell text-danger">Error</td></tr>';
    }
}

async function forgetWifi(name) {
    const ok = await showDialog({
        title: 'Olvidar red Wi-Fi',
        message: `¿Eliminar la configuración guardada de "${name}"?`,
        icon: 'trash-2',
        okLabel: 'Olvidar',
        okClass: 'btn-danger'
    });
    if (!ok) return;
    const res = await apiFetch('/api/wifi/forget/' + encodeURIComponent(name), { method: 'POST' });
    const d = await res.json();
    toast(d.status === 'ok' ? `Red ${name} eliminada` : 'Error', d.status === 'ok' ? 'success' : 'error');
    loadWifiConnections();
}

/* ==================== PROCESSES, PORTS, SERVICES ==================== */

function setProcessSort(sort) {
    processSort = sort;
    document.getElementById('sortCpuBtn').classList.toggle('active', sort === 'cpu');
    document.getElementById('sortMemBtn').classList.toggle('active', sort === 'mem');
    loadProcesses();
}

async function loadProcesses() {
    try {
        const res = await apiFetch(`/api/system/processes?sort=${processSort}`);
        cachedProcesses = await res.json();
        renderProcesses();
    } catch {
        document.getElementById('procesosBody').innerHTML = '<tr><td colspan="6" class="empty-cell text-danger">Error cargando procesos</td></tr>';
    }
}

function renderProcesses() {
    const q = (document.getElementById('processSearch').value || '').toLowerCase();
    const list = cachedProcesses.filter(p => `${p.pid} ${p.user} ${p.command}`.toLowerCase().includes(q));
    const body = document.getElementById('procesosBody');
    if (!list.length) {
        body.innerHTML = '<tr><td colspan="6" class="empty-cell">Sin coincidencias</td></tr>';
        return;
    }
    body.innerHTML = list.slice(0, 60).map(p => {
        const cpu = parseFloat(p.cpu) || 0;
        const mem = parseFloat(p.mem) || 0;
        return `
            <tr>
                <td class="text-mono">${escapeHtml(p.pid)}</td>
                <td><span class="badge badge-neutral">${escapeHtml(p.user)}</span></td>
                <td>
                    <div class="mini-metric">
                        <span class="mini-metric-val ${cpu > 50 ? 'text-danger' : ''}">${cpu.toFixed(1)}%</span>
                        <div class="mini-bar"><div class="mini-bar-fill" style="width:${Math.min(100, cpu)}%;background:${cpu > 50 ? '#ef4444' : '#38bdf8'};"></div></div>
                    </div>
                </td>
                <td>
                    <div class="mini-metric">
                        <span class="mini-metric-val">${mem.toFixed(1)}%</span>
                        <div class="mini-bar"><div class="mini-bar-fill" style="width:${Math.min(100, mem)}%;background:#22c55e;"></div></div>
                    </div>
                </td>
                <td class="text-mono truncate" title="${escapeHtml(p.command)}">${escapeHtml(p.command)}</td>
                <td><button class="act-btn red" onclick="killProcess('${escapeHtml(p.pid)}')" title="Terminar proceso"><i data-lucide="x-circle"></i></button></td>
            </tr>
        `;
    }).join('');
    refreshIcons();
}

async function killProcess(pid) {
    const ok = await showDialog({
        title: `Terminar proceso ${pid}`,
        message: `Se enviará SIGTERM al PID ${pid}. ¿Deseas continuar?`,
        icon: 'alert-triangle',
        okLabel: 'Terminar',
        okClass: 'btn-danger'
    });
    if (!ok) return;
    const res = await apiFetch(`/api/system/processes/${encodeURIComponent(pid)}/kill`, { method: 'POST' });
    const d = await res.json();
    toast(d.status === 'ok' ? `Proceso ${pid} terminado` : 'Error al terminar proceso', d.status === 'ok' ? 'success' : 'error');
    loadProcesses();
}

async function loadPorts() {
    try {
        const res = await apiFetch('/api/system/ports');
        cachedPorts = await res.json();
        renderPorts();
    } catch {
        document.getElementById('puertosBody').innerHTML = '<tr><td colspan="5" class="empty-cell text-danger">Error cargando puertos</td></tr>';
    }
}

function renderPorts() {
    const q = (document.getElementById('portSearch').value || '').toLowerCase();
    const list = cachedPorts.filter(p => `${p.proto} ${p.local} ${p.process}`.toLowerCase().includes(q));
    const body = document.getElementById('puertosBody');
    if (!list.length) {
        body.innerHTML = '<tr><td colspan="5" class="empty-cell">Sin coincidencias</td></tr>';
        return;
    }
    body.innerHTML = list.map(p => `
        <tr>
            <td><span class="badge ${p.proto === 'TCP' ? 'badge-blue' : 'badge-purple'}">${escapeHtml(p.proto)}</span></td>
            <td class="text-mono text-muted">${escapeHtml(p.state || 'LISTEN')}</td>
            <td class="text-mono"><strong>${escapeHtml(p.local)}</strong></td>
            <td class="text-mono text-muted">${escapeHtml(p.peer || '—')}</td>
            <td class="text-mono">${escapeHtml(p.process || '—')}</td>
        </tr>
    `).join('');
}

function setServiceFilter(f) {
    serviceFilter = f;
    document.querySelectorAll('#serviceFilters .filter-pill').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.filter === f);
    });
    renderServices();
}

async function loadServices() {
    try {
        const res = await apiFetch('/api/system/services');
        cachedServices = await res.json();
        renderServices();
    } catch {
        document.getElementById('serviciosBody').innerHTML = '<tr><td colspan="5" class="empty-cell text-danger">Error cargando servicios</td></tr>';
    }
}

function renderServices() {
    const q = (document.getElementById('serviceSearch').value || '').toLowerCase();
    const list = cachedServices.filter(s => {
        const textMatch = `${s.name} ${s.description}`.toLowerCase().includes(q);
        if (!textMatch) return false;
        if (serviceFilter === 'active') return s.active === 'active';
        if (serviceFilter === 'failed') return s.active !== 'active';
        return true;
    });
    const body = document.getElementById('serviciosBody');
    if (!list.length) {
        body.innerHTML = '<tr><td colspan="5" class="empty-cell">Sin servicios para mostrar</td></tr>';
        return;
    }
    body.innerHTML = list.map(s => {
        const isActive = s.active === 'active';
        const isFailed = s.active === 'failed';
        const badgeCls = isActive ? 'badge-green' : isFailed ? 'badge-red' : 'badge-neutral';
        const jsName = s.name.replace(/'/g, "\\'");
        return `
            <tr>
                <td class="text-mono"><strong>${escapeHtml(s.name)}</strong></td>
                <td><span class="badge ${badgeCls}">${escapeHtml(s.active)}</span></td>
                <td class="text-mono text-muted">${escapeHtml(s.sub)}</td>
                <td class="truncate" title="${escapeHtml(s.description)}">${escapeHtml(s.description || '—')}</td>
                <td>
                    <button class="act-btn yellow" onclick="restartService('${jsName}')" title="Reiniciar servicio">
                        <i data-lucide="rotate-cw"></i>
                    </button>
                </td>
            </tr>
        `;
    }).join('');
    refreshIcons();
}

async function restartService(name) {
    const ok = await showDialog({
        title: `Reiniciar ${name}`,
        message: `¿Ejecutar "systemctl restart ${name}" en el host?`,
        icon: 'rotate-cw',
        okLabel: 'Reiniciar',
        okClass: 'btn-warning'
    });
    if (!ok) return;
    try {
        const res = await apiFetch(`/api/system/services/${encodeURIComponent(name)}/restart`, { method: 'POST' });
        const d = await res.json();
        toast(d.status === 'ok' ? `Servicio ${name} reiniciado` : `Error reiniciando ${name}`, d.status === 'ok' ? 'success' : 'error');
        loadServices();
    } catch { toast('Error', 'error'); }
}

/* ==================== BOOTSTRAP ==================== */

applyTheme();
applyLang();
refreshIcons();

if (authToken) startApp();
else showLogin();
