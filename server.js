const express = require('express');
const cors = require('cors');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const PORT = process.env.PORT || 3000;
const SMM_API_URL = process.env.SMM_API_URL || 'https://xmediasmm.in/api/v2';
const SMM_API_KEY = process.env.SMM_API_KEY;
const SANDBOX = process.env.SMM_SANDBOX_MODE === 'true';
const ADMIN_EMAIL = 'abdulhamid53364@gmail.com';

let settings = { markupPercent: 20, announcement: '' };
const users = new Map();
const orders = [];
const payments = [];
const tickets = [];
const notifications = [];
const auditLogs = [];

function getUserFromAuth(req) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.replace('Bearer ', '').trim();
  if (!token) return { uid: 'guest', email: '' };
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString('utf8'));
    return { uid: payload.user_id || payload.sub || 'user', email: payload.email || '' };
  } catch {
    return { uid: 'user_' + token.slice(0, 8), email: '' };
  }
}

function ensureUser(info) {
  const key = info.email || info.uid;
  if (!users.has(key)) {
    const isAdmin = info.email && info.email.toLowerCase() === ADMIN_EMAIL;
    users.set(key, {
      uid: info.uid,
      email: info.email || info.uid,
      role: isAdmin ? 'admin' : 'user',
      status: 'active',
      wallet: { balance: isAdmin ? 1000 : 0, totalDeposited: isAdmin ? 1000 : 0, totalSpent: 0 },
      profile: { totalOrders: 0, totalSpent: 0 },
      transactions: []
    });
  }
  return users.get(key);
}

function detectPlatform(cat = '', name = '') {
  const s = `${cat} ${name}`.toLowerCase();
  if (s.includes('instagram') || s.includes('ig ')) return 'Instagram';
  if (s.includes('youtube') || s.includes('yt ')) return 'YouTube';
  if (s.includes('telegram') || s.includes('tg ')) return 'Telegram';
  if (s.includes('facebook') || s.includes('fb ')) return 'Facebook';
  if (s.includes('twitter') || s.includes('x ')) return 'X';
  if (s.includes('tiktok')) return 'TikTok';
  return 'Other';
}

async function callSmmProvider(paramsObj) {
  const params = new URLSearchParams({ key: SMM_API_KEY, ...paramsObj });
  const response = await fetch(SMM_API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString()
  });
  return response.json();
}

app.get('/', (req, res) => res.json({ ok: true, status: 'Live', sandbox: SANDBOX }));
app.get('/api/health', (req, res) => res.json({ ok: true, status: 'online', sandbox: SANDBOX }));
app.get('/api/public/settings', (req, res) => res.json({ ok: true, announcement: settings.announcement, markupPercent: settings.markupPercent }));

