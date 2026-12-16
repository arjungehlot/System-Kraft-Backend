require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const nodemailer = require('nodemailer');
const Contact = require('./models/Contact');

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());

// ---- MongoDB connection -------------------------------------------------
// Some networks / ISPs / VPNs cannot resolve MongoDB Atlas "SRV" records
// (error: querySrv ENOTFOUND). Using public DNS servers for Node's lookups fixes it.
// Set USE_PUBLIC_DNS=false in .env to turn this off.
if (process.env.USE_PUBLIC_DNS !== 'false') {
  require('dns').setServers(['8.8.8.8', '1.1.1.1', '8.8.4.4']);
}

const mongoUri = process.env.MONGODB_URI || process.env.MONGODB_URL;
// Optional fallback: the "standard" (non-SRV) connection string from Atlas,
// which looks like mongodb://host1:27017,host2:27017,host3:27017/...
const directUri = process.env.MONGODB_URI_DIRECT;
const DEFAULT_DB = 'system_kraft';

if (!mongoUri && !directUri) {
  console.error('MongoDB URI is not defined in .env file (MONGODB_URI)');
  process.exit(1);
}

// Make sure the URI has a database name, otherwise append /system_kraft
function withDbName(uri) {
  const [base, query] = uri.split('?');
  const m = base.match(/^(mongodb(?:\+srv)?:\/\/[^/]+)(?:\/(.*))?$/);
  if (!m) return uri;
  const baseWithDb = m[2] ? base : `${m[1]}/${DEFAULT_DB}`;
  return query ? `${baseWithDb}?${query}` : baseWithDb;
}

const candidateUris = [mongoUri, directUri].filter(Boolean).map(withDbName);

async function connectDB(attempt = 1) {
  for (const uri of candidateUris) {
    const isSrv = uri.startsWith('mongodb+srv://');
    try {
      await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
      console.log(`Connected to MongoDB successfully (${isSrv ? 'SRV' : 'direct'} connection)`);
      return;
    } catch (err) {
      console.error(`MongoDB connection failed (${isSrv ? 'SRV' : 'direct'}): ${err.message}`);
      if (err.code === 'ENOTFOUND' && isSrv) {
        console.error('  -> DNS could not resolve the Atlas cluster. Check the internet/VPN, confirm the cluster still exists in Atlas,');
        console.error('     or add MONGODB_URI_DIRECT (non-SRV string) to .env.');
      }
    }
  }
  const wait = Math.min(30000, attempt * 5000);
  console.log(`Retrying MongoDB connection in ${wait / 1000}s (attempt ${attempt + 1})...`);
  setTimeout(() => connectDB(attempt + 1), wait);
}

connectDB();


