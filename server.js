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

app.get('/', (req, res) => {
  res.json({
    status: 'Live',
    service: 'HAMID WORLD SMM API',
    sandbox: SANDBOX
  });
});

app.post('/api/smm', async (req, res) => {
  try {
    const { action, ...rest } = req.body;
    if (!action) {
      return res.status(400).json({ error: 'Action is required' });
    }

    if (SANDBOX && action === 'add') {
      return res.json({
        order: Math.floor(100000 + Math.random() * 900000),
        sandbox: true,
        message: 'Sandbox test order created'
      });
    }

    const params = new URLSearchParams({
      key: SMM_API_KEY,
      action,
      ...rest
    });

    const response = await fetch(SMM_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString()
    });

    const data = await response.json();
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`HAMID WORLD server running on port ${PORT}`);
});
