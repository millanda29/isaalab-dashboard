/* ==========================================================================
   ISAALAB Command Center v3 — Client Application
   Sidebar Layout · Ctrl+K Palette · Dual Live Charts · Full Ops Suite
   ========================================================================== */

const i18n = {
    es: {
        grpMonitoring: 'Monitoreo', grpOperations: 'Operaciones', grpSystem: 'Sistema',
        tabOverview: 'Resumen', tabContainers: 'Contenedores', tabNetwork: 'Red y VPN',
        tabStorage: 'Almacenamiento', tabBackups: 'Backups', tabJournal: 'Logs del Host',
        tabSecurity: 'Seguridad', tabControl: 'Control y Energía', tabProcesses: 'Procesos',
        tabServices: 'Servicios', logout: 'Salir', quickSearch: 'Buscar acción o contenedor...',
        cpu: 'CPU', ram: 'RAM', disk: 'DISCO /',
        liveTelemetry: 'CPU y Memoria en vivo', liveNetwork: 'Tráfico de Red (KB/s)',
        serviceLauncher: 'Servicios y Accesos Rápidos', systemInfo: 'Especificaciones del Host',
        filterAll: 'Todos', filterRunning: 'Activos', filterStopped: 'Detenidos', filterAlerts: 'Alertas',
        name: 'Contenedor / Imagen', statusCol: 'Estado', ports: 'Puertos', actions: 'Acciones',
        loading: 'Cargando...', error: 'Error al cargar datos', online: 'En línea', offline: 'Sin conexión',
        noContainers: 'No hay contenedores para mostrar'
    },
    en: {
        grpMonitoring: 'Monitoring', grpOperations: 'Operations', grpSystem: 'System',
        tabOverview: 'Overview', tabContainers: 'Containers', tabNetwork: 'Network & VPN',
        tabStorage: 'Storage', tabBackups: 'Backups', tabJournal: 'Host Logs',
        tabSecurity: 'Security', tabControl: 'Power & Control', tabProcesses: 'Processes',
        tabServices: 'Services', logout: 'Logout', quickSearch: 'Search action or container...',
        cpu: 'CPU', ram: 'RAM', disk: 'DISK /',
        liveTelemetry: 'Live CPU & Memory', liveNetwork: 'Live Network (KB/s)',
        serviceLauncher: 'Services & Quick Launch', systemInfo: 'Host Specifications',
        filterAll: 'All', filterRunning: 'Running', filterStopped: 'Stopped', filterAlerts: 'Alerts',
        name: 'Container / Image', statusCol: 'Status', ports: 'Ports', actions: 'Actions',
        loading: 'Loading...', error: 'Failed to load data', online: 'Online', offline: 'Offline',
        noContainers: 'No containers to display'
    }
};

const PAGE_TITLES = {
    resumen: ['Resumen', 'Overview'],
    contenedores: ['Contenedores Docker', 'Docker Containers'],
    red: ['Red y Tailscale VPN', 'Network & Tailscale VPN'],
    almacenamiento: ['Almacenamiento y Disco', 'Storage & Disk'],
    backups: ['Centro de Backups', 'Backup Center'],
    journal: ['Logs del Host (journalctl)', 'Host Logs (journalctl)'],
    seguridad: ['Seguridad y Firewall', 'Security & Firewall'],
    monitor: ['Control y Energía', 'Power & Control'],
    procesos: ['Procesos del Sistema', 'System Processes'],
    servicios: ['Servicios systemd', 'Systemd Services'],
    wifi: ['Wi-Fi', 'Wi-Fi']
};

let currentLang = localStorage.getItem('isaalab_lang') || 'es';
let currentTheme = localStorage.getItem('isaalab_theme') || 'dark';
let sidebarCollapsed = localStorage.getItem('isaalab_sb_collapsed') === '1';
let authToken = sessionStorage.getItem('dashAuth') || null;
let activeTab = 'resumen';

let refreshIntervalMs = 5000;
let autoRefreshPaused = false;
let refreshTimer = null;

let telemetryChart = null;
let networkChart = null;
const telemetryHistory = { labels: [], cpu: [], mem: [] };
const networkHistory = { labels: [], rx: [], tx: [] };

let lastSystemInfo = null;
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
let rawJournalLines = [];

let currentLogId = null;
let logTail = 100;
let rawLogLines = [];
let logFollowTimer = null;

let execTargetId = null;
let wifiTargetSsid = null;
let aptTimer = null;

let dialogResolver = null;
let dialogExpectedText = null;

let cmdItems = [];
let cmdSelectedIndex = 0;

const RING_CIRCUMFERENCE = 175.93;

function t(key) { return (i18n[currentLang] && i18n[currentLang][key]) || key; }

function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons();
}

function formatBytes(bytes) {
    const b = Number(bytes) || 0;
    if (b >= 1073741824) return (b / 1073741824).toFixed(1) + ' GiB';
    if (b >= 1048576) return (b / 1048576).toFixed(1) + ' MiB';
    if (b >= 1024) return (b / 1024).toFixed(1) + ' KiB';
    return b + ' B';
}

/* ==================== SIDEBAR, THEME & LANG ==================== */

function applySidebarState() {
    const layout = document.getElementById('appLayout');
    if (layout) layout.classList.toggle('sb-collapsed', sidebarCollapsed);
    const btn = document.getElementById('sidebarToggleBtn');
    if (btn) {
        btn.innerHTML = `<i data-lucide="${sidebarCollapsed ? 'panel-left-open' : 'panel-left-close'}"></i>`;
        refreshIcons();
    }
}

function toggleSidebar() {
    if (window.innerWidth <= 960) {
        const sb = document.getElementById('sidebar');
        const bd = document.getElementById('sidebarBackdrop');
        const isOpen = sb.classList.contains('mobile-open');
        sb.classList.toggle('mobile-open', !isOpen);
        bd.classList.toggle('open', !isOpen);
    } else {
        sidebarCollapsed = !sidebarCollapsed;
        localStorage.setItem('isaalab_sb_collapsed', sidebarCollapsed ? '1' : '0');
        applySidebarState();
    }
}

function closeMobileSidebar() {
    document.getElementById('sidebar').classList.remove('mobile-open');
    document.getElementById('sidebarBackdrop').classList.remove('open');
}

function applyTheme() {
    document.body.classList.toggle('light', currentTheme === 'light');
    const iconEl = document.getElementById('themeIcon');
    if (iconEl) iconEl.setAttribute('data-lucide', currentTheme === 'light' ? 'moon' : 'sun');
    refreshIcons();
    updateChartsTheme();
}

function toggleTheme() {
    currentTheme = currentTheme === 'light' ? 'dark' : 'light';
    localStorage.setItem('isaalab_theme', currentTheme);
    applyTheme();
}

function applyLang() {
    document.getElementById('langLabel').textContent = currentLang.toUpperCase();
    document.querySelectorAll('[data-i18n]').forEach(el => {
        el.textContent = t(el.dataset.i18n);
    });
    updatePageTitle();
}

function toggleLang() {
    currentLang = currentLang === 'es' ? 'en' : 'es';
    localStorage.setItem('isaalab_lang', currentLang);
    applyLang();
}

function updatePageTitle() {
    const pair = PAGE_TITLES[activeTab] || [activeTab, activeTab];
    document.getElementById('pageTitle').textContent = currentLang === 'en' ? pair[1] : pair[0];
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
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 220); }, 3400);
}

async function copyText(text) {
    if (!text) return;
    try {
        await navigator.clipboard.writeText(text);
        toast('Copiado al portapapeles', 'success');
    } catch { toast('No se pudo copiar automáticamente', 'error'); }
}

/* ==================== MODALS, DIALOG & CTRL+K ==================== */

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
        if (e.target.id === 'dialogModal') resolveDialog(false);
        else closeModal(e.target.id);
    }
});

window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (authToken) openCommandPalette();
        return;
    }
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

        document.getElementById('dialogCancelBtn').style.display = infoOnly ? 'none' : '';
        const okBtn = document.getElementById('dialogOkBtn');
        okBtn.textContent = infoOnly ? 'Entendido' : okLabel;
        okBtn.className = 'btn ' + (infoOnly ? 'btn-primary' : okClass);
        openModal('dialogModal');
    });
}