app.get('/api/services', async (req, res) => {
  try {
    const raw = await callSmmProvider({ action: 'services' });
    if (!Array.isArray(raw)) return res.json({ services: [] });
    const mult = 1 + (Number(settings.markupPercent) || 0) / 100;
    const services = raw.map(s => ({
      serviceId: String(s.service),
      name: s.name,
      category: s.category || 'General',
      platform: detectPlatform(s.category, s.name),
      rate: Number((Number(s.rate || 0) * mult).toFixed(2)),
      min: Number(s.min || 10),
      max: Number(s.max || 10000)
    }));
    res.json({ services });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/me', (req, res) => {
  const u = ensureUser(getUserFromAuth(req));
  res.json(u);
});

app.get('/api/wallet', (req, res) => {
  const u = ensureUser(getUserFromAuth(req));
  res.json({ wallet: u.wallet, transactions: u.transactions });
});

app.post('/api/wallet/create-payment', (req, res) => {
  const u = ensureUser(getUserFromAuth(req));
  const amount = Number(req.body.amount || 0);
  if (amount <= 0) return res.status(400).json({ error: 'Invalid amount' });
  const paymentId = 'PAY-' + Math.floor(100000 + Math.random() * 900000);
  const p = { paymentId, userEmail: u.email, amount, status: 'Pending', createdAt: new Date().toISOString() };
  payments.unshift(p);
  u.transactions.unshift({ txId: paymentId, type: 'Deposit', amount, status: 'Pending', createdAt: p.createdAt });
  res.json({ payment: p });
});

app.get('/api/orders', (req, res) => {
  const u = ensureUser(getUserFromAuth(req));
  const list = u.role === 'admin' ? orders : orders.filter(o => o.userEmail === u.email);
  res.json({ orders: list });
});

app.post('/api/orders', async (req, res) => {
  try {
    const u = ensureUser(getUserFromAuth(req));
    const { serviceId, link, quantity } = req.body;
    const qty = Number(quantity || 0);
    if (!serviceId || !link || qty <= 0) return res.status(400).json({ error: 'Service, link, and quantity required' });

    const raw = await callSmmProvider({ action: 'services' });
    const svc = Array.isArray(raw) ? raw.find(s => String(s.service) === String(serviceId)) : null;
    const rate = svc ? Number(svc.rate) * (1 + settings.markupPercent / 100) : 10;
    const charge = Number(((rate / 1000) * qty).toFixed(2));

    if (u.wallet.balance < charge) return res.status(400).json({ error: 'Insufficient wallet balance' });

    let providerOrderId = Math.floor(100000 + Math.random() * 900000);
    if (!SANDBOX) {
      const apiRes = await callSmmProvider({ action: 'add', service: serviceId, link, quantity: qty });
      if (apiRes.error) return res.status(400).json({ error: apiRes.error });
      providerOrderId = apiRes.order || providerOrderId;
    }

    u.wallet.balance = Number((u.wallet.balance - charge).toFixed(2));
    u.wallet.totalSpent = Number((u.wallet.totalSpent + charge).toFixed(2));
    u.profile.totalOrders += 1;
    u.profile.totalSpent = u.wallet.totalSpent;

    const order = {
      orderId: 'HW-' + providerOrderId,
      providerOrderId: String(providerOrderId),
      userEmail: u.email,
      serviceId: String(serviceId),
      serviceName: svc ? svc.name : 'SMM Service',
      link,
      quantity: qty,
      charge,
      status: SANDBOX ? 'In progress (Sandbox)' : 'In progress',
      createdAt: new Date().toISOString()
    };
    orders.unshift(order);
    u.transactions.unshift({ txId: order.orderId, type: 'Order', amount: -charge, status: 'Completed', createdAt: order.createdAt });
    res.json({ order });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/orders/:id/sync', async (req, res) => {
  const order = orders.find(o => o.orderId === req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (!SANDBOX) {
    const st = await callSmmProvider({ action: 'status', order: order.providerOrderId });
    if (st.status) order.status = st.status;
  }
  res.json({ order });
});

app.get('/api/support/tickets', (req, res) => {
  const u = ensureUser(getUserFromAuth(req));
  res.json({ tickets: u.role === 'admin' ? tickets : tickets.filter(t => t.userEmail === u.email) });
});

app.post('/api/support/tickets', (req, res) => {
  const u = ensureUser(getUserFromAuth(req));
  const t = { ticketId: 'TKT-' + Math.floor(1000 + Math.random() * 9000), userEmail: u.email, ...req.body, status: 'Open', reply: '', createdAt: new Date().toISOString() };
  tickets.unshift(t);
  res.json({ ticket: t });
});

app.get('/api/support/notifications', (req, res) => res.json({ notifications }));

// Admin Routes
app.get('/api/admin/overview', (req, res) => {
  res.json({
    stats: {
      totalUsers: users.size,
      totalOrders: orders.length,
      totalRevenue: orders.reduce((a, b) => a + b.charge, 0).toFixed(2),
      pendingPayments: payments.filter(p => p.status === 'Pending').length
    },
    settings
  });
});

app.get('/api/admin/orders', (req, res) => res.json({ orders }));
app.get('/api/admin/payments', (req, res) => res.json({ payments }));
app.get('/api/admin/users', (req, res) => res.json({ users: Array.from(users.values()) }));
app.get('/api/admin/tickets', (req, res) => res.json({ tickets }));
app.get('/api/admin/audit-logs', (req, res) => res.json({ logs: auditLogs }));

app.post('/api/admin/settings', (req, res) => {
  settings = { ...settings, ...req.body };
  auditLogs.unshift({ action: 'Update Settings', actor: ADMIN_EMAIL, target: 'Platform', detail: JSON.stringify(settings), createdAt: new Date().toISOString() });
  res.json({ ok: true, settings });
});

app.post('/api/admin/payments/:id/verify', (req, res) => {
  const p = payments.find(x => x.paymentId === req.params.id);
  if (p && p.status !== 'Verified') {
    p.status = 'Verified';
    p.gatewayTxId = req.body.gatewayTxId || 'MANUAL';
    const u = users.get(p.userEmail);
    if (u) {
      u.wallet.balance = Number((u.wallet.balance + p.amount).toFixed(2));
      u.wallet.totalDeposited = Number((u.wallet.totalDeposited + p.amount).toFixed(2));
    }
    auditLogs.unshift({ action: 'Verify Payment', actor: ADMIN_EMAIL, target: p.paymentId, detail: `₹${p.amount}`, createdAt: new Date().toISOString() });
  }
  res.json({ ok: true });
});

app.post('/api/admin/orders/:id/refund', (req, res) => {
  const o = orders.find(x => x.orderId === req.params.id);
  if (o && o.status !== 'Refunded') {
    o.status = 'Refunded';
    const u = users.get(o.userEmail);
    if (u) u.wallet.balance = Number((u.wallet.balance + o.charge).toFixed(2));
    auditLogs.unshift({ action: 'Refund Order', actor: ADMIN_EMAIL, target: o.orderId, detail: req.body.reason || 'Refunded', createdAt: new Date().toISOString() });
  }
  res.json({ ok: true });
});

app.post('/api/support/tickets/:id/reply', (req, res) => {
  const t = tickets.find(x => x.ticketId === req.params.id);
  if (t) { t.reply = req.body.reply; t.status = 'Answered'; }
  res.json({ ok: true });
});

app.listen(PORT, () => console.log(`HAMID WORLD server running on port ${PORT}`));