// ---------- Lead notification email template ----------
const escapeHtml = (v) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function buildLeadEmail({ name, company, email, phone, industry, requirementType, details }) {
  const n = escapeHtml(name);
  const c = escapeHtml(company) || '—';
  const e = escapeHtml(email);
  const p = escapeHtml(phone);
  const i = escapeHtml(industry) || '—';
  const r = escapeHtml(requirementType);
  const d = escapeHtml(details).replace(/\n/g, '<br>');
  const when = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
  const initials = (name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

  const row = (label, value) => `
    <tr>
      <td style="padding:7px 0;width:96px;font-size:12px;color:#64748b;vertical-align:top;">${label}</td>
      <td style="padding:7px 0;font-size:13px;color:#0f172a;font-weight:600;vertical-align:top;">${value}</td>
    </tr>`;

  return `<!doctype html>
<html><body style="margin:0;padding:0;background:#eef2f7;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2f7;padding:20px 10px;">
<tr><td align="center">
  <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e2e8f0;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">

    <!-- header with logo -->
    <tr><td style="background:#0b1730;padding:16px 22px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
        <td style="vertical-align:middle;">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>
            <td style="width:32px;height:32px;background:#2563eb;border-radius:8px;text-align:center;color:#ffffff;font-weight:800;font-size:17px;line-height:32px;">B</td>
            <td style="padding-left:10px;color:#ffffff;font-size:16px;font-weight:700;letter-spacing:.2px;">Build<span style="color:#60a5fa;">Software</span></td>
          </tr></table>
        </td>
        <td align="right" style="color:#94a3b8;font-size:11px;">${when} IST</td>
      </tr></table>
    </td></tr>

    <!-- title -->
    <tr><td style="padding:20px 22px 6px;">
      <p style="margin:0;font-size:11px;font-weight:700;letter-spacing:1.4px;color:#2563eb;">NEW WEBSITE ENQUIRY</p>
      <table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:10px;"><tr>
        <td style="width:40px;height:40px;background:#e0e9ff;border-radius:50%;text-align:center;color:#1d4ed8;font-weight:800;font-size:14px;line-height:40px;">${escapeHtml(initials)}</td>
        <td style="padding-left:12px;">
          <p style="margin:0;font-size:18px;font-weight:800;color:#0f172a;line-height:1.2;">${n}</p>
          <p style="margin:2px 0 0;font-size:12px;color:#64748b;">${c}</p>
        </td>
        <td style="padding-left:12px;"><span style="display:inline-block;background:#e0f2fe;color:#0369a1;font-size:11px;font-weight:700;padding:4px 10px;border-radius:999px;">${r}</span></td>
      </tr></table>
    </td></tr>

    <!-- details -->
    <tr><td style="padding:8px 22px 0;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #eef2f7;">
        ${row('Email', `<a href="mailto:${e}" style="color:#2563eb;text-decoration:none;">${e}</a>`)}
        ${row('Phone', `<a href="tel:${p}" style="color:#0f172a;text-decoration:none;">${p}</a>`)}
        ${row('Industry', i)}
      </table>
    </td></tr>

    <!-- message -->
    <tr><td style="padding:10px 22px 4px;">
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-left:3px solid #2563eb;border-radius:8px;padding:11px 14px;">
        <p style="margin:0 0 4px;font-size:11px;font-weight:700;letter-spacing:1px;color:#64748b;">REQUIREMENT DETAILS</p>
        <p style="margin:0;font-size:13px;line-height:1.55;color:#1e293b;">${d}</p>
      </div>
    </td></tr>

    <!-- actions -->
    <tr><td style="padding:14px 22px 18px;">
      <a href="mailto:${e}?subject=Re:%20Your%20enquiry%20with%20BuildSoftware" style="display:inline-block;background:#2563eb;color:#ffffff;font-size:13px;font-weight:700;text-decoration:none;padding:9px 18px;border-radius:8px;">Reply to ${n.split(' ')[0]}</a>
      <a href="tel:${p}" style="display:inline-block;margin-left:6px;background:#ffffff;color:#0f172a;font-size:13px;font-weight:700;text-decoration:none;padding:8px 16px;border-radius:8px;border:1px solid #cbd5e1;">Call</a>
    </td></tr>

    <!-- signature -->
    <tr><td style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:14px 22px;">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>
        <td style="width:28px;height:28px;background:#2563eb;border-radius:7px;text-align:center;color:#ffffff;font-weight:800;font-size:14px;line-height:28px;">B</td>
        <td style="padding-left:10px;">
          <p style="margin:0;font-size:13px;font-weight:800;color:#0f172a;">Build<span style="color:#2563eb;">Software</span></p>
          <p style="margin:1px 0 0;font-size:11px;color:#64748b;">Custom systems, automation &amp; dashboards for growing businesses</p>
        </td>
      </tr></table>
      <p style="margin:8px 0 0;font-size:10.5px;color:#94a3b8;">Sent automatically from the BuildSoftware website contact form. Reply directly to this email to reach the lead.</p>
    </td></tr>

  </table>
</td></tr>
</table>
</body></html>`;
}

// Routes
app.post('/api/contact', async (req, res) => {
  try {
    const { name, company, email, phone, industry, requirementType, details } = req.body;
    
    // Validate required fields
    if (!name || !email || !phone || !requirementType || !details) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    // Create a new contact entry
    const newContact = new Contact({
      name,
      company,
      email,
      phone,
      industry,
      requirementType,
      details
    });

    // Save to database (if the DB is down we still email the lead so it is not lost)
    let saved = false;
    try {
      if (mongoose.connection.readyState === 1) {
        await newContact.save();
        saved = true;
      } else {
        console.error('Database not connected: contact not saved, will try email only');
      }
    } catch (dbError) {
      console.error('Error saving contact to database:', dbError.message);
    }

    // Set up nodemailer transporter
    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS
      }
    });

    // Send email
    const mailOptions = {
      from: `"BuildSoftware Website" <${process.env.EMAIL_USER}>`,
      to: 'arjungehlot552@gmail.com',
      replyTo: email,
      subject: `New enquiry: ${name}${requirementType ? ' · ' + requirementType : ''}`,
      html: buildLeadEmail({ name, company, email, phone, industry, requirementType, details })
    };


    let emailed = false;
    try {
      await transporter.sendMail(mailOptions);
      emailed = true;
      console.log('Email sent successfully');
    } catch (emailError) {
      console.error('Error sending email:', emailError);
    }

    // Fail only if the lead was neither saved nor emailed
    if (!saved && !emailed) {
      return res.status(503).json({ error: 'Service temporarily unavailable. Please try again shortly.' });
    }

    res.status(201).json({ message: 'Contact form submitted successfully' });
  } catch (error) {
    console.error('Error saving contact form:', error);
    res.status(500).json({ error: 'Failed to submit contact form' });
  }
});

// Start the server
app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
