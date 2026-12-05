const _origFetch = window.fetch;
window.fetch = async (...args) => {
  const res = await _origFetch(...args);
  if (String(args[0]).includes("/api/admin/")) {
    const clone = res.clone();
    const d = await clone.json().catch(() => ({}));
    if (d && !d.orders) d.orders = [];
    if (d && !d.payments) d.payments = [];
    if (d && !d.users) d.users = [];
    if (d && !d.tickets) d.tickets = [];
    if (d && !d.logs) d.logs = [];
    if (d && !d.pricing) d.pricing = d.settings || { markupPercent: 20, minDeposit: 10, announcement: "" };
    return new Response(JSON.stringify(d), { status: res.status, headers: res.headers });
  }
  return res;
};

import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, GoogleAuthProvider, signInWithPopup, signOut } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyBw_Zzs9EhwNcGhQcD4H1s3nPmHWe8VSec",
  authDomain: "hamid-world.firebaseapp.com",
  projectId: "hamid-world",
  storageBucket: "hamid-world.firebasestorage.app",
  messagingSenderId: "966623217495",
  appId: "1:966623217495:web:ad6274eeeec612753f2012",
  measurementId: "G-KVTNJVN3S5"
};

const auth = getAuth(initializeApp(firebaseConfig));
const urlParamApi = new URLSearchParams(location.search).get("api");
if (urlParamApi) localStorage.setItem("hw_api_base", urlParamApi.replace(/\/+$/, ""));

let API_BASE = localStorage.getItem("hw_api_base") || "https://hamid-world-new-api.onrender.com";
if (API_BASE.includes("127.0.0.1") || API_BASE.includes("localhost")) {
  API_BASE = "https://hamid-world-new-api.onrender.com";
  localStorage.setItem("hw_api_base", API_BASE);
}

let currentUser = null, currentRole = "guest", allServices = [], activePlatform = "All", authMode = "login";
const $ = (id) => document.getElementById(id);

if ($("year")) $("year").textContent = new Date().getFullYear();

function showToast(msg) {
  const t = $("toast");
  if (!t) return;
  t.textContent = msg;
  t.style.display = "block";
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => (t.style.display = "none"), 3500);
}