function resolveDialog(confirmed) {
    if (!dialogResolver) { closeModal('dialogModal'); return; }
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

/* Command Palette */
function openCommandPalette() {
    document.getElementById('cmdSearchInput').value = '';
    cmdSelectedIndex = 0;
    openModal('cmdModal');
    renderCommandPalette();
    setTimeout(() => document.getElementById('cmdSearchInput').focus(), 40);
}

function buildCommandPaletteItems() {
    const items = [
        { icon: 'layout-dashboard', label: 'Ir a Resumen', cat: 'Vista', run: () => switchTab('resumen') },
        { icon: 'boxes', label: 'Ir a Contenedores Docker', cat: 'Vista', run: () => switchTab('contenedores') },
        { icon: 'network', label: 'Ir a Red y Tailscale VPN', cat: 'Vista', run: () => switchTab('red') },
        { icon: 'hard-drive', label: 'Ir a Almacenamiento', cat: 'Vista', run: () => switchTab('almacenamiento') },
        { icon: 'database-backup', label: 'Ir a Centro de Backups', cat: 'Vista', run: () => switchTab('backups') },
        { icon: 'scroll-text', label: 'Ir a Logs del Host (journalctl)', cat: 'Vista', run: () => switchTab('journal') },
        { icon: 'shield-check', label: 'Ir a Seguridad y Firewall UFW', cat: 'Vista', run: () => switchTab('seguridad') },
        { icon: 'sliders-horizontal', label: 'Ir a Control y Energía', cat: 'Vista', run: () => switchTab('monitor') },
        { icon: 'cpu', label: 'Ir a Procesos', cat: 'Vista', run: () => switchTab('procesos') },
        { icon: 'cog', label: 'Ir a Servicios systemd', cat: 'Vista', run: () => switchTab('servicios') },
        { icon: 'wifi', label: 'Ir a Wi-Fi', cat: 'Vista', run: () => switchTab('wifi') },
        { icon: 'play', label: 'Ejecutar backup ahora (MariaDB + Vaultwarden)', cat: 'Acción', run: () => { switchTab('backups'); triggerBackupNow(); } },
        { icon: 'refresh-cw', label: 'Actualizar datos ahora', cat: 'Acción', run: () => manualRefresh() },
        { icon: 'sun', label: 'Cambiar tema (Oscuro / Claro)', cat: 'Acción', run: () => toggleTheme() },
        { icon: 'layers', label: 'Ver Imágenes y Disco Docker', cat: 'Docker', run: () => showImages() },
        { icon: 'share-2', label: 'Ver Redes Docker', cat: 'Docker', run: () => showNetworks() }
    ];

    if (containerData) {
        const allC = [
            ...(containerData.groups || []).flatMap(g => g.containers || []),
            ...(containerData.standalone || [])
        ];
        allC.forEach(c => {
            items.push({ icon: 'scroll-text', label: `Logs: ${c.name}`, cat: 'Contenedor', run: () => showLogs(c.name) });
            items.push({ icon: 'rotate-cw', label: `Reiniciar: ${c.name}`, cat: 'Contenedor', run: () => execAction('restart', c.name) });
            if (c.state === 'running') {
                items.push({ icon: 'terminal', label: `Exec: ${c.name}`, cat: 'Contenedor', run: () => showExec(c.name) });
            }
        });
    }
    return items;
}

function renderCommandPalette() {
    const q = (document.getElementById('cmdSearchInput').value || '').toLowerCase().trim();
    const all = buildCommandPaletteItems();
    cmdItems = q ? all.filter(it => `${it.label} ${it.cat}`.toLowerCase().includes(q)) : all.slice(0, 14);
    cmdSelectedIndex = Math.min(cmdSelectedIndex, Math.max(0, cmdItems.length - 1));

    const listEl = document.getElementById('cmdList');
    if (!cmdItems.length) {
        listEl.innerHTML = '<div class="empty-cell">Sin coincidencias</div>';
        return;
    }
    listEl.innerHTML = cmdItems.map((it, idx) => `
        <div class="cmd-item ${idx === cmdSelectedIndex ? 'selected' : ''}" onclick="executePaletteIndex(${idx})">
            <span class="cmd-item-left"><i data-lucide="${it.icon}"></i> <span>${escapeHtml(it.label)}</span></span>
            <span class="cmd-item-cat">${escapeHtml(it.cat)}</span>
        </div>
    `).join('');
    refreshIcons();
}

function handleCommandPaletteKey(e) {
    if (e.key === 'ArrowDown') {
        e.preventDefault();
        cmdSelectedIndex = (cmdSelectedIndex + 1) % Math.max(1, cmdItems.length);
        renderCommandPalette();
    } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        cmdSelectedIndex = (cmdSelectedIndex - 1 + Math.max(1, cmdItems.length)) % Math.max(1, cmdItems.length);
        renderCommandPalette();
    } else if (e.key === 'Enter') {
        e.preventDefault();
        executePaletteIndex(cmdSelectedIndex);
    }
}

function executePaletteIndex(idx) {
    const it = cmdItems[idx];
    if (!it) return;
    closeModal('cmdModal');
    it.run();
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
    if (!u || !p) { errEl.textContent = 'Ingresa usuario y contraseña'; return; }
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

/* ==================== APP LIFECYCLE & NAVIGATION ==================== */

function startApp() {
    document.getElementById('logoutBtn').style.display = '';
    initCharts();
    loadIp();
    loadSystemDetails();
    loadAppsHealth();
    loadBackups(true);
    refreshActiveData();
    startRefreshLoop();
}

function startRefreshLoop() {
    stopRefreshLoop();
    if (autoRefreshPaused || refreshIntervalMs <= 0) return;
    refreshTimer = setInterval(() => {
        if (!document.hidden && authToken) refreshActiveData();
    }, refreshIntervalMs);
}

function stopRefreshLoop() {
    if (refreshTimer) { clearInterval(refreshTimer); refreshTimer = null; }
}

function toggleAutoRefresh() {
    autoRefreshPaused = !autoRefreshPaused;
    const btn = document.getElementById('autoRefreshToggle');
    btn.innerHTML = `<i data-lucide="${autoRefreshPaused ? 'play' : 'pause'}"></i>`;
    refreshIcons();
    if (autoRefreshPaused) { stopRefreshLoop(); toast('Auto-actualización pausada', 'info'); }
    else { startRefreshLoop(); refreshActiveData(); toast('Auto-actualización activa', 'success'); }
}

function setRefreshInterval(val) {
    refreshIntervalMs = parseInt(val, 10) || 0;
    if (refreshIntervalMs === 0) stopRefreshLoop();
    else {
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
        await Promise.all([loadSystem(), loadContainers(), loadNetworkOverview(true)]);
    } else if (activeTab === 'contenedores') {
        await Promise.all([loadSystem(), loadContainers(), loadStats()]);
    } else if (activeTab === 'red') {
        await Promise.all([loadSystem(), loadNetworkOverview(false), loadPorts()]);
    } else if (activeTab === 'almacenamiento') {
        await Promise.all([loadSystem(), loadStorageView()]);
    } else if (activeTab === 'backups') {
        await Promise.all([loadSystem(), loadBackups(false)]);
    } else if (activeTab === 'journal') {
        await loadSystem();
    } else if (activeTab === 'seguridad') {
        await Promise.all([loadSystem(), loadSecurity()]);
    } else if (activeTab === 'monitor') {
        await Promise.all([loadSystem(), loadPowerStatus(), loadKeyboardStatus(), loadAptStatus()]);
    } else if (activeTab === 'procesos') {
        await Promise.all([loadSystem(), loadProcesses()]);
    } else if (activeTab === 'servicios') {
        await Promise.all([loadSystem(), loadServices()]);
    } else if (activeTab === 'wifi') {
        await Promise.all([loadSystem(), loadWifiStatus(), loadWifiConnections()]);
    }
}

function switchTab(id) {
    activeTab = id;
    closeMobileSidebar();
    document.querySelectorAll('.sb-item[data-tab]').forEach(el => el.classList.toggle('active', el.dataset.tab === id));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === 'tab-' + id));
    updatePageTitle();

    if (id === 'contenedores') { loadContainers(); loadStats(); }
    if (id === 'red') { loadNetworkOverview(false); loadPorts(); }
    if (id === 'almacenamiento') loadStorageView();
    if (id === 'backups') loadBackups(false);
    if (id === 'journal') loadJournal();
    if (id === 'seguridad') loadSecurity();
    if (id === 'monitor') { loadPowerStatus(); loadKeyboardStatus(); loadAptStatus(); }
    if (id === 'procesos') loadProcesses();
    if (id === 'servicios') loadServices();
    if (id === 'wifi') { loadWifiStatus(); loadWifiConnections(); }
}

/* ==================== CHARTS & OVERVIEW TELEMETRY ==================== */

function makeChartOptions(unit, maxY) {
    return {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        animation: { duration: 260 },
        plugins: {
            legend: { display: false },
            tooltip: {
                backgroundColor: 'rgba(9, 14, 28, 0.94)',
                titleColor: '#f1f5f9',
                bodyColor: '#cbd5e1',
                borderColor: 'rgba(148,163,184,0.2)',
                borderWidth: 1,
                padding: 9,
                callbacks: { label: (ctx) => `${ctx.dataset.label}: ${ctx.parsed.y.toFixed(1)} ${unit}` }
            }
        },
        scales: {
            x: { grid: { display: false }, ticks: { color: '#64748b', maxTicksLimit: 6, font: { size: 10, family: 'JetBrains Mono' } } },
            y: {
                min: 0,
                ...(maxY ? { max: maxY } : {}),
                grid: { color: 'rgba(148, 163, 184, 0.1)' },
                ticks: { color: '#64748b', font: { size: 10, family: 'JetBrains Mono' }, callback: (v) => v + (unit === '%' ? '%' : '') }
            }
        }
    };
}

