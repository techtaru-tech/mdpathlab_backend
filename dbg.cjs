require('dotenv').config({ quiet: true });
const { PrismaClient } = require('@prisma/client');
const jwt = require('jsonwebtoken');
(async () => {
  const p = new PrismaClient();
  const lab = await p.lab.findFirst({ where: { status: 'ACTIVE', name: { contains: 'KANPUR' } } });
  const t = jwt.sign({ sub: lab.id, email: lab.email, labId: lab.id, type: 'lab' }, process.env.JWT_SECRET, { expiresIn: '10m' });
  const H = { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' };
  const o = await fetch('http://localhost:3001/lab/bookings/patient/otp', { method: 'POST', headers: H, body: JSON.stringify({ phone: '9999933333' }) });
  const ob = await o.json(); console.log('otp', o.status, JSON.stringify({ ...ob, devCode: ob.devCode ? 'yes' : 'no' }));
  const v = await fetch('http://localhost:3001/lab/bookings/patient/verify', { method: 'POST', headers: H, body: JSON.stringify({ phone: '9999933333', otp: ob.devCode, name: 'Report Name Test' }) });
  const vb = await v.json(); console.log('verify', v.status, vb.message ?? Object.keys(vb).join(','));
  await p.$disconnect();
})();
