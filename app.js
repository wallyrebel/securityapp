// ============================================================
// SecureTrack - Security Employee Productivity Tracker
// ============================================================

(function () {
    'use strict';

    // --- Storage Helpers ---
    const Store = {
        get(key) {
            try {
                const val = localStorage.getItem('st_' + key);
                return val ? JSON.parse(val) : null;
            } catch { return null; }
        },
        set(key, val) {
            localStorage.setItem('st_' + key, JSON.stringify(val));
        },
        remove(key) {
            localStorage.removeItem('st_' + key);
        }
    };

    // --- Password Hashing (simple SHA-256 for client-side) ---
    async function hashPassword(pw) {
        const enc = new TextEncoder().encode(pw);
        const buf = await crypto.subtle.digest('SHA-256', enc);
        return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
    }

    // --- Toast Notifications ---
    function toast(msg, type = 'success', duration = 3000) {
        const el = document.getElementById('toast');
        el.textContent = msg;
        el.className = 'toast ' + type;
        clearTimeout(toast._timer);
        toast._timer = setTimeout(() => { el.classList.add('hidden'); }, duration);
    }

    // --- Screen Management ---
    function showScreen(id) {
        document.querySelectorAll('.screen').forEach(s => s.classList.add('hidden'));
        document.getElementById('screen-' + id).classList.remove('hidden');
    }

    // --- Clock ---
    function startClock() {
        const el = document.getElementById('dash-clock');
        function tick() {
            const now = new Date();
            el.textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        }
        tick();
        setInterval(tick, 1000);
    }

    // --- Format Helpers ---
    function formatTime(iso) {
        return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    }

    function formatDate(iso) {
        return new Date(iso).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
    }

    function formatDateTime(iso) {
        return formatDate(iso) + ' ' + formatTime(iso);
    }

    // ============================================================
    // APP STATE
    // ============================================================
    const MASTER_PIN = '032626';
    let currentUser = null;      // { id, name, role }
    let currentShift = null;     // { loginTime, scans: [] }
    let scanner = null;          // Html5Qrcode instance

    // ============================================================
    // INIT
    // ============================================================
    function init() {
        // Always show employee login by default
        showScreen('login');
        bindEvents();
        startClock();
    }

    // ============================================================
    // EVENT BINDING
    // ============================================================
    function bindEvents() {
        // Setup form
        document.getElementById('form-setup').addEventListener('submit', handleSetup);

        // Logo tap → master PIN → admin access
        document.getElementById('login-logo').addEventListener('click', handleAdminAccess);

        // Login form (employee only)
        document.getElementById('form-login').addEventListener('submit', handleLogin);

        // Admin login form
        document.getElementById('form-admin-login').addEventListener('submit', handleAdminLogin);
        document.getElementById('btn-admin-back').addEventListener('click', () => showScreen('login'));

        // Dashboard
        document.getElementById('btn-scan').addEventListener('click', openScanner);
        document.getElementById('btn-end-shift').addEventListener('click', showEndShiftModal);
        document.getElementById('btn-back-scan').addEventListener('click', closeScanner);

        // End shift modal
        document.getElementById('btn-confirm-end').addEventListener('click', endShift);
        document.getElementById('btn-cancel-end').addEventListener('click', () => {
            document.getElementById('modal-endshift').classList.add('hidden');
        });

        // Admin
        document.getElementById('btn-admin-logout').addEventListener('click', logout);
        document.getElementById('form-add-employee').addEventListener('submit', addEmployee);
        document.getElementById('form-add-checkpoint').addEventListener('submit', addCheckpoint);
        document.getElementById('btn-capture-gps').addEventListener('click', captureGPS);
        document.getElementById('btn-save-settings').addEventListener('click', saveSettings);
        document.getElementById('btn-save-emailjs').addEventListener('click', saveEmailJS);
        document.getElementById('btn-generate-qr').addEventListener('click', generateQRCodes);
        document.getElementById('btn-export-data').addEventListener('click', exportData);

        // Admin tabs
        document.querySelectorAll('.tab-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
                document.querySelectorAll('.tab-content').forEach(c => c.classList.add('hidden'));
                btn.classList.add('active');
                document.getElementById('tab-' + btn.dataset.tab).classList.remove('hidden');
            });
        });
    }

    // ============================================================
    // ADMIN ACCESS (logo tap → master PIN)
    // ============================================================
    function handleAdminAccess() {
        const pin = prompt('Enter admin PIN:');
        if (!pin) return;

        if (pin !== MASTER_PIN) {
            toast('Invalid PIN', 'error');
            return;
        }

        // PIN correct — check if admin account exists
        const admin = Store.get('admin');
        if (!admin) {
            // First time: show admin setup
            showScreen('setup');
        } else {
            // Admin exists: show admin login
            showScreen('admin-login');
        }
    }

    // ============================================================
    // FIRST TIME SETUP
    // ============================================================
    async function handleSetup(e) {
        e.preventDefault();
        const username = document.getElementById('setup-username').value.trim();
        const pw = document.getElementById('setup-password').value;
        const pwConfirm = document.getElementById('setup-password-confirm').value;

        if (pw !== pwConfirm) {
            toast('Passwords do not match', 'error');
            return;
        }

        const hash = await hashPassword(pw);
        Store.set('admin', { username, hash, createdAt: new Date().toISOString() });

        // Initialize default settings
        if (!Store.get('settings')) {
            Store.set('settings', {
                email: 'myersgrouponline@gmail.com',
                company: ''
            });
        }

        toast('Admin account created!');
        showScreen('login');
    }

    // ============================================================
    // LOGIN
    // ============================================================

    // Admin login (only reachable after master PIN)
    async function handleAdminLogin(e) {
        e.preventDefault();
        const id = document.getElementById('admin-login-id').value.trim();
        const pw = document.getElementById('admin-login-password').value;
        const hash = await hashPassword(pw);

        const admin = Store.get('admin');
        if (admin && id === admin.username && hash === admin.hash) {
            currentUser = { id: admin.username, name: 'Admin', role: 'admin' };
            showScreen('admin');
            loadAdminPanel();
            toast('Welcome, Admin');
            return;
        }

        toast('Invalid admin credentials', 'error');
    }

    // Employee login
    async function handleLogin(e) {
        e.preventDefault();
        const id = document.getElementById('login-id').value.trim();
        const pw = document.getElementById('login-password').value;
        const hash = await hashPassword(pw);

        // Only check employees — admin login is separate
        const employees = Store.get('employees') || [];
        const emp = employees.find(e => e.id === id);
        if (emp && emp.hash === hash) {
            currentUser = { id: emp.id, name: emp.name, role: 'employee' };
            startShift();
            return;
        }

        toast('Invalid ID or password', 'error');
    }

    // ============================================================
    // SHIFT MANAGEMENT
    // ============================================================
    function startShift() {
        const loginTime = new Date().toISOString();
        currentShift = { loginTime, scans: [] };

        document.getElementById('dash-user').textContent = currentUser.name;
        document.getElementById('scan-number').textContent = '0';

        showScreen('dashboard');
        renderScanLog();
        toast('Shift started at ' + formatTime(loginTime));
    }

    function showEndShiftModal() {
        const summary = document.getElementById('shift-summary');
        const shift = currentShift;
        const dur = timeDiff(shift.loginTime, new Date().toISOString());

        let html = `<strong>Employee:</strong> ${currentUser.name} (${currentUser.id})<br>`;
        html += `<strong>Login:</strong> ${formatDateTime(shift.loginTime)}<br>`;
        html += `<strong>Duration:</strong> ${dur}<br>`;
        html += `<strong>Total Scans:</strong> ${shift.scans.length}<br>`;

        const failed = shift.scans.filter(s => !s.geofencePass).length;
        if (failed > 0) {
            html += `<strong style="color:var(--accent)">Geofence Failures:</strong> ${failed}<br>`;
        }

        summary.innerHTML = html;
        document.getElementById('modal-endshift').classList.remove('hidden');
    }

    async function endShift() {
        const logoutTime = new Date().toISOString();
        const shift = currentShift;
        shift.logoutTime = logoutTime;
        shift.employee = { id: currentUser.id, name: currentUser.name };

        // Save log locally
        const logs = Store.get('shiftLogs') || [];
        logs.push(shift);
        Store.set('shiftLogs', logs);

        // Try to send email
        await sendShiftReport(shift);

        // Clean up
        document.getElementById('modal-endshift').classList.add('hidden');
        currentShift = null;
        currentUser = null;
        document.getElementById('login-id').value = '';
        document.getElementById('login-password').value = '';
        showScreen('login');
    }

    function timeDiff(start, end) {
        const ms = new Date(end) - new Date(start);
        const hrs = Math.floor(ms / 3600000);
        const mins = Math.floor((ms % 3600000) / 60000);
        return `${hrs}h ${mins}m`;
    }

    // ============================================================
    // QR SCANNER
    // ============================================================
    function openScanner() {
        showScreen('scanner');
        const readerEl = document.getElementById('qr-reader');
        readerEl.innerHTML = '';

        scanner = new Html5Qrcode('qr-reader');
        scanner.start(
            { facingMode: 'environment' },
            { fps: 10, qrbox: { width: 250, height: 250 } },
            onScanSuccess,
            () => {} // ignore scan failures
        ).catch(err => {
            document.getElementById('scanner-status').textContent = 'Camera error: ' + err;
            toast('Could not access camera', 'error');
        });
    }

    function closeScanner() {
        if (scanner) {
            scanner.stop().then(() => {
                scanner.clear();
                scanner = null;
            }).catch(() => {});
        }
        showScreen('dashboard');
    }

    function onScanSuccess(decodedText) {
        // Prevent rapid duplicate scans
        const lastScan = currentShift.scans[currentShift.scans.length - 1];
        if (lastScan && lastScan.checkpointId === decodedText && (Date.now() - new Date(lastScan.time).getTime()) < 10000) {
            return; // ignore same code within 10 seconds
        }

        // Vibrate for feedback
        if (navigator.vibrate) navigator.vibrate(200);

        // Look up checkpoint
        const checkpoints = Store.get('checkpoints') || [];
        const cp = checkpoints.find(c => c.id === decodedText);

        if (!cp) {
            toast('Unknown checkpoint: ' + decodedText, 'warning');
            const scanEntry = {
                checkpointId: decodedText,
                checkpointName: 'Unknown (' + decodedText + ')',
                time: new Date().toISOString(),
                geofencePass: null,
                lat: null,
                lng: null
            };
            currentShift.scans.push(scanEntry);
            updateScanUI();
            closeScanner();
            return;
        }

        // Get GPS and check geofence
        document.getElementById('scanner-status').textContent = 'Verifying location...';

        navigator.geolocation.getCurrentPosition(
            (pos) => {
                const dist = haversine(pos.coords.latitude, pos.coords.longitude, cp.lat, cp.lng);
                const pass = dist <= cp.radius;

                const scanEntry = {
                    checkpointId: cp.id,
                    checkpointName: cp.name,
                    time: new Date().toISOString(),
                    geofencePass: pass,
                    distance: Math.round(dist),
                    lat: pos.coords.latitude,
                    lng: pos.coords.longitude
                };

                currentShift.scans.push(scanEntry);
                updateScanUI();

                if (pass) {
                    toast(cp.name + ' - Verified', 'success');
                } else {
                    toast(cp.name + ' - GEOFENCE FAIL (' + Math.round(dist) + 'm away)', 'error', 5000);
                }

                closeScanner();
            },
            (err) => {
                // GPS failed, log scan anyway with warning
                const scanEntry = {
                    checkpointId: cp.id,
                    checkpointName: cp.name,
                    time: new Date().toISOString(),
                    geofencePass: null,
                    gpsError: err.message,
                    lat: null,
                    lng: null
                };
                currentShift.scans.push(scanEntry);
                updateScanUI();
                toast(cp.name + ' - GPS unavailable', 'warning');
                closeScanner();
            },
            { enableHighAccuracy: true, timeout: 10000 }
        );
    }

    function updateScanUI() {
        document.getElementById('scan-number').textContent = currentShift.scans.length;
        renderScanLog();
    }

    function renderScanLog() {
        const list = document.getElementById('scan-list');
        if (!currentShift || currentShift.scans.length === 0) {
            list.innerHTML = '<li class="log-empty">No scans yet. Tap "Scan Checkpoint" to begin.</li>';
            return;
        }

        // Show most recent first
        const scans = [...currentShift.scans].reverse();
        list.innerHTML = scans.map(s => {
            let statusClass = '';
            let statusText = '';
            if (s.geofencePass === true) { statusClass = 'pass'; statusText = 'VERIFIED'; }
            else if (s.geofencePass === false) { statusClass = 'fail'; statusText = 'FAIL'; }
            else { statusClass = 'fail'; statusText = 'NO GPS'; }

            return `<li>
                <span class="cp-name">${escapeHtml(s.checkpointName)}</span>
                <span class="cp-time">${formatTime(s.time)}</span>
                <span class="cp-status ${statusClass}">${statusText}</span>
            </li>`;
        }).join('');
    }

    // ============================================================
    // GEOFENCE - Haversine Formula
    // ============================================================
    function haversine(lat1, lon1, lat2, lon2) {
        const R = 6371000; // meters
        const dLat = (lat2 - lat1) * Math.PI / 180;
        const dLon = (lon2 - lon1) * Math.PI / 180;
        const a = Math.sin(dLat / 2) ** 2 +
                  Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
                  Math.sin(dLon / 2) ** 2;
        return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }

    // ============================================================
    // EMAIL REPORT
    // ============================================================
    async function sendShiftReport(shift) {
        const ejsConfig = Store.get('emailjs');
        const settings = Store.get('settings') || {};

        if (!ejsConfig || !ejsConfig.publicKey || !ejsConfig.serviceId || !ejsConfig.templateId) {
            toast('Email not configured. Report saved locally only.', 'warning', 5000);
            return;
        }

        const reportText = buildReportText(shift, settings);

        try {
            emailjs.init(ejsConfig.publicKey);
            await emailjs.send(ejsConfig.serviceId, ejsConfig.templateId, {
                to_email: settings.email || 'myersgrouponline@gmail.com',
                company_name: settings.company || 'Security Company',
                employee_name: shift.employee.name,
                employee_id: shift.employee.id,
                shift_date: formatDate(shift.loginTime),
                report: reportText,
                subject: `Shift Report - ${shift.employee.name} - ${formatDate(shift.loginTime)}`
            });
            toast('Shift report sent!', 'success');
        } catch (err) {
            console.error('Email send failed:', err);
            toast('Email failed. Report saved locally.', 'error', 5000);
        }
    }

    function buildReportText(shift, settings) {
        let report = '';
        report += `SHIFT REPORT\n`;
        report += `============================\n`;
        report += `Company: ${settings.company || 'N/A'}\n`;
        report += `Employee: ${shift.employee.name} (${shift.employee.id})\n`;
        report += `Date: ${formatDate(shift.loginTime)}\n`;
        report += `Login Time: ${formatDateTime(shift.loginTime)}\n`;
        report += `Logout Time: ${formatDateTime(shift.logoutTime)}\n`;
        report += `Duration: ${timeDiff(shift.loginTime, shift.logoutTime)}\n`;
        report += `Total Scans: ${shift.scans.length}\n`;

        const failed = shift.scans.filter(s => !s.geofencePass).length;
        if (failed > 0) {
            report += `*** GEOFENCE FAILURES: ${failed} ***\n`;
        }

        report += `\nSCAN LOG\n`;
        report += `----------------------------\n`;

        if (shift.scans.length === 0) {
            report += `No scans recorded.\n`;
        } else {
            shift.scans.forEach((s, i) => {
                let status = s.geofencePass === true ? 'VERIFIED' :
                             s.geofencePass === false ? 'GEOFENCE FAIL' : 'NO GPS';
                report += `${i + 1}. ${s.checkpointName}\n`;
                report += `   Time: ${formatDateTime(s.time)}\n`;
                report += `   Status: ${status}\n`;
                if (s.distance !== undefined) {
                    report += `   Distance: ${s.distance}m\n`;
                }
                if (s.lat && s.lng) {
                    report += `   GPS: ${s.lat.toFixed(6)}, ${s.lng.toFixed(6)}\n`;
                }
                report += `\n`;
            });
        }

        report += `============================\n`;
        report += `Generated by SecureTrack\n`;
        return report;
    }

    // ============================================================
    // ADMIN PANEL
    // ============================================================
    function loadAdminPanel() {
        renderEmployeeList();
        renderCheckpointList();
        loadSettings();
    }

    // --- Employees ---
    function renderEmployeeList() {
        const list = document.getElementById('employee-list');
        const employees = Store.get('employees') || [];

        if (employees.length === 0) {
            list.innerHTML = '<p class="info-text">No employees added yet.</p>';
            return;
        }

        list.innerHTML = employees.map(emp => `
            <div class="item-card">
                <div class="item-info">
                    <div class="item-name">${escapeHtml(emp.name)}</div>
                    <div class="item-detail">ID: ${escapeHtml(emp.id)}</div>
                </div>
                <div class="item-actions">
                    <button class="btn-icon danger" onclick="app.deleteEmployee('${escapeAttr(emp.id)}')" title="Delete">✕</button>
                </div>
            </div>
        `).join('');
    }

    async function addEmployee(e) {
        e.preventDefault();
        const name = document.getElementById('emp-name').value.trim();
        const id = document.getElementById('emp-id').value.trim();
        const pw = document.getElementById('emp-password').value;

        const employees = Store.get('employees') || [];
        if (employees.find(e => e.id === id)) {
            toast('Employee ID already exists', 'error');
            return;
        }

        const hash = await hashPassword(pw);
        employees.push({ name, id, hash, createdAt: new Date().toISOString() });
        Store.set('employees', employees);

        document.getElementById('form-add-employee').reset();
        renderEmployeeList();
        toast('Employee added: ' + name);
    }

    function deleteEmployee(id) {
        if (!confirm('Delete employee ' + id + '?')) return;
        let employees = Store.get('employees') || [];
        employees = employees.filter(e => e.id !== id);
        Store.set('employees', employees);
        renderEmployeeList();
        toast('Employee deleted');
    }

    // --- Checkpoints ---
    function renderCheckpointList() {
        const list = document.getElementById('checkpoint-list');
        const checkpoints = Store.get('checkpoints') || [];

        if (checkpoints.length === 0) {
            list.innerHTML = '<p class="info-text">No checkpoints added yet.</p>';
            return;
        }

        list.innerHTML = checkpoints.map(cp => `
            <div class="item-card">
                <div class="item-info">
                    <div class="item-name">${escapeHtml(cp.name)}</div>
                    <div class="item-detail">ID: ${escapeHtml(cp.id)} | Radius: ${cp.radius}m | GPS: ${cp.lat.toFixed(4)}, ${cp.lng.toFixed(4)}</div>
                </div>
                <div class="item-actions">
                    <button class="btn-icon danger" onclick="app.deleteCheckpoint('${escapeAttr(cp.id)}')" title="Delete">✕</button>
                </div>
            </div>
        `).join('');
    }

    function addCheckpoint(e) {
        e.preventDefault();
        const name = document.getElementById('cp-name').value.trim();
        const id = document.getElementById('cp-id').value.trim();
        const radius = parseInt(document.getElementById('cp-radius').value) || 50;
        const lat = parseFloat(document.getElementById('cp-lat').value);
        const lng = parseFloat(document.getElementById('cp-lng').value);

        if (isNaN(lat) || isNaN(lng)) {
            toast('Please capture GPS location first', 'error');
            return;
        }

        const checkpoints = Store.get('checkpoints') || [];
        if (checkpoints.find(c => c.id === id)) {
            toast('Checkpoint ID already exists', 'error');
            return;
        }

        checkpoints.push({ name, id, lat, lng, radius, createdAt: new Date().toISOString() });
        Store.set('checkpoints', checkpoints);

        document.getElementById('form-add-checkpoint').reset();
        document.getElementById('gps-status').textContent = 'No location captured';
        document.getElementById('cp-lat').value = '';
        document.getElementById('cp-lng').value = '';
        renderCheckpointList();
        toast('Checkpoint added: ' + name);
    }

    function captureGPS() {
        const statusEl = document.getElementById('gps-status');
        statusEl.textContent = 'Getting location...';

        navigator.geolocation.getCurrentPosition(
            (pos) => {
                document.getElementById('cp-lat').value = pos.coords.latitude;
                document.getElementById('cp-lng').value = pos.coords.longitude;
                statusEl.textContent = `${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`;
                toast('GPS captured!');
            },
            (err) => {
                statusEl.textContent = 'Failed: ' + err.message;
                toast('GPS error: ' + err.message, 'error');
            },
            { enableHighAccuracy: true, timeout: 15000 }
        );
    }

    function deleteCheckpoint(id) {
        if (!confirm('Delete checkpoint ' + id + '?')) return;
        let checkpoints = Store.get('checkpoints') || [];
        checkpoints = checkpoints.filter(c => c.id !== id);
        Store.set('checkpoints', checkpoints);
        renderCheckpointList();
        toast('Checkpoint deleted');
    }

    // --- Settings ---
    function loadSettings() {
        const settings = Store.get('settings') || {};
        document.getElementById('settings-email').value = settings.email || 'myersgrouponline@gmail.com';
        document.getElementById('settings-company').value = settings.company || '';

        const ejs = Store.get('emailjs') || {};
        document.getElementById('settings-ejs-pubkey').value = ejs.publicKey || '';
        document.getElementById('settings-ejs-service').value = ejs.serviceId || '';
        document.getElementById('settings-ejs-template').value = ejs.templateId || '';
    }

    function saveSettings() {
        Store.set('settings', {
            email: document.getElementById('settings-email').value.trim(),
            company: document.getElementById('settings-company').value.trim()
        });
        toast('Settings saved!');
    }

    function saveEmailJS() {
        Store.set('emailjs', {
            publicKey: document.getElementById('settings-ejs-pubkey').value.trim(),
            serviceId: document.getElementById('settings-ejs-service').value.trim(),
            templateId: document.getElementById('settings-ejs-template').value.trim()
        });
        toast('EmailJS config saved!');
    }

    // --- QR Code Generation ---
    function generateQRCodes() {
        const checkpoints = Store.get('checkpoints') || [];
        const output = document.getElementById('qr-output');

        if (checkpoints.length === 0) {
            toast('Add checkpoints first', 'warning');
            return;
        }

        output.innerHTML = '';

        checkpoints.forEach(cp => {
            const card = document.createElement('div');
            card.className = 'qr-card';

            const canvas = document.createElement('canvas');
            card.appendChild(canvas);

            const label = document.createElement('div');
            label.className = 'qr-label';
            label.textContent = cp.name;
            card.appendChild(label);

            const idLabel = document.createElement('div');
            idLabel.className = 'qr-id';
            idLabel.textContent = 'ID: ' + cp.id;
            card.appendChild(idLabel);

            output.appendChild(card);

            // Generate QR using qrcode library
            QRCode.toCanvas(canvas, cp.id, {
                width: 200,
                margin: 2,
                color: { dark: '#1a1a2e', light: '#ffffff' }
            });
        });

        toast('QR codes generated! Print this page to get them.');
    }

    // --- Export Data ---
    function exportData() {
        const data = {
            admin: Store.get('admin'),
            employees: Store.get('employees'),
            checkpoints: Store.get('checkpoints'),
            settings: Store.get('settings'),
            shiftLogs: Store.get('shiftLogs'),
            exportedAt: new Date().toISOString()
        };

        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'securetrack-export-' + new Date().toISOString().split('T')[0] + '.json';
        a.click();
        URL.revokeObjectURL(url);
        toast('Data exported!');
    }

    // --- Logout ---
    function logout() {
        currentUser = null;
        currentShift = null;
        document.getElementById('login-id').value = '';
        document.getElementById('login-password').value = '';
        showScreen('login');
        toast('Logged out');
    }

    // ============================================================
    // UTILITIES
    // ============================================================
    function escapeHtml(str) {
        const div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }

    function escapeAttr(str) {
        return str.replace(/'/g, "\\'").replace(/"/g, '&quot;');
    }

    // Expose methods needed by inline onclick handlers
    window.app = {
        deleteEmployee,
        deleteCheckpoint
    };

    // ============================================================
    // START
    // ============================================================
    document.addEventListener('DOMContentLoaded', init);

})();