function initCharts() {
    const c1 = document.getElementById('telemetryChart');
    if (c1 && !telemetryChart) {
        const ctx = c1.getContext('2d');
        const gCpu = ctx.createLinearGradient(0, 0, 0, 175);
        gCpu.addColorStop(0, 'rgba(56,189,248,0.28)'); gCpu.addColorStop(1, 'rgba(56,189,248,0)');
        const gMem = ctx.createLinearGradient(0, 0, 0, 175);
        gMem.addColorStop(0, 'rgba(34,197,94,0.24)'); gMem.addColorStop(1, 'rgba(34,197,94,0)');

        telemetryChart = new Chart(ctx, {
            type: 'line',
            data: {
                labels: telemetryHistory.labels,
                datasets: [
                    { label: 'CPU', data: telemetryHistory.cpu, borderColor: '#38bdf8', backgroundColor: gCpu, borderWidth: 2, fill: true, tension: 0.35, pointRadius: 0 },
                    { label: 'RAM', data: telemetryHistory.mem, borderColor: '#22c55e', backgroundColor: gMem, borderWidth: 2, fill: true, tension: 0.35, pointRadius: 0 }
                ]
            },
            options: makeChartOptions('%', 100)
        });
    }

    const c2 = document.getElementById('networkChart');
    if (c2 && !networkChart) {
        const ctx2 = c2.getContext('2d');
        const gRx = ctx2.createLinearGradient(0, 0, 0, 175);
        gRx.addColorStop(0, 'rgba(167,139,250,0.28)'); gRx.addColorStop(1, 'rgba(167,139,250,0)');
        const gTx = ctx2.createLinearGradient(0, 0, 0, 175);
        gTx.addColorStop(0, 'rgba(234,179,8,0.22)'); gTx.addColorStop(1, 'rgba(234,179,8,0)');

        networkChart = new Chart(ctx2, {
            type: 'line',
            data: {
                labels: networkHistory.labels,
                datasets: [
                    { label: 'RX', data: networkHistory.rx, borderColor: '#a78bfa', backgroundColor: gRx, borderWidth: 2, fill: true, tension: 0.35, pointRadius: 0 },
                    { label: 'TX', data: networkHistory.tx, borderColor: '#eab308', backgroundColor: gTx, borderWidth: 2, fill: true, tension: 0.35, pointRadius: 0 }
                ]
            },
            options: makeChartOptions('KB/s', null)
        });
    }
    updateChartsTheme();
}

