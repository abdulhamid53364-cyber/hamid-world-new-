const express = require('express');
const cors = require('cors');
const admin = require('firebase-admin');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const PORT = process.env.PORT || 3000;
const SMM_API_URL = process.env.SMM_API_URL || 'https://xmediasmm.in/api/v2';
const SMM_API_KEY = process.env.SMM_API_KEY;
const SANDBOX = process.env.SMM_SANDBOX_MODE === 'true';
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'abdulhamid53364@gmail.com').toLowerCase();

// Initialize Firebase Admin (Firestore)
let db = null;
if (process.env.FIREBASE_SERVICE_ACCOUNT) {
  try {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount)
    });
    db = admin.firestore();
    console.log('Firebase Firestore connected permanently!');
  } catch (err) {
    console.error('Firebase init error:', err.message);
  }
}

// In-memory cache synced with Firestore
let settings = { markupPercent: 20, announcement: '' };
const users = new Map();
let orders = [];
let payments = [];
let tickets = [];
let notifications = [];
let auditLogs = [];

async function loadFromFirestore() {
  if (!db) return;
  try {
    const settingsDoc = await db.collection('smm_meta').doc('settings').get();
    if (settingsDoc.exists) settings = { ...settings, ...settingsDoc.data() };

    const usersSnap = await db.collection('smm_users').get();
    usersSnap.forEach(doc => users.set(doc.id, doc.data()));

    const ordersSnap = await db.collection('smm_orders').orderBy('createdAt', 'desc').get();
    orders = ordersSnap.docs.map(d => d.data());

    const paySnap = await db.collection('smm_payments').orderBy('createdAt', 'desc').get();
    payments = paySnap.docs.map(d => d.data());

    const tktSnap = await db.collection('smm_tickets').orderBy('createdAt', 'desc').get();
    tickets = tktSnap.docs.map(d => d.data());

    const logSnap = await db.collection('smm_logs').orderBy('createdAt', 'desc').limit(100).get();
    auditLogs = logSnap.docs.map(d => d.data());

    console.log(`Loaded from Firestore: ${users.size} users, ${orders.length} orders, ${payments.length} payments`);
  } catch (err) {
    console.error('Firestore load error:', err.message);
  }
}

function saveDoc(col, id, data) {
  if (!db) return;
  db.collection(col).doc(String(id)).set(data, { merge: true }).catch(e => console.error(`Save ${col}/${id} error:`, e.message));
}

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
  const key = (info.email || info.uid).toLowerCase();
  if (!users.has(key)) {
    const isAdmin = info.email && info.email.toLowerCase() === ADMIN_EMAIL;
    const newUser = {
      uid: info.uid,
      email: info.email || info.uid,
      role: isAdmin ? 'admin' : 'user',
      status: 'active',
      wallet: { balance: isAdmin ? 1000 : 0, totalDeposited: isAdmin ? 1000 : 0, totalSpent: 0 },
      profile: { totalOrders: 0, totalSpent: 0 },
      transactions: []
    };
    users.set(key, newUser);
    saveDoc('smm_users', key, newUser);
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

app.get('/', (req, res) => res.json({ ok: true, status: 'Live', sandbox: SANDBOX, database: db ? 'Firestore' : 'Memory' }));
app.get('/api/health', (req, res) => res.json({ ok: true, status: 'online', sandbox: SANDBOX, database: db ? 'Firestore' : 'Memory' }));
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
  u.transactions.unshift({ txId: paymentId, type: 'Deposit', amount, balanceAfter: u.wallet.balance, description: 'UPI QR Deposit (Pending)', createdAt: p.createdAt });

  saveDoc('smm_payments', paymentId, p);
  saveDoc('smm_users', u.email.toLowerCase(), u);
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
    u.transactions.unshift({ txId: order.orderId, type: 'Order', amount: -charge, balanceAfter: u.wallet.balance, description: order.serviceName, createdAt: order.createdAt });

    saveDoc('smm_orders', order.orderId, order);
    saveDoc('smm_users', u.email.toLowerCase(), u);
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
    if (st.status) {
      order.status = st.status;
      saveDoc('smm_orders', order.orderId, order);
    }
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
  saveDoc('smm_tickets', t.ticketId, t);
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
  const log = { id: 'LOG-' + Date.now(), action: 'Update Settings', actor: ADMIN_EMAIL, target: 'Platform', detail: JSON.stringify(settings), createdAt: new Date().toISOString() };
  auditLogs.unshift(log);
  saveDoc('smm_meta', 'settings', settings);
  saveDoc('smm_logs', log.id, log);
  res.json({ ok: true, settings });
});

app.post('/api/admin/payments/:id/verify', (req, res) => {
  const p = payments.find(x => x.paymentId === req.params.id);
  if (p && p.status !== 'Verified') {
    p.status = 'Verified';
    p.gatewayTxId = req.body.gatewayTxId || 'UPI-VERIFIED';
    saveDoc('smm_payments', p.paymentId, p);

    const u = users.get(p.userEmail.toLowerCase());
    if (u) {
      u.wallet.balance = Number((u.wallet.balance + p.amount).toFixed(2));
      u.wallet.totalDeposited = Number((u.wallet.totalDeposited + p.amount).toFixed(2));
      const tx = u.transactions.find(t => t.txId === p.paymentId);
      if (tx) {
        tx.balanceAfter = u.wallet.balance;
        tx.description = 'UPI QR Deposit (Verified)';
      }
      saveDoc('smm_users', u.email.toLowerCase(), u);
    }
    const log = { id: 'LOG-' + Date.now(), action: 'Verify Payment', actor: ADMIN_EMAIL, target: p.paymentId, detail: `₹${p.amount}`, createdAt: new Date().toISOString() };
    auditLogs.unshift(log);
    saveDoc('smm_logs', log.id, log);
  }
  res.json({ ok: true });
});

app.post('/api/admin/orders/:id/refund', (req, res) => {
  const o = orders.find(x => x.orderId === req.params.id);
  if (o && o.status !== 'Refunded') {
    o.status = 'Refunded';
    saveDoc('smm_orders', o.orderId, o);

    const u = users.get(o.userEmail.toLowerCase());
    if (u) {
      u.wallet.balance = Number((u.wallet.balance + o.charge).toFixed(2));
      u.transactions.unshift({ txId: 'REF-' + o.orderId, type: 'Refund', amount: o.charge, balanceAfter: u.wallet.balance, description: `Refund for ${o.orderId}`, createdAt: new Date().toISOString() });
      saveDoc('smm_users', u.email.toLowerCase(), u);
    }
    const log = { id: 'LOG-' + Date.now(), action: 'Refund Order', actor: ADMIN_EMAIL, target: o.orderId, detail: req.body.reason || 'Refunded', createdAt: new Date().toISOString() };
    auditLogs.unshift(log);
    saveDoc('smm_logs', log.id, log);
  }
  res.json({ ok: true });
});

app.post('/api/support/tickets/:id/reply', (req, res) => {
  const t = tickets.find(x => x.ticketId === req.params.id);
  if (t) {
    t.reply = req.body.reply;
    t.status = 'Answered';
    saveDoc('smm_tickets', t.ticketId, t);
  }
  res.json({ ok: true });
});

loadFromFirestore().then(() => {
  app.listen(PORT, () => console.log(`HAMID WORLD server running on port ${PORT}`));
});


  