function escapeHtml(str = "") {
  return String(str).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

async function apiFetch(path, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (opts.body && !headers["Content-Type"]) headers["Content-Type"] = "application/json";
  if (currentUser) headers["Authorization"] = `Bearer ${await currentUser.getIdToken()}`;
  const res = await fetch(`${API_BASE}${path}`, { ...opts, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

window.switchView = function (viewName) {
  document.querySelectorAll(".nav-tab").forEach((b) => b.classList.toggle("active", b.dataset.view === viewName));
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${viewName}`));
  if (viewName === "orders" && currentUser) loadOrders();
  if (viewName === "wallet" && currentUser) loadWallet();
  if (viewName === "support" && currentUser) loadTickets();
  if (viewName === "notifications" && currentUser) loadNotifications();
  if (viewName === "admin" && currentRole === "admin") loadAdminOverview();
};

document.querySelectorAll(".nav-tab").forEach((btn) => btn.addEventListener("click", () => window.switchView(btn.dataset.view)));

const savedTheme = localStorage.getItem("hw_theme") || "dark";
document.documentElement.setAttribute("data-theme", savedTheme);
$("themeToggle")?.addEventListener("click", () => {
  const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  localStorage.setItem("hw_theme", next);
});

$("apiConfigBtn")?.addEventListener("click", () => { $("apiUrlInput").value = API_BASE; $("apiModal").classList.add("open"); });
$("closeApiModal")?.addEventListener("click", () => $("apiModal").classList.remove("open"));
$("saveApiUrlBtn")?.addEventListener("click", () => {
  const val = $("apiUrlInput").value.trim().replace(/\/+$/, "");
  if (val) { API_BASE = val; localStorage.setItem("hw_api_base", API_BASE); $("apiModal").classList.remove("open"); showToast("Backend URL saved"); bootstrapData(); }
});

function setAuthMode(mode) {
  authMode = mode;
  $("tabLogin").classList.toggle("active", mode === "login");
  $("tabRegister").classList.toggle("active", mode === "register");
  $("tabForgot").classList.toggle("active", mode === "forgot");
  $("authPassWrap").style.display = mode === "forgot" ? "none" : "block";
  $("authPassword").required = mode !== "forgot";
  $("authSubmitBtn").textContent = mode === "login" ? "SIGN IN" : mode === "register" ? "CREATE ACCOUNT" : "SEND RESET LINK";
  $("authErrorBox").style.display = "none";
}

$("authHeaderBtn")?.addEventListener("click", () => { setAuthMode("login"); $("authModal").classList.add("open"); });
$("closeAuthModal")?.addEventListener("click", () => $("authModal").classList.remove("open"));
$("tabLogin")?.addEventListener("click", () => setAuthMode("login"));
$("tabRegister")?.addEventListener("click", () => setAuthMode("register"));
$("tabForgot")?.addEventListener("click", () => setAuthMode("forgot"));

$("authForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = $("authEmail").value.trim(), pass = $("authPassword").value;
  $("authErrorBox").style.display = "none";
  try {
    if (authMode === "login") { await signInWithEmailAndPassword(auth, email, pass); $("authModal").classList.remove("open"); showToast("Signed in"); }
    else if (authMode === "register") { await createUserWithEmailAndPassword(auth, email, pass); $("authModal").classList.remove("open"); showToast("Account created"); }
    else { await sendPasswordResetEmail(auth, email); showToast("Password reset email sent"); setAuthMode("login"); }
  } catch (err) { $("authErrorBox").textContent = err.message; $("authErrorBox").style.display = "block"; }
});

$("googleSignInBtn")?.addEventListener("click", async () => {
  try { await signInWithPopup(auth, new GoogleAuthProvider()); $("authModal").classList.remove("open"); showToast("Signed in with Google"); }
  catch (err) { $("authErrorBox").textContent = err.message; $("authErrorBox").style.display = "block"; }
});

$("logoutBtn")?.addEventListener("click", async () => { await signOut(auth); showToast("Signed out"); });
$("resetPassBtn")?.addEventListener("click", async () => { if (currentUser?.email) { await sendPasswordResetEmail(auth, currentUser.email); showToast("Reset email sent"); } });

function renderServices() {
  const q = ($("serviceSearchInput")?.value || "").trim().toLowerCase();
  const filtered = allServices.filter((s) => (activePlatform === "All" || s.platform.toLowerCase() === activePlatform.toLowerCase()) && (!q || s.name.toLowerCase().includes(q) || s.category.toLowerCase().includes(q) || s.serviceId.includes(q)));
  const tbody = $("servicesTableBody");
  if (!tbody) return;
  if (!filtered.length) { tbody.innerHTML = `<tr><td colspan="6">No matching services found.</td></tr>`; return; }
  tbody.innerHTML = filtered.slice(0, 150).map((s) => `<tr><td><code>${escapeHtml(s.serviceId)}</code></td><td><span class="badge">${escapeHtml(s.platform)}</span></td><td><strong>${escapeHtml(s.name)}</strong><br><small style="color:var(--muted)">${escapeHtml(s.category)}</small></td><td><strong>₹${Number(s.rate).toFixed(2)}</strong></td><td>${s.min} - ${s.max}</td><td><button class="btn sm" onclick="selectServiceForOrder('${escapeHtml(s.serviceId)}')">Order</button></td></tr>`).join("");
}

window.selectServiceForOrder = function (serviceId) { window.switchView("new-order"); $("orderPlatformSelect").value = "All"; populateOrderServices(); $("orderServiceSelect").value = serviceId; updateOrderPreview(); };
function populateOrderServices() {
  const plat = $("orderPlatformSelect")?.value || "All";
  const list = allServices.filter((s) => plat === "All" || s.platform === plat);
  if ($("orderServiceSelect")) {
    $("orderServiceSelect").innerHTML = list.slice(0, 400).map((s) => `<option value="${escapeHtml(s.serviceId)}">[${escapeHtml(s.serviceId)}] ${escapeHtml(s.name)} — ₹${Number(s.rate).toFixed(2)}/1k</option>`).join("");
  }
  updateOrderPreview();
}
function updateOrderPreview() {
  const svc = allServices.find((s) => s.serviceId === $("orderServiceSelect")?.value);
  if (!svc) return;
  $("selectedServiceMeta").innerHTML = `<strong>${escapeHtml(svc.name)}</strong><br>Platform: ${escapeHtml(svc.platform)} | Min: ${svc.min} | Max: ${svc.max} | Rate: ₹${Number(svc.rate).toFixed(2)} per 1,000`;
  $("orderChargePreview").value = `₹${((svc.rate / 1000) * Number($("orderQtyInput").value || 0)).toFixed(2)}`;
}
document.querySelectorAll("#platformChips .chip").forEach((chip) => chip.addEventListener("click", () => {
  document.querySelectorAll("#platformChips .chip").forEach((c) => c.classList.remove("active"));
  chip.classList.add("active");
  activePlatform = chip.dataset.platform;
  renderServices();
}));
$("serviceSearchInput")?.addEventListener("input", renderServices);
$("orderPlatformSelect")?.addEventListener("change", populateOrderServices);
$("orderServiceSelect")?.addEventListener("change", updateOrderPreview);
$("orderQtyInput")?.addEventListener("input", updateOrderPreview);

$("newOrderForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentUser) return $("authModal").classList.add("open");
  const btn = $("submitOrderBtn"), fb = $("orderFeedback");
  btn.disabled = true; fb.style.display = "none";
  try {
    const res = await apiFetch("/api/orders", { method: "POST", body: JSON.stringify({ serviceId: $("orderServiceSelect").value, link: $("orderLinkInput").value.trim(), quantity: Number($("orderQtyInput").value) }) });
    fb.className = "alert success"; fb.textContent = `Order ${res.order.orderId} submitted! Status: ${res.order.status} | Charged: ₹${res.order.charge}`; fb.style.display = "block";
    showToast("Order placed"); await loadMe();
  } catch (err) { fb.className = "alert error"; fb.textContent = err.message; fb.style.display = "block"; }
  finally { btn.disabled = false; }
});

async function loadOrders() {
  try {
    const { orders } = await apiFetch("/api/orders");
    const tbody = $("ordersTableBody");
    tbody.innerHTML = orders.length ? orders.map((o) => `<tr><td><code>${escapeHtml(o.orderId)}</code></td><td>${escapeHtml(o.serviceName)}</td><td style="max-width:150px;overflow:hidden;text-overflow:ellipsis"><a href="${escapeHtml(o.link)}" target="_blank" rel="noopener">${escapeHtml(o.link)}</a></td><td>${o.quantity}</td><td>₹${Number(o.charge).toFixed(2)}</td><td><span class="badge ${escapeHtml(o.status)}">${escapeHtml(o.status)}</span></td><td><button class="btn sm ghost" onclick="syncOrder('${escapeHtml(o.orderId)}')">Sync</button></td></tr>`).join("") : `<tr><td colspan="7">No orders yet.</td></tr>`;
  } catch (err) { showToast(err.message); }
}
window.syncOrder = async function (id) { try { const { order } = await apiFetch(`/api/orders/${id}/sync`, { method: "POST" }); showToast(`Order ${order.orderId}: ${order.status}`); loadOrders(); } catch (err) { showToast(err.message); } };
$("reloadOrdersBtn")?.addEventListener("click", loadOrders);

async function loadWallet() {
  try {
    const { wallet, transactions } = await apiFetch("/api/wallet");
    $("walletBalBig").textContent = `₹${Number(wallet.balance || 0).toFixed(2)}`;
    $("walletDepBig").textContent = `₹${Number(wallet.totalDeposited || 0).toFixed(2)}`;
    $("walletSpentBig").textContent = `₹${Number(wallet.totalSpent || 0).toFixed(2)}`;
    $("transactionsTableBody").innerHTML = transactions.length ? transactions.map((t) => `<tr><td><code>${escapeHtml(t.txId)}</code></td><td><span class="badge">${escapeHtml(t.type)}</span></td><td><strong>${t.amount >= 0 ? "+" : ""}₹${Number(t.amount).toFixed(2)}</strong></td><td>₹${Number(t.balanceAfter || 0).toFixed(2)}</td><td>${escapeHtml(t.description || "")}</td></tr>`).join("") : `<tr><td colspan="5">No transactions yet.</td></tr>`;
  } catch (err) { showToast(err.message); }
}

// UPI QR Generation & UTR Submission
const UPI_ID = "Abdulhamid53364-1@oksbi";
const PAYEE_NAME = "HAMID WORLD";

$("generateUpiQrBtn")?.addEventListener("click", () => {
  const amt = Number($("depositAmountInput").value || 0);
  if (amt < 10) return showToast("Minimum deposit is ₹10");
  const upiLink = `upi://pay?pa=${encodeURIComponent(UPI_ID)}&pn=${encodeURIComponent(PAYEE_NAME)}&am=${amt.toFixed(2)}&cu=INR`;
  $("qrPayAmount").textContent = `₹${amt.toFixed(2)}`;
  $("upiQrImage").src = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&data=${encodeURIComponent(upiLink)}`;
  $("upiQrBox").style.display = "block";
});

$("copyUpiBtn")?.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(UPI_ID);
    $("copyUpiBtn").textContent = "Copied ✓";
    setTimeout(() => ($("copyUpiBtn").textContent = "Copy UPI"), 2000);
  } catch {
    showToast(`UPI ID: ${UPI_ID}`);
  }
});

$("submitUpiUtrBtn")?.addEventListener("click", async () => {
  if (!currentUser) return $("authModal").classList.add("open");
  const amt = Number($("depositAmountInput").value || 0);
  const utrVal = ($("upiUtrInput").value || "").trim();
  const fb = $("paymentFeedback");
  const btn = $("submitUpiUtrBtn");
  btn.disabled = true;
  try {
    const res = await apiFetch("/api/wallet/create-payment", {
      method: "POST",
      body: JSON.stringify({ amount: amt, utrNumber: utrVal })
    });
    fb.className = "alert success";
    fb.innerHTML = `Deposit Request <strong>${escapeHtml(res.payment.paymentId)}</strong> submitted for <strong>₹${res.payment.amount}</strong> (UTR: <code>${escapeHtml(res.payment.utrNumber)}</code>). Balance will credit right after admin verification.`;
    fb.style.display = "block";
    $("upiUtrInput").value = "";
    $("upiQrBox").style.display = "none";
    showToast("Payment UTR submitted!");
    loadWallet();
  } catch (err) {
    fb.className = "alert error";
    fb.textContent = err.message;
    fb.style.display = "block";
  } finally {
    btn.disabled = false;
  }
});

async function loadTickets() {
  try {
    const { tickets } = await apiFetch("/api/support/tickets");
    $("ticketsList").innerHTML = tickets.length ? tickets.map((t) => `<div class="alert"><div style="display:flex;justify-content:space-between;margin-bottom:6px"><strong>${escapeHtml(t.ticketId)} — ${escapeHtml(t.subject)}</strong><span class="badge ${escapeHtml(t.status)}">${escapeHtml(t.status)}</span></div>${(t.messages || []).map((m) => `<p style="margin:4px 0"><strong>[${escapeHtml(m.sender)}]</strong> ${escapeHtml(m.text)}</p>`).join("")}</div>`).join("") : `<div class="alert">No support tickets yet.</div>`;
  } catch (err) {}
}
$("newTicketForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentUser) return $("authModal").classList.add("open");
  try {
    await apiFetch("/api/support/tickets", { method: "POST", body: JSON.stringify({ category: $("ticketCatSelect").value, orderId: $("ticketOrderInput").value.trim(), subject: $("ticketSubjectInput").value.trim(), message: $("ticketMsgInput").value.trim() }) });
    $("newTicketForm").reset(); showToast("Ticket created"); loadTickets();
  } catch (err) { showToast(err.message); }
});

async function loadNotifications() {
  try {
    const { notifications } = await apiFetch("/api/support/notifications");
    if ($("notifBadge")) $("notifBadge").textContent = notifications.length;
    $("notificationsList").innerHTML = notifications.length ? notifications.map((n) => `<div class="alert"><strong>${escapeHtml(n.title)}</strong><p>${escapeHtml(n.body)}</p></div>`).join("") : `<div class="alert">No notifications yet.</div>`;
  } catch (err) {}
}

async function loadAdminOverview() {
  try {
    const data = await apiFetch("/api/admin/overview"), s = data.stats;
    $("adminKpis").innerHTML = `<div class="kpi"><span>Users</span><strong>${s.totalUsers}</strong></div><div class="kpi"><span>Orders</span><strong>${s.totalOrders}</strong></div><div class="kpi"><span>Active</span><strong>${s.activeOrders}</strong></div><div class="kpi"><span>Revenue</span><strong>₹${s.totalRevenue}</strong></div><div class="kpi"><span>Pending Pay</span><strong>${s.pendingPayments}</strong></div><div class="kpi"><span>Provider Bal</span><strong>${escapeHtml(String(data.providerBalance?.balance ?? "N/A"))}</strong></div>`;
    loadAdminTab("adm-payments");
  } catch (err) { showToast(err.message); }
}

async function loadAdminTab(tab) {
  document.querySelectorAll("[data-admintab]").forEach((b) => b.classList.toggle("active", b.dataset.admintab === tab));
  const box = $("adminSubView"); box.innerHTML = `<div class="alert">Loading...</div>`;
  try {
    if (tab === "adm-orders") {
      const { orders } = await apiFetch("/api/admin/orders");
      box.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Order</th><th>User</th><th>Service</th><th>Charge</th><th>Status</th><th>Action</th></tr></thead><tbody>${orders.map((o) => `<tr><td><code>${escapeHtml(o.orderId)}</code></td><td>${escapeHtml(o.userEmail)}</td><td>${escapeHtml(o.serviceName)}</td><td>₹${o.charge}</td><td><span class="badge ${escapeHtml(o.status)}">${escapeHtml(o.status)}</span></td><td>${o.refunded ? "Refunded" : `<button class="btn sm danger" onclick="adminRefund('${escapeHtml(o.orderId)}')">Refund</button>`}</td></tr>`).join("")}</tbody></table></div>`;
    } else if (tab === "adm-payments") {
      const { payments } = await apiFetch("/api/admin/payments");
      box.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Payment</th><th>User</th><th>Amount</th><th>UTR Number</th><th>Status</th><th>Action</th></tr></thead><tbody>${payments.map((p) => `<tr><td><code>${escapeHtml(p.paymentId)}</code></td><td>${escapeHtml(p.userEmail)}</td><td><strong>₹${p.amount}</strong></td><td><code>${escapeHtml(p.utrNumber || p.gatewayPaymentId || "N/A")}</code></td><td><span class="badge ${escapeHtml(p.status)}">${escapeHtml(p.status)}</span></td><td>${p.status === "paid" ? "Approved" : `<button class="btn sm" onclick="adminVerifyPay('${escapeHtml(p.paymentId)}', '${escapeHtml(p.utrNumber || "")}')">Approve</button>`}</td></tr>`).join("")}</tbody></table></div>`;
    } else if (tab === "adm-users") {
      const { users } = await apiFetch("/api/admin/users");
      box.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Email</th><th>Role</th><th>Status</th><th>Balance</th><th>Orders</th></tr></thead><tbody>${users.map((u) => `<tr><td>${escapeHtml(u.email)}</td><td><span class="badge ${escapeHtml(u.role)}">${escapeHtml(u.role)}</span></td><td>${escapeHtml(u.status)}</td><td>₹${Number(u.wallet?.balance || 0).toFixed(2)}</td><td>${u.profile?.totalOrders || 0}</td></tr>`).join("")}</tbody></table></div>`;
    } else if (tab === "adm-services") {
      const ov = await apiFetch("/api/admin/overview");
      box.innerHTML = `<form class="form-grid" id="adminSettingsForm"><div class="form-row"><label>Markup % <input class="input" id="admMarkup" type="number" step="0.5" value="${ov.pricing.markupPercent}" /></label><label>Min Deposit <input class="input" id="admMinDep" type="number" value="${ov.pricing.minDeposit}" /></label></div><label>Announcement <input class="input" id="admAnnounce" type="text" value="${escapeHtml(ov.pricing.announcement || "")}" /></label><button class="btn" type="submit">SAVE SETTINGS</button></form>`;
      $("adminSettingsForm").addEventListener("submit", async (e) => { e.preventDefault(); await apiFetch("/api/admin/settings", { method: "POST", body: JSON.stringify({ markupPercent: Number($("admMarkup").value), minDeposit: Number($("admMinDep").value), announcement: $("admAnnounce").value }) }); showToast("Settings saved"); bootstrapData(); });
    } else if (tab === "adm-tickets") {
      const { tickets } = await apiFetch("/api/admin/tickets");
      box.innerHTML = tickets.map((t) => `<div class="alert"><strong>${escapeHtml(t.ticketId)} (${escapeHtml(t.userEmail)}) — ${escapeHtml(t.subject)}</strong>${(t.messages || []).map((m) => `<p>[${escapeHtml(m.sender)}] ${escapeHtml(m.text)}</p>`).join("")}<button class="btn sm" style="margin-top:6px" onclick="adminReplyTicket('${escapeHtml(t.ticketId)}')">Reply</button></div>
`).join("");
    } else if (tab === "adm-logs") {
      const { logs } = await apiFetch("/api/admin/logs");
      box.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Action</th><th>Actor</th><th>Target</th><th>Time</th></tr></thead><tbody>${logs.map((l) => `<tr><td>${escapeHtml(l.action)}</td><td>${escapeHtml(l.actorEmail || "")}</td><td>${escapeHtml(l.targetId || "")}</td><td>${escapeHtml(l.createdAt || "")}</td></tr>`).join("")}</tbody></table></div>`;
    }
  } catch (err) { box.innerHTML = `<div class="alert error">${escapeHtml(err.message)}</div>`; }
}

document.querySelectorAll("[data-admintab]").forEach((btn) => btn.addEventListener("click", () => loadAdminTab(btn.dataset.admintab)));

window.adminVerifyPay = async function (paymentId, utrNumber) {
  try { await apiFetch("/api/admin/payments/approve", { method: "POST", body: JSON.stringify({ paymentId, utrNumber }) }); showToast("Payment approved"); loadAdminTab("adm-payments"); } catch (err) { showToast(err.message); }
};
window.adminRefund = async function (orderId) {
  try { await apiFetch("/api/admin/orders/refund", { method: "POST", body: JSON.stringify({ orderId }) }); showToast("Order refunded"); loadAdminTab("adm-orders"); } catch (err) { showToast(err.message); }
};
window.adminReplyTicket = async function (ticketId) {
  const reply = prompt("Enter admin reply:"); if (!reply) return;
  try { await apiFetch(`/api/admin/tickets/${ticketId}/reply`, { method: "POST", body: JSON.stringify({ message: reply }) }); showToast("Reply sent"); loadAdminTab("adm-tickets"); } catch (err) { showToast(err.message); }
};

async function loadMe() {
  if (!currentUser) return;
  try {
    const me = await apiFetch("/api/me");
    const em = (currentUser.email || "").toLowerCase();
currentRole = (em === "abdulhamid53364@gmail.com" || em === "hamidabdul91611@gmail.com" || me.role === "admin" || me.user?.role === "admin") ? "admin" : "user";
    
    const bal = Number(me.wallet?.balance || 0).toFixed(2);
    if ($("topUserEmail")) $("topUserEmail").textContent = currentUser.email;
    if ($("topUserRole")) $("topUserRole").textContent = currentRole.toUpperCase();
    if ($("topWalletBadge")) $("topWalletBadge").textContent = `Balance: ₹${bal}`;
    if ($("kpiBalance")) $("kpiBalance").textContent = `₹${bal}`;
    if ($("kpiOrders")) $("kpiOrders").textContent = me.profile?.totalOrders || 0;
    if ($("kpiSpent")) $("kpiSpent").textContent = `₹${Number(me.wallet?.totalSpent || 0).toFixed(2)}`;
    if ($("profEmail")) $("profEmail").textContent = currentUser.email;
    if ($("profUid")) $("profUid").textContent = currentUser.uid;
    if ($("profRole")) $("profRole").textContent = currentRole;
    if ($("adminNavTab")) $("adminNavTab").style.display = currentRole === "admin" ? "flex" : "none";
  } catch (err) { console.error(err); }
}

async function bootstrapData() {
  const badge = $("backendStatusBadge");
  if (badge) { badge.className = "badge pending"; badge.textContent = "API: Checking..."; }
  try {
    const health = await apiFetch("/api/health");
    if (badge) { badge.className = "badge ok"; badge.textContent = "API: Online"; }
    const svcRes = await apiFetch("/api/services");
    allServices = svcRes.services || [];
    if ($("serviceCountPill")) $("serviceCountPill").textContent = allServices.length;
    if ($("kpiServices")) $("kpiServices").textContent = allServices.length;
    renderServices();
    populateOrderServices();
  } catch (err) {
    if (badge) { badge.className = "badge error"; badge.textContent = "API: Offline"; }
  }
}

$("refreshAllBtn")?.addEventListener("click", () => { bootstrapData(); if (currentUser) loadMe(); showToast("Synced"); });

onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  if (user) {
    if ($("logoutBtn")) $("logoutBtn").style.display = "inline-flex";
    if ($("authHeaderBtn")) $("authHeaderBtn").style.display = "none";
    if ($("dashboardAuthHint")) $("dashboardAuthHint").style.display = "none";
    await loadMe();
  } else {
    currentRole = "guest";
    if ($("topUserEmail")) $("topUserEmail").textContent = "Guest Visitor";
    if ($("topUserRole")) $("topUserRole").textContent = "GUEST";
    if ($("topWalletBadge")) $("topWalletBadge").textContent = "Balance: ₹0.00";
    if ($("logoutBtn")) $("logoutBtn").style.display = "none";
    if ($("authHeaderBtn")) $("authHeaderBtn").style.display = "inline-flex";
    if ($("adminNavTab")) $("adminNavTab").style.display = "none";
  }
  bootstrapData();
});