function updateChartsTheme() {
    const gridColor = currentTheme === 'light' ? 'rgba(15,23,42,0.07)' : 'rgba(148,163,184,0.1)';
    [telemetryChart, networkChart].forEach(ch => {
        if (!ch) return;
        ch.options.scales.y.grid.color = gridColor;
        ch.update('none');
    });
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

function updateSmartAlerts() {
    const alerts = [];
    if (lastSystemInfo) {
        if (lastSystemInfo.memoryPercent >= 85) {
            alerts.push({ cls: 'danger', icon: 'alert-triangle', text: `Uso de RAM elevado: ${lastSystemInfo.memoryPercent.toFixed(1)}%`, action: () => switchTab('procesos'), label: 'Ver procesos' });
        }
        if (lastSystemInfo.diskPercent >= 80) {
            alerts.push({ cls: 'warn', icon: 'hard-drive', text: `Disco / al ${lastSystemInfo.diskPercent.toFixed(1)}% de capacidad`, action: () => switchTab('almacenamiento'), label: 'Ver disco' });
        }
    }
    if (containerData) {
        if (containerData.unhealthy > 0) {
            alerts.push({ cls: 'danger', icon: 'heart-crack', text: `${containerData.unhealthy} contenedor(es) en estado UNHEALTHY`, action: () => { switchTab('contenedores'); setContainerFilter('unhealthy'); }, label: 'Revisar' });
        }
        if (containerData.stopped > 0) {
            alerts.push({ cls: 'warn', icon: 'alert-circle', text: `${containerData.stopped} contenedor(es) detenido(s)`, action: () => { switchTab('contenedores'); setContainerFilter('stopped'); }, label: 'Ver detenidos' });
        }
    }

    const container = document.getElementById('smartAlerts');
    if (!alerts.length) { container.innerHTML = ''; return; }
    container.innerHTML = alerts.map((a, idx) => `
        <div class="alert-banner ${a.cls}">
            <span class="alert-banner-left"><i data-lucide="${a.icon}"></i> <span>${escapeHtml(a.text)}</span></span>
            <button class="btn btn-sm" onclick="window._alertActions[${idx}]()">${escapeHtml(a.label)}</button>
        </div>
    `).join('');
    window._alertActions = alerts.map(a => a.action);
    refreshIcons();
}

async function loadSystem() {
    const statusPill = document.getElementById('serverStatus');
    const statusText = document.getElementById('serverStatusText');
    try {
        const res = await apiFetch('/api/system');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const info = await res.json();
        if (info.error) throw new Error(info.error);
        lastSystemInfo = info;

        const cpu = info.cpuPercent || 0;
        const mem = info.memoryPercent || 0;
        const disk = info.diskPercent || 0;

        setGauge('cpuCircle', 'cpuText', cpu, cpu > 80 ? '#ef4444' : cpu > 55 ? '#eab308' : '#38bdf8');
        setGauge('memCircle', 'memText', mem, mem > 85 ? '#ef4444' : mem > 65 ? '#eab308' : '#22c55e');
        setGauge('diskCircle', 'diskText', disk, disk > 85 ? '#ef4444' : disk > 70 ? '#eab308' : '#a78bfa');

        document.getElementById('cpuDetail').textContent = `Load ${info.loadAvg || '—'} · ${info.cpuCores || '?'} cores`;
        document.getElementById('memDetail').textContent = `${formatBytes(info.memoryUsed)} / ${formatBytes(info.memoryTotal)}`;
        document.getElementById('diskDetail').textContent = `${formatBytes(info.diskUsed)} / ${formatBytes(info.diskTotal)}`;
        document.getElementById('uptimeText').textContent = formatCompactUptime(info.uptime);
        document.getElementById('uptimeDetail').textContent = info.uptime || '—';

        const swapBadge = document.getElementById('swapBadge');
        if (swapBadge) swapBadge.textContent = `Swap: ${(info.swapPercent || 0).toFixed(0)}% (${formatBytes(info.swapUsed || 0)})`;

        statusPill.classList.remove('offline');
        statusText.textContent = t('online');

        const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        telemetryHistory.labels.push(now);
        telemetryHistory.cpu.push(cpu);
        telemetryHistory.mem.push(mem);
        if (telemetryHistory.labels.length > 30) {
            telemetryHistory.labels.shift(); telemetryHistory.cpu.shift(); telemetryHistory.mem.shift();
        }
        if (telemetryChart) telemetryChart.update('none');
        updateSmartAlerts();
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
        if (data.hostname) document.getElementById('sidebarHostname').textContent = data.hostname;
        const lanEl = document.getElementById('sbLanIp');
        lanEl.dataset.copy = data.local || '';
        document.getElementById('sbLanIpVal').textContent = data.local || '—';

        const ts = (data.tailscale || '').trim();
        if (ts) {
            const tsEl = document.getElementById('sbTsIp');
            tsEl.style.display = 'flex';
            tsEl.dataset.copy = ts;
            document.getElementById('sbTsIpVal').textContent = ts;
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
            ['terminal', 'Sistema Operativo', d.os],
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

async function loadAppsHealth() {
    try {
        const res = await apiFetch('/api/ops/apps');
        if (!res.ok) return;
        const apps = await res.json();
        document.getElementById('appsGrid').innerHTML = apps.map(a => `
            <a class="app-tile" href="${escapeHtml(a.url)}" target="_blank" rel="noopener">
                <div class="app-tile-icon ${a.up ? '' : 'down'}"><i data-lucide="${escapeHtml(a.icon || 'globe')}"></i></div>
                <div class="app-tile-body">
                    <div class="app-tile-name">${escapeHtml(a.name)}</div>
                    <div class="app-tile-meta">
                        <span class="state-dot ${a.up ? 'green' : 'red'}"></span>
                        <span>${a.up ? `HTTP ${a.httpCode} · ${a.latencyMs}ms` : 'Offline'}</span>
                    </div>
                </div>
                <i data-lucide="external-link" style="color:var(--text-muted);width:14px;height:14px;"></i>
            </a>
        `).join('');
        refreshIcons();
    } catch {}
}

/* ==================== NETWORK & TAILSCALE ==================== */

async function loadNetworkOverview(chartOnly = false) {
    try {
        const res = await apiFetch('/api/ops/network');
        if (!res.ok) return;
        const d = await res.json();

        const rx = d.rxKbps || 0;
        const tx = d.txKbps || 0;
        document.getElementById('netRxNow').textContent = rx.toFixed(1);
        document.getElementById('netTxNow').textContent = tx.toFixed(1);

        const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        networkHistory.labels.push(now);
        networkHistory.rx.push(rx);
        networkHistory.tx.push(tx);
        if (networkHistory.labels.length > 30) {
            networkHistory.labels.shift(); networkHistory.rx.shift(); networkHistory.tx.shift();
        }
        if (networkChart) networkChart.update('none');

        if (chartOnly) return;

        // Tailscale Peers
        const ts = d.tailscale || {};
        const tsBadge = document.getElementById('tsStateBadge');
        tsBadge.textContent = ts.available ? `${ts.backendState} · ${ts.selfIp}` : 'No disponible';
        const peers = ts.peers || [];
        const peersEl = document.getElementById('tailscalePeers');
        if (!peers.length) {
            peersEl.innerHTML = '<div class="empty-cell">Sin dispositivos Tailscale registrados</div>';
        } else {
            peersEl.innerHTML = peers.map(p => `
                <div class="peer-card">
                    <div class="peer-head">
                        <span class="peer-name">
                            <span class="state-dot ${p.online ? 'green' : 'red'}"></span>
                            <span>${escapeHtml(p.hostname || 'unknown')}</span>
                        </span>
                        <span class="badge ${p.online ? 'badge-green' : 'badge-neutral'}">${p.online ? 'Online' : 'Offline'}</span>
                    </div>
                    <div class="peer-meta">
                        <span style="cursor:pointer;" onclick="copyText('${escapeHtml(p.ip)}')" title="Copiar IP">${escapeHtml(p.ip)}</span>
                        <span>${escapeHtml(p.os)}</span>
                    </div>
                    <div class="peer-meta text-muted">
                        <span>RX ${formatBytes(p.rxBytes)} · TX ${formatBytes(p.txBytes)}</span>
                        <span>${p.curAddr ? 'Directo' : (p.relay ? 'Relay ' + escapeHtml(p.relay) : '—')}</span>
                    </div>
                </div>
            `).join('');
        }

        // Interfaces table
        const cntMap = {};
        (d.counters || []).forEach(c => { cntMap[c.iface] = c; });
        const ifBody = document.getElementById('interfacesBody');
        ifBody.innerHTML = (d.interfaces || []).map(i => {
            const c = cntMap[i.name] || { rxBytes: 0, txBytes: 0 };
            const isUp = i.state === 'UP' || i.name === 'tailscale0';
            return `
                <tr>
                    <td class="text-mono"><strong>${escapeHtml(i.name)}</strong></td>
                    <td><span class="badge ${isUp ? 'badge-green' : 'badge-neutral'}">${escapeHtml(i.state)}</span></td>
                    <td class="text-mono">${escapeHtml(i.addrs || '—')}</td>
                    <td class="text-mono">${formatBytes(c.rxBytes)}</td>
                    <td class="text-mono">${formatBytes(c.txBytes)}</td>
                </tr>
            `;
        }).join('') || '<tr><td colspan="5" class="empty-cell">Sin interfaces</td></tr>';
    } catch {}
}

/* ==================== STORAGE VIEW ==================== */

async function loadStorageView() {
    try {
        const [stRes, dkRes] = await Promise.all([
            apiFetch('/api/ops/storage'),
            apiFetch('/api/docker/disk')
        ]);
        const st = await stRes.json();
        const dk = await dkRes.json();

        document.getElementById('storageDockerCards').innerHTML = (Array.isArray(dk) ? dk : []).map(d => `
            <div class="disk-mini-card">
                <div class="d-type">Docker · ${escapeHtml(d.type)}</div>
                <div class="d-size">${escapeHtml(d.size)}</div>
                <div class="d-meta">${escapeHtml(d.active)}/${escapeHtml(d.total)} activos · liberable ${escapeHtml(d.reclaimable)}</div>
            </div>
        `).join('');

        document.getElementById('storageMounts').innerHTML = (st.mounts || []).map(m => {
            const pct = parseInt(m.percent, 10) || 0;
            const color = pct > 85 ? '#ef4444' : pct > 70 ? '#eab308' : '#38bdf8';
            return `
                <div class="storage-bar-item">
                    <div class="storage-bar-head">
                        <span class="text-mono"><strong>${escapeHtml(m.target)}</strong> <span class="text-muted">(${escapeHtml(m.source)})</span></span>
                        <span class="text-mono">${formatBytes(m.used)} / ${formatBytes(m.size)} (<strong>${escapeHtml(m.percent)}</strong>)</span>
                    </div>
                    <div class="progress-track"><div class="progress-fill" style="width:${pct}%;background:${color};"></div></div>
                </div>
            `;
        }).join('') || '<div class="empty-cell">Sin particiones</div>';

        const folders = st.folders || [];
        const maxB = folders.length ? Math.max(...folders.map(f => f.bytes || 1)) : 1;
        document.getElementById('storageFolders').innerHTML = folders.map(f => {
            const pct = Math.max(3, Math.round((f.bytes * 100) / maxB));
            return `
                <div class="storage-bar-item">
                    <div class="storage-bar-head">
                        <span class="text-mono">${escapeHtml(f.path)}</span>
                        <span class="text-mono"><strong>${formatBytes(f.bytes)}</strong></span>
                    </div>
                    <div class="progress-track"><div class="progress-fill" style="width:${pct}%;"></div></div>
                </div>
            `;
        }).join('') || '<div class="empty-cell">Sin datos</div>';
    } catch {}
}

/* ==================== BACKUPS CENTER ==================== */

async function loadBackups(badgeOnly = false) {
    try {
        const res = await apiFetch('/api/ops/backups');
        if (!res.ok) return;
        const d = await res.json();
        document.getElementById('sbBackupCount').textContent = d.count ?? 0;
        if (badgeOnly) return;

        document.getElementById('bkCount').textContent = d.count ?? 0;
        document.getElementById('bkSize').textContent = d.totalSize || '0B';
        document.getElementById('bkTimer').textContent = d.timer || 'Diario 03:30';
        document.getElementById('backupLog').textContent = d.log || 'Sin registros';

        const body = document.getElementById('backupsBody');
        if (!d.files || !d.files.length) {
            body.innerHTML = '<tr><td colspan="4" class="empty-cell">Aún no hay copias generadas</td></tr>';
            return;
        }
        body.innerHTML = d.files.map(f => `
            <tr>
                <td class="text-mono"><strong>${escapeHtml(f.name)}</strong></td>
                <td><span class="badge ${f.type === 'MariaDB' ? 'badge-blue' : 'badge-purple'}">${escapeHtml(f.type)}</span></td>
                <td class="text-mono">${formatBytes(f.sizeBytes)}</td>
                <td class="text-mono text-muted">${escapeHtml(f.date)}</td>
            </tr>
        `).join('');
    } catch {}
}

async function triggerBackupNow() {
    const btn = document.getElementById('runBackupBtn');
    btn.disabled = true;
    toast('Ejecutando backup de MariaDB y Vaultwarden...', 'info');
    try {
        const res = await apiFetch('/api/ops/backups/run', { method: 'POST' });
        const d = await res.json();
        if (d.status === 'ok') toast('Backup completado correctamente', 'success');
        else toast('Error ejecutando backup', 'error');
        await loadBackups(false);
    } catch { toast('Error ejecutando backup', 'error'); }
    finally { btn.disabled = false; }
}

/* ==================== JOURNALCTL VIEWER ==================== */

async function loadJournal() {
    const unit = document.getElementById('journalUnit').value;
    const prio = document.getElementById('journalPriority').value;
    const lines = document.getElementById('journalLines').value;
    document.getElementById('journalContent').textContent = 'Cargando journalctl...';
    try {
        const res = await apiFetch(`/api/ops/journal?unit=${encodeURIComponent(unit)}&priority=${encodeURIComponent(prio)}&lines=${lines}`);
        const d = await res.json();
        rawJournalLines = d.lines || [];
        renderJournal();
    } catch {
        document.getElementById('journalContent').textContent = 'Error leyendo journalctl';
    }
}

function renderJournal() {
    const q = (document.getElementById('journalSearch').value || '').toLowerCase();
    const lines = q ? rawJournalLines.filter(l => l.toLowerCase().includes(q)) : rawJournalLines;
    const pre = document.getElementById('journalContent');
    pre.innerHTML = lines.map(line => {
        const safe = escapeHtml(line);
        if (/error|failed|fatal|crit|denied/i.test(line)) return `<span class="log-line-err">${safe}</span>`;
        if (/warn/i.test(line)) return `<span class="log-line-warn">${safe}</span>`;
        if (/started|active|accepted|success/i.test(line)) return `<span class="log-line-ok">${safe}</span>`;
        return safe;
    }).join('\n') || '<span class="text-muted">Sin entradas para este filtro</span>';
    pre.scrollTop = pre.scrollHeight;
}

/* ==================== SECURITY VIEW ==================== */

async function loadSecurity() {
    try {
        const res = await apiFetch('/api/ops/security');
        const d = await res.json();

        const ufwEl = document.getElementById('secUfwVal');
        ufwEl.textContent = d.ufwActive ? 'Activo' : 'Inactivo';
        ufwEl.style.color = d.ufwActive ? 'var(--green)' : 'var(--red)';
        document.getElementById('secUfwCount').textContent = `${(d.ufwRules || []).length} reglas configuradas`;

        document.getElementById('secSessionsVal').textContent = (d.activeSessions || []).length;
        document.getElementById('secFailedUnits').textContent = `${d.failedUnits || 0} unidades systemd fallidas`;

        const rebEl = document.getElementById('secRebootVal');
        rebEl.textContent = d.rebootRequired ? 'Requerido' : 'No requerido';
        rebEl.style.color = d.rebootRequired ? 'var(--yellow)' : 'var(--green)';

        document.getElementById('secUfwRules').textContent = (d.ufwRules || []).join('\n') || 'Sin reglas listadas';
        document.getElementById('secRecentLogins').textContent = (d.recentLogins || []).join('\n') || 'Sin registros';

        const sshPre = document.getElementById('secSshEvents');
        sshPre.innerHTML = (d.sshEvents || []).map(line => {
            const safe = escapeHtml(line);
            if (/failed|invalid/i.test(line)) return `<span class="log-line-err">${safe}</span>`;
            if (/accepted/i.test(line)) return `<span class="log-line-ok">${safe}</span>`;
            return safe;
        }).join('\n') || '<span class="text-muted">Sin eventos SSH en las últimas 24 horas</span>';
    } catch {}
}

/* ==================== DOCKER CONTAINERS ==================== */

async function loadContainers() {
    try {
        const res = await apiFetch('/api/docker/containers/grouped');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        containerData = await res.json();

        const sbBadge = document.getElementById('sbContainerCount');
        sbBadge.textContent = `${containerData.running}/${containerData.total}`;
        sbBadge.classList.toggle('warn', containerData.unhealthy > 0 || containerData.stopped > 0);

        document.getElementById('overviewContainerSummary').innerHTML = `
            <div class="disk-mini-card"><div class="d-type">Total</div><div class="d-size">${containerData.total}</div><div class="d-meta">${(containerData.groups || []).length} stacks Compose</div></div>
            <div class="disk-mini-card"><div class="d-type">Activos</div><div class="d-size" style="color:var(--green);">${containerData.running}</div><div class="d-meta">En ejecución</div></div>
            <div class="disk-mini-card"><div class="d-type">Detenidos</div><div class="d-size" style="color:${containerData.stopped ? 'var(--yellow)' : 'var(--text)'};">${containerData.stopped}</div><div class="d-meta">Exited / Paused</div></div>
            <div class="disk-mini-card"><div class="d-type">Alertas Health</div><div class="d-size" style="color:${containerData.unhealthy ? 'var(--red)' : 'var(--green)'};">${containerData.unhealthy}</div><div class="d-meta">Unhealthy</div></div>
        `;

        renderContainers();
        updateSmartAlerts();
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
    document.querySelectorAll('#containers tr.group-header').forEach(h => h.classList.toggle('collapsed', allGroupsCollapsed));
    filterContainers();
}

function setContainerFilter(f) {
    containerFilter = f;
    document.querySelectorAll('#containerFilters .filter-pill').forEach(btn => btn.classList.toggle('active', btn.dataset.filter === f));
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
            const hostPort = m[1], proto = m[3];
            const isLocalOnly = p.startsWith('127.0.0.1:');
            const key = hostPort + '/' + proto;
            if (seen.has(key)) return;
            seen.add(key);
            if (!isLocalOnly && proto === 'tcp' && ['80', '443', '8080'].includes(hostPort)) {
                const scheme = hostPort === '443' ? 'https' : 'http';
                chips.push(`<a class="port-chip" href="${scheme}://${escapeHtml(host)}:${hostPort}" target="_blank" rel="noopener">:${hostPort} <i data-lucide="external-link" style="width:11px;height:11px;"></i></a>`);
            } else {
                chips.push(`<span class="port-chip internal" title="${escapeHtml(p)}">${isLocalOnly ? 'local:' : ':'}${hostPort}/${proto}</span>`);
            }
        }
    });

    if (!chips.length) {
        return portsStr.split(',').slice(0, 2).map(s => `<span class="port-chip internal">${escapeHtml(s.trim())}</span>`).join('');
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
    const key = escapeHtml(g.project), name = escapeHtml(displayName || g.project), sum = g.summary;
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
                        <button class="act-btn green" title="Iniciar stack" onclick="execGroup('start','${key}')"><i data-lucide="play"></i></button>
                        <button class="act-btn red" title="Detener stack" onclick="execGroup('stop','${key}')"><i data-lucide="square"></i></button>
                        <button class="act-btn yellow" title="Reiniciar stack" onclick="execGroup('restart','${key}')"><i data-lucide="rotate-cw"></i></button>
                    </span>
                </div>
            </td>
        </tr>
    `;
}

function containerRow(c, groupKey) {
    const isUp = c.state === 'running', isPaused = c.state === 'paused';
    const dotCls = isUp ? 'green' : isPaused ? 'yellow' : 'red';
    const safeName = escapeHtml(c.name), jsName = c.name.replace(/'/g, "\\'");

    let healthBadge = '';
    if (c.health === 'healthy') healthBadge = '<span class="badge badge-green"><i data-lucide="heart-pulse" style="width:11px;height:11px;"></i> healthy</span>';
    else if (c.health === 'unhealthy') healthBadge = '<span class="badge badge-red"><i data-lucide="alert-circle" style="width:11px;height:11px;"></i> unhealthy</span>';
    else if (c.health === 'starting') healthBadge = '<span class="badge badge-yellow">starting</span>';

    const cleanStatus = escapeHtml(c.status.replace(/\s*\((healthy|unhealthy|health: starting)\)/g, ''));

    return `
        <tr class="group-container"
            data-name="${escapeHtml((c.name + ' ' + c.image + ' ' + (c.ports || '') + ' ' + groupKey).toLowerCase())}"
            data-state="${escapeHtml(c.state)}" data-health="${escapeHtml(c.health || 'none')}" data-group="${escapeHtml(groupKey)}">
            <td><span class="state-dot ${dotCls}"></span></td>
            <td>
                <div class="container-name-cell">
                    <div class="container-name-main"><span>${safeName}</span>${healthBadge}</div>
                    <span class="container-image-sub" title="${escapeHtml(c.image)}">${escapeHtml(c.image)}</span>
                </div>
            </td>
            <td><span class="${isUp ? '' : 'text-muted'}" style="font-size:0.79rem;">${cleanStatus}</span></td>
            <td>${formatPortsHtml(c.ports)}</td>
            <td><div class="mini-metric"><span class="mini-metric-val" id="cpu-${safeName}">—</span><div class="mini-bar"><div class="mini-bar-fill" id="cpubar-${safeName}" style="width:0%;"></div></div></div></td>
            <td><div class="mini-metric"><span class="mini-metric-val" id="mem-${safeName}">—</span><div class="mini-bar"><div class="mini-bar-fill" id="membar-${safeName}" style="width:0%;background:#22c55e;"></div></div></div></td>
            <td>
                <div class="action-group">
                    <button class="act-btn blue" onclick="showLogs('${jsName}')" title="Ver logs"><i data-lucide="scroll-text"></i></button>
                    <button class="act-btn purple" onclick="showDetails('${jsName}')" title="Inspect JSON"><i data-lucide="file-code-2"></i></button>
                    ${isUp ? `<button class="act-btn blue" onclick="showExec('${jsName}')" title="Exec"><i data-lucide="terminal"></i></button>` : ''}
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

function toggleGroup(header) { header.classList.toggle('collapsed'); filterContainers(); }

function filterContainers() {
    const q = (document.getElementById('searchInput').value || '').toLowerCase().trim();
    const visibleByGroup = {};
    document.querySelectorAll('#containers tr.group-container').forEach(tr => {
        const textMatch = !q || (tr.dataset.name || '').includes(q);
        const st = tr.dataset.state, hl = tr.dataset.health;
        let statusMatch = true;
        if (containerFilter === 'running') statusMatch = st === 'running';
        else if (containerFilter === 'stopped') statusMatch = st !== 'running';
        else if (containerFilter === 'unhealthy') statusMatch = hl === 'unhealthy' || st === 'restarting' || st === 'dead';

        const header = document.querySelector(`#containers tr.group-header[data-group="${CSS.escape(tr.dataset.group)}"]`);
        const isCollapsed = !q && containerFilter === 'all' && header && header.classList.contains('collapsed');
        const matches = textMatch && statusMatch;
        if (matches) visibleByGroup[tr.dataset.group] = (visibleByGroup[tr.dataset.group] || 0) + 1;
        tr.style.display = (matches && !isCollapsed) ? '' : 'none';
    });
    document.querySelectorAll('#containers tr.group-header').forEach(h => {
        h.style.display = (q || containerFilter !== 'all') && !(visibleByGroup[h.dataset.group]) ? 'none' : '';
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
        message: `Se ejecutará "${action}" sobre "${id}".`,
        icon: action === 'stop' ? 'square' : 'rotate-cw',
        okLabel: labels[action].charAt(0).toUpperCase() + labels[action].slice(1),
        okClass: action === 'stop' ? 'btn-danger' : 'btn-primary'
    });
    if (!ok) return;
    try {
        const res = await apiFetch(`/api/docker/${action}/${encodeURIComponent(id)}`, { method: 'POST' });
        const d = await res.json();
        if (d.status === 'ok') { toast(`Acción "${action}" en ${id}`, 'success'); loadContainers(); loadStats(); }
        else toast(d.error || 'Error', 'error');
    } catch { toast('Error ejecutando acción', 'error'); }
}

async function execGroup(action, key) {
    let ids = [];
    if (key === '__standalone__') ids = (containerData.standalone || []).map(c => c.name);
    else { const g = (containerData.groups || []).find(x => x.project === key); if (g) ids = g.containers.map(c => c.name); }
    if (!ids.length) return;
    const label = { start: 'iniciar', stop: 'detener', restart: 'reiniciar' }[action];
    const ok = await showDialog({
        title: `Stack "${key}"`,
        message: `¿${label.toUpperCase()} los ${ids.length} contenedores de este stack?`,
        icon: 'folder-kanban', okLabel: label, okClass: action === 'stop' ? 'btn-danger' : 'btn-warning'
    });
    if (!ok) return;
    const res = await apiFetch('/api/docker/batch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ids }) });
    const d = await res.json();
    toast(d.status === 'ok' ? `Stack "${key}" actualizado` : (d.error || 'Error'), d.status === 'ok' ? 'success' : 'error');
    loadContainers();
}

async function removeContainer(id) {
    const ok = await showDialog({ title: `Eliminar "${id}"`, message: 'Se eliminará el contenedor conservando volúmenes.', icon: 'trash-2', okLabel: 'Eliminar', okClass: 'btn-danger' });
    if (!ok) return;
    const res = await apiFetch(`/api/docker/remove/${encodeURIComponent(id)}?force=true`, { method: 'POST' });
    const d = await res.json();
    toast(d.status === 'ok' ? `Contenedor ${id} eliminado` : (d.error || 'Error'), d.status === 'ok' ? 'success' : 'error');
    loadContainers();
}

async function pruneContainers() {
    const ok = await showDialog({ title: 'Limpiar contenedores detenidos', message: 'Ejecuta "docker container prune -f".', icon: 'trash-2', okLabel: 'Limpiar', okClass: 'btn-warning' });
    if (!ok) return;
    await apiFetch('/api/docker/prune', { method: 'POST' });
    toast('Limpieza ejecutada', 'success');
    loadContainers();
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
        rawLogLines = await res.json();
        renderLogContent();
    } catch { document.getElementById('logContent').textContent = 'Error cargando logs'; }
}

function renderLogContent() {
    const filter = (document.getElementById('logFilterInput').value || '').toLowerCase();
    const lines = filter ? rawLogLines.filter(l => l.toLowerCase().includes(filter)) : rawLogLines;
    const pre = document.getElementById('logContent');
    pre.innerHTML = lines.map(line => {
        const safe = escapeHtml(line);
        if (/error|exception|fatal|crit/i.test(line)) return `<span class="log-line-err">${safe}</span>`;
        if (/warn/i.test(line)) return `<span class="log-line-warn">${safe}</span>`;
        if (/\binfo\b/i.test(line)) return `<span class="log-line-info">${safe}</span>`;
        return safe;
    }).join('\n') || '<span class="text-muted">Sin líneas</span>';
    pre.scrollTop = pre.scrollHeight;
}

function changeLogTail(val) { logTail = parseInt(val, 10) || 100; fetchLogs(); }
function toggleLogFollow() {
    const btn = document.getElementById('logFollowBtn');
    if (logFollowTimer) stopLogFollow();
    else { btn.classList.add('btn-success'); logFollowTimer = setInterval(fetchLogs, 3000); fetchLogs(); }
}
function stopLogFollow() {
    if (logFollowTimer) { clearInterval(logFollowTimer); logFollowTimer = null; }
    const btn = document.getElementById('logFollowBtn');
    if (btn) btn.classList.remove('btn-success');
}
function downloadLogs() {
    const blob = new Blob([rawLogLines.join('\n')], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `${currentLogId || 'container'}-logs.txt`; a.click();
    URL.revokeObjectURL(a.href);
}

async function showDetails(id) {
    document.getElementById('detailTitle').innerHTML = `<i data-lucide="file-code-2"></i> <span>Inspect · ${escapeHtml(id)}</span>`;
    document.getElementById('detailContent').textContent = t('loading');
    openModal('detailModal');
    const res = await apiFetch(`/api/docker/inspect/${encodeURIComponent(id)}`);
    document.getElementById('detailContent').textContent = JSON.stringify(await res.json(), null, 2);
}

function showExec(id) {
    execTargetId = id;
    document.getElementById('execTitle').innerHTML = `<i data-lucide="terminal"></i> <span>Exec · ${escapeHtml(id)}</span>`;
    document.getElementById('execCommand').value = '';
    document.getElementById('execResult').textContent = '—';
    document.getElementById('execMeta').textContent = 'Listo';
    document.getElementById('execMeta').className = 'badge badge-neutral';
    openModal('execModal');
    setTimeout(() => document.getElementById('execCommand').focus(), 50);
}
function setExecCmd(cmd) { document.getElementById('execCommand').value = cmd; runExec(); }
async function runExec() {
    const command = document.getElementById('execCommand').value.trim();
    if (!command || !execTargetId) return;
    document.getElementById('execResult').textContent = 'Ejecutando...';
    const res = await apiFetch(`/api/docker/exec/${encodeURIComponent(execTargetId)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ command }) });
    const d = await res.json();
    const meta = document.getElementById('execMeta');
    meta.textContent = `exit ${d.exitCode ?? '?'}`;
    meta.className = 'badge ' + (d.exitCode === 0 ? 'badge-green' : 'badge-red');
    document.getElementById('execResult').textContent = d.output || d.error || '(sin salida)';
}

async function showNetworks() {
    document.getElementById('networkList').innerHTML = '<div class="empty-cell">Cargando...</div>';
    openModal('networkModal');
    const res = await apiFetch('/api/docker/networks');
    const networks = await res.json();
    const details = await Promise.all(networks.map(async net => ({ net, detail: await (await apiFetch(`/api/docker/networks/${encodeURIComponent(net.id)}`)).json() })));
    document.getElementById('networkList').innerHTML = details.map(({ net, detail }) => {
        const ct = Object.values(detail.Containers || {});
        const subnet = (detail.IPAM && detail.IPAM.Config && detail.IPAM.Config[0] && detail.IPAM.Config[0].Subnet) || '—';
        return `<div class="control-card" style="padding:0.9rem 1rem;gap:0.45rem;">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;">
                <div><strong>${escapeHtml(net.name)}</strong> <span class="badge badge-neutral">${escapeHtml(net.driver)}</span> <span class="text-mono text-muted">${escapeHtml(subnet)}</span></div>
                <span class="badge badge-blue">${ct.length} contenedores</span>
            </div>
            <div style="font-size:0.78rem;color:var(--text-secondary);">${ct.length ? ct.map(c => escapeHtml(c.Name)).join(' · ') : 'Sin contenedores'}</div>
        </div>`;
    }).join('');
}

async function showImages() {
    document.getElementById('dockerDiskSummary').innerHTML = '';
    document.getElementById('imagesList').innerHTML = '<div class="empty-cell">Cargando...</div>';
    document.getElementById('imageSearchInput').value = '';
    openModal('imagesModal');
    const [imgRes, diskRes] = await Promise.all([apiFetch('/api/docker/images'), apiFetch('/api/docker/disk')]);
    cachedImages = await imgRes.json();
    const disk = await diskRes.json();
    document.getElementById('dockerDiskSummary').innerHTML = (Array.isArray(disk) ? disk : []).map(d => `
        <div class="disk-mini-card"><div class="d-type">${escapeHtml(d.type)}</div><div class="d-size">${escapeHtml(d.size)}</div><div class="d-meta">${escapeHtml(d.active)}/${escapeHtml(d.total)} activos</div></div>
    `).join('');
    renderImagesList();
}

function renderImagesList() {
    const q = (document.getElementById('imageSearchInput').value || '').toLowerCase();
    const list = cachedImages.filter(i => `${i.repository}:${i.tag} ${i.id}`.toLowerCase().includes(q));
    document.getElementById('imagesList').innerHTML = `
        <div class="table-card"><div class="table-scroll"><table>
            <thead><tr><th>Imagen</th><th>ID</th><th>Antigüedad</th><th>Tamaño</th><th></th></tr></thead>
            <tbody>${list.map(i => `
                <tr>
                    <td><strong>${escapeHtml(i.repository)}</strong>:<span class="text-muted">${escapeHtml(i.tag)}</span></td>
                    <td class="text-mono text-muted">${escapeHtml(i.id)}</td>
                    <td class="text-muted">${escapeHtml(i.created || '—')}</td>
                    <td class="text-mono">${escapeHtml(i.size)}</td>
                    <td><button class="act-btn red" onclick="removeDockerImage('${escapeHtml(i.id)}','${escapeHtml(i.repository + ':' + i.tag)}')"><i data-lucide="trash-2"></i></button></td>
                </tr>`).join('')}</tbody>
        </table></div></div>`;
    refreshIcons();
}

async function removeDockerImage(id, label) {
    const ok = await showDialog({ title: 'Eliminar imagen', message: `¿Eliminar "${label}"?`, icon: 'trash-2', okLabel: 'Eliminar', okClass: 'btn-danger' });
    if (!ok) return;
    const d = await (await apiFetch(`/api/docker/images/remove/${encodeURIComponent(id)}`, { method: 'POST' })).json();
    toast(d.status === 'ok' ? 'Imagen eliminada' : (d.error || 'Imagen en uso'), d.status === 'ok' ? 'success' : 'error');
    showImages();
}

async function pruneDockerImages() {
    const ok = await showDialog({ title: 'Limpiar imágenes huérfanas', message: 'Ejecuta "docker image prune -f".', icon: 'trash-2', okLabel: 'Limpiar', okClass: 'btn-warning' });
    if (!ok) return;
    await apiFetch('/api/docker/prune/images', { method: 'POST' });
    toast('Imágenes limpiadas', 'success');
    if (activeTab === 'almacenamiento') loadStorageView(); else showImages();
}

async function pruneDockerBuilder() {
    const ok = await showDialog({ title: 'Limpiar build cache', message: 'Ejecuta "docker builder prune -f".', icon: 'eraser', okLabel: 'Limpiar', okClass: 'btn-warning' });
    if (!ok) return;
    await apiFetch('/api/docker/prune/builder', { method: 'POST' });
    toast('Build cache limpiado', 'success');
    if (activeTab === 'almacenamiento') loadStorageView(); else showImages();
}

/* ==================== CONTROL, POWER, APT, WIFI, PROCESSES, PORTS, SERVICES ==================== */

function setPowerPreset(mins) {
    document.getElementById('powerMinutes').value = mins;
    document.querySelectorAll('.preset-chip').forEach(c => c.classList.toggle('active', c.textContent === mins + 'm'));
}
async function monitorOn() { await apiFetch('/api/system/monitor/on', { method: 'POST' }); toast('DPMS ON enviado', 'success'); loadMonitorStatus(); }
async function monitorOff() { await apiFetch('/api/system/monitor/off', { method: 'POST' }); toast('DPMS OFF enviado', 'info'); loadMonitorStatus(); }
async function loadMonitorStatus() {
    try {
        const d = await (await apiFetch('/api/system/monitor/status')).json();
        window._monitorInfo = d;
        const badgeCls = d.screen === 'encendido' ? 'badge-green' : d.screen === 'apagado' ? 'badge-red' : 'badge-neutral';
        document.getElementById('monitorStatus').innerHTML = `<span class="badge ${badgeCls}">${escapeHtml(d.screen || '—')}</span><button class="btn btn-sm" onclick="monitorInfo()"><i data-lucide="info"></i> Detalle</button>`;
        refreshIcons();
    } catch {}
}
function monitorInfo() {
    const d = window._monitorInfo; if (!d) return;
    showDialog({ title: 'Detalle de pantalla', icon: 'monitor', infoOnly: true, message: `Estado: ${d.screen}\nConectadas: ${d.connected || 'ninguna'}\nBrillo: ${d.backlight}/${d.max_brightness}\nSesión: ${d.graphical_session || 'ninguna'}\n\n${d.note || ''}` });
}
function cardInfo(card) {
    const map = {
        monitor: ['Monitor', 'Ejecuta vbetool dpms on/off para controlar la pantalla del equipo.'],
        keyboard: ['Teclado físico', 'Habilita o inhibe el controlador i8042 del teclado integrado en la laptop.'],
        schedule: ['Energía programada', 'Programa shutdown -r / -h +N con systemd.'],
        inmediate: ['Acciones inmediatas', 'Reinicia o apaga el servidor inmediatamente (requiere confirmación escrita).'],
        apt: ['APT seguro', 'Actualiza paquetes del host excluyendo Docker, Tailscale, cloudflared y kernel.']
    };
    if (map[card]) showDialog({ title: map[card][0], message: map[card][1], icon: 'info', infoOnly: true });
}
async function loadKeyboardStatus() {
    try {
        const d = await (await apiFetch('/api/system/keyboard/status')).json();
        document.getElementById('keyboardStatus').innerHTML = `<span>Estado</span><span class="badge ${d.enabled ? 'badge-green' : 'badge-yellow'}">${d.enabled ? 'Activo' : 'Bloqueado'}</span>`;
    } catch {}
}
async function keyboardOff() {
    if (!await showDialog({ title: 'Bloquear teclado', message: 'Desactiva el teclado físico hasta reactivarlo.', icon: 'lock', okLabel: 'Bloquear', okClass: 'btn-warning' })) return;
    await apiFetch('/api/system/keyboard/off', { method: 'POST' }); toast('Teclado bloqueado', 'info'); loadKeyboardStatus();
}
async function keyboardOn() { await apiFetch('/api/system/keyboard/on', { method: 'POST' }); toast('Teclado activado', 'success'); loadKeyboardStatus(); }
async function powerAction(action) {
    const isShut = action === 'shutdown';
    if (!await showDialog({ title: isShut ? 'Apagar ahora' : 'Reiniciar ahora', message: 'Detendrá todos los contenedores del servidor.', icon: 'power', okLabel: isShut ? 'Apagar' : 'Reiniciar', okClass: 'btn-danger', expectText: isShut ? 'APAGAR' : 'REINICIAR' })) return;
    const d = await (await apiFetch('/api/system/power/' + action, { method: 'POST' })).json();
    document.getElementById('powerLog').textContent = JSON.stringify(d, null, 2); toast('Comando enviado', 'info');
}
async function schedulePower(mode) {
    const minutes = parseInt(document.getElementById('powerMinutes').value, 10) || 1;
    if (!await showDialog({ title: `Programar ${mode}`, message: `Se ejecutará en ${minutes} min.`, icon: 'timer', okLabel: 'Programar', okClass: 'btn-warning' })) return;
    const d = await (await apiFetch(`/api/system/power/${mode}/schedule?minutes=${minutes}`, { method: 'POST' })).json();
    document.getElementById('powerLog').textContent = JSON.stringify(d, null, 2); toast('Programación guardada', 'info'); loadPowerStatus();
}
async function cancelPower() { await apiFetch('/api/system/power/cancel', { method: 'POST' }); toast('Cancelado', 'info'); loadPowerStatus(); }
async function loadPowerStatus() {
    try {
        const d = await (await apiFetch('/api/system/power/status')).json();
        const el = document.getElementById('powerScheduleStatus');
        if (d.scheduled) {
            el.innerHTML = `<span class="badge badge-yellow">Programado: ${escapeHtml(new Date(d.when).toLocaleString())}</span><button class="btn btn-sm btn-danger" onclick="cancelPower()">Cancelar</button>`;
        } else el.innerHTML = '<span>Sin programación activa</span>';
    } catch {}
    loadMonitorStatus();
}
async function loadAptStatus() {
    try {
        const d = await (await apiFetch('/api/system/apt/status')).json();
        const el = document.getElementById('aptStatus');
        if (d.running) {
            el.innerHTML = '<span class="badge badge-yellow">Actualizando APT...</span>';
            if (!aptTimer) aptTimer = setInterval(loadAptStatus, 4000);
        } else {
            const pend = parseInt(d.pending, 10) || 0;
            el.innerHTML = pend > 0 ? `<span class="badge badge-yellow">${pend} paquetes actualizables</span>` : '<span class="badge badge-green">Al día (0 pendientes)</span>';
            if (aptTimer) { clearInterval(aptTimer); aptTimer = null; }
        }
        document.getElementById('aptLog').textContent = d.log || 'Sin registros recientes.';
    } catch {}
}
async function aptUpdate() { await apiFetch('/api/system/apt/update', { method: 'POST' }); toast('Actualizando índice APT...', 'info'); loadAptStatus(); }
async function aptUpgrade() {
    if (!await showDialog({ title: 'Actualizar paquetes seguros', message: 'Excluye Docker, Tailscale, cloudflared y kernel.', icon: 'package-check', okLabel: 'Actualizar', okClass: 'btn-warning', expectText: 'CONFIRMAR' })) return;
    await apiFetch('/api/system/apt/upgrade', { method: 'POST' }); toast('Actualización iniciada', 'info'); loadAptStatus();
}

async function loadWifiStatus() {
    try {
        const s = await (await apiFetch('/api/wifi/status')).json();
        document.getElementById('wifiEnabled').checked = !!s.enabled;
        document.getElementById('wifiStatusDetail').textContent = `${s.enabled ? 'Activa' : 'Desactivada'} · ${s.device || '—'}`;
        document.getElementById('wifiConnected').innerHTML = s.connected
            ? `<span>Conectado a <strong>${escapeHtml(s.ssid)}</strong></span><span class="badge badge-green">${escapeHtml(s.ip || 'OK')}</span>`
            : '<span>Sin conexión Wi-Fi activa</span>';
    } catch {}
}
async function toggleWifi(on) { await apiFetch('/api/wifi/' + (on ? 'enable' : 'disable'), { method: 'POST' }); loadWifiStatus(); }
async function scanWifi() {
    const body = document.getElementById('wifiNetworks');
    body.innerHTML = '<tr><td colspan="5" class="empty-cell">Escaneando...</td></tr>';
    const nets = await (await apiFetch('/api/wifi/scan')).json();
    body.innerHTML = nets.length ? nets.map(n => `<tr>
        <td class="text-mono"><i data-lucide="wifi" style="color:var(--accent);"></i> ${parseInt(n.signal, 10) || 0}%</td>
        <td><strong>${escapeHtml(n.ssid)}</strong></td>
        <td><span class="badge ${n.security === 'Abierta' ? 'badge-green' : 'badge-yellow'}">${escapeHtml(n.security)}</span></td>
        <td class="text-mono">CH ${escapeHtml(n.channel)} · ${n.freq >= 5000 ? '5GHz' : '2.4GHz'}</td>
        <td><button class="act-btn green" onclick="openConnectModal('${n.ssid.replace(/'/g, "\\'")}','${escapeHtml(n.security)}')"><i data-lucide="link"></i> Conectar</button></td>
    </tr>`).join('') : '<tr><td colspan="5" class="empty-cell">Sin redes</td></tr>';
    refreshIcons();
}
function openConnectModal(ssid, sec) {
    wifiTargetSsid = ssid;
    document.getElementById('wifiConnectSsid').value = ssid;
    document.getElementById('wifiConnectPass').value = '';
    document.getElementById('wifiConnectPass').disabled = (sec === 'Abierta');
    openModal('wifiConnectModal');
}
async function connectWifi() {
    const password = document.getElementById('wifiConnectPass').value;
    const d = await (await apiFetch('/api/wifi/connect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ssid: wifiTargetSsid, password }) })).json();
    toast(d.status === 'ok' ? 'Conectado' : (d.output || 'Error'), d.status === 'ok' ? 'success' : 'error');
    if (d.status === 'ok') closeModal('wifiConnectModal');
    loadWifiStatus();
}
async function disconnectWifi() { await apiFetch('/api/wifi/disconnect', { method: 'POST' }); toast('Desconectado', 'info'); loadWifiStatus(); }
async function loadWifiConnections() {
    try {
        const cons = await (await apiFetch('/api/wifi/connections')).json();
        document.getElementById('wifiSaved').innerHTML = cons.length ? cons.map(c => `<tr>
            <td><strong>${escapeHtml(c.name)}</strong></td><td class="text-mono">${escapeHtml(c.id)}</td><td class="text-mono text-muted">${escapeHtml(c.flags || '—')}</td>
            <td><span class="badge badge-blue">Guardada</span></td>
            <td><button class="act-btn red" onclick="forgetWifi('${c.name.replace(/'/g, "\\'")}')"><i data-lucide="trash-2"></i></button></td>
        </tr>`).join('') : '<tr><td colspan="5" class="empty-cell">Sin redes guardadas</td></tr>';
        refreshIcons();
    } catch {}
}
async function forgetWifi(name) {
    if (!await showDialog({ title: 'Olvidar red', message: `¿Olvidar "${name}"?`, icon: 'trash-2', okLabel: 'Olvidar', okClass: 'btn-danger' })) return;
    await apiFetch('/api/wifi/forget/' + encodeURIComponent(name), { method: 'POST' }); loadWifiConnections();
}

function setProcessSort(sort) {
    processSort = sort;
    document.getElementById('sortCpuBtn').classList.toggle('active', sort === 'cpu');
    document.getElementById('sortMemBtn').classList.toggle('active', sort === 'mem');
    loadProcesses();
}
async function loadProcesses() {
    try { cachedProcesses = await (await apiFetch(`/api/system/processes?sort=${processSort}`)).json(); renderProcesses(); } catch {}
}
function renderProcesses() {
    const q = (document.getElementById('processSearch').value || '').toLowerCase();
    const list = cachedProcesses.filter(p => `${p.pid} ${p.user} ${p.command}`.toLowerCase().includes(q));
    document.getElementById('procesosBody').innerHTML = list.slice(0, 60).map(p => {
        const cpu = parseFloat(p.cpu) || 0, mem = parseFloat(p.mem) || 0;
        return `<tr>
            <td class="text-mono">${escapeHtml(p.pid)}</td>
            <td><span class="badge badge-neutral">${escapeHtml(p.user)}</span></td>
            <td><div class="mini-metric"><span class="mini-metric-val ${cpu > 50 ? 'text-danger' : ''}">${cpu.toFixed(1)}%</span><div class="mini-bar"><div class="mini-bar-fill" style="width:${Math.min(100, cpu)}%;"></div></div></div></td>
            <td><div class="mini-metric"><span class="mini-metric-val">${mem.toFixed(1)}%</span><div class="mini-bar"><div class="mini-bar-fill" style="width:${Math.min(100, mem)}%;background:#22c55e;"></div></div></div></td>
            <td class="text-mono truncate" title="${escapeHtml(p.command)}">${escapeHtml(p.command)}</td>
            <td><button class="act-btn red" onclick="killProcess('${escapeHtml(p.pid)}')" title="Terminar"><i data-lucide="x-circle"></i></button></td>
        </tr>`;
    }).join('') || '<tr><td colspan="6" class="empty-cell">Sin coincidencias</td></tr>';
    refreshIcons();
}
async function killProcess(pid) {
    if (!await showDialog({ title: `Terminar PID ${pid}`, message: `Enviar SIGTERM al proceso ${pid}?`, icon: 'alert-triangle', okLabel: 'Terminar', okClass: 'btn-danger' })) return;
    await apiFetch(`/api/system/processes/${encodeURIComponent(pid)}/kill`, { method: 'POST' }); toast(`PID ${pid} terminado`, 'success'); loadProcesses();
}

async function loadPorts() {
    try { cachedPorts = await (await apiFetch('/api/system/ports')).json(); renderPorts(); } catch {}
}
function renderPorts() {
    const q = (document.getElementById('portSearch').value || '').toLowerCase();
    const list = cachedPorts.filter(p => `${p.proto} ${p.local} ${p.process}`.toLowerCase().includes(q));
    document.getElementById('puertosBody').innerHTML = list.map(p => `<tr>
        <td><span class="badge ${p.proto === 'TCP' ? 'badge-blue' : 'badge-purple'}">${escapeHtml(p.proto)}</span></td>
        <td class="text-mono text-muted">${escapeHtml(p.state || 'LISTEN')}</td>
        <td class="text-mono"><strong>${escapeHtml(p.local)}</strong></td>
        <td class="text-mono text-muted">${escapeHtml(p.peer || '—')}</td>
        <td class="text-mono">${escapeHtml(p.process || '—')}</td>
    </tr>`).join('') || '<tr><td colspan="5" class="empty-cell">Sin coincidencias</td></tr>';
}

function setServiceFilter(f) {
    serviceFilter = f;
    document.querySelectorAll('#serviceFilters .filter-pill').forEach(b => b.classList.toggle('active', b.dataset.filter === f));
    renderServices();
}
async function loadServices() {
    try { cachedServices = await (await apiFetch('/api/system/services')).json(); renderServices(); } catch {}
}
function renderServices() {
    const q = (document.getElementById('serviceSearch').value || '').toLowerCase();
    const list = cachedServices.filter(s => `${s.name} ${s.description}`.toLowerCase().includes(q) && (serviceFilter === 'all' || (serviceFilter === 'active' ? s.active === 'active' : s.active !== 'active')));
    document.getElementById('serviciosBody').innerHTML = list.map(s => `<tr>
        <td class="text-mono"><strong>${escapeHtml(s.name)}</strong></td>
        <td><span class="badge ${s.active === 'active' ? 'badge-green' : s.active === 'failed' ? 'badge-red' : 'badge-neutral'}">${escapeHtml(s.active)}</span></td>
        <td class="text-mono text-muted">${escapeHtml(s.sub)}</td>
        <td class="truncate" title="${escapeHtml(s.description)}">${escapeHtml(s.description || '—')}</td>
        <td><button class="act-btn yellow" onclick="restartService('${s.name.replace(/'/g, "\\'")}')" title="Reiniciar"><i data-lucide="rotate-cw"></i></button></td>
    </tr>`).join('') || '<tr><td colspan="5" class="empty-cell">Sin servicios</td></tr>';
    refreshIcons();
}
async function restartService(name) {
    if (!await showDialog({ title: `Reiniciar ${name}`, message: `Ejecutar systemctl restart ${name}?`, icon: 'rotate-cw', okLabel: 'Reiniciar', okClass: 'btn-warning' })) return;
    const d = await (await apiFetch(`/api/system/services/${encodeURIComponent(name)}/restart`, { method: 'POST' })).json();
    toast(d.status === 'ok' ? `${name} reiniciado` : 'Error', d.status === 'ok' ? 'success' : 'error'); loadServices();
}

/* ==================== BOOTSTRAP ==================== */
applySidebarState();
applyTheme();
applyLang();
refreshIcons();
if (authToken) startApp(); else showLogin();
