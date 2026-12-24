import nodemailer from 'nodemailer';

// Sends email to the site's users, from the admin portal. Only the
// admin can call it, and only when SMTP is configured in .env —
// otherwise the compose box says so and points at the CSV export.
//
// The free way to set it up: a Gmail account with 2-step verification
// and an app password (Google Account → Security → App passwords).
//   SMTP_HOST=smtp.gmail.com
//   SMTP_PORT=587
//   SMTP_USER=<the Gmail address>
//   SMTP_PASS=<the 16-character app password, never the Gmail password>
//   SMTP_FROM=<the Gmail address, or a name like "YourTool <...@gmail.com>">
// Gmail's free limit is 500 recipients a day. Any other SMTP host
// works the same way — the same four variables, different values.
//
// Privacy: every recipient goes in BCC, so no user ever sees another
// user's email address. Only the count is logged, never the addresses.

export function isMailConfigured() {
  return Boolean(
    process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS,
  );
}

function makeTransport() {
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
}

// Sends one email to every registered user. Returns how many
// addresses it went to. Throws when SMTP is not configured.
export async function sendMailToUsers(db, { subject, message }) {
  if (!isMailConfigured()) {
    const err = new Error('Email sending is not set up yet');
    err.code = 'NOT_CONFIGURED';
    throw err;
  }
  const rows = db.prepare('SELECT email FROM users ORDER BY email').all();
  const recipients = rows.map((row) => row.email).filter(Boolean);
  if (!recipients.length) return { sent: 0, recipients: 0 };
  const from = process.env.SMTP_FROM || process.env.SMTP_USER;
  await makeTransport().sendMail({
    from,
    bcc: recipients,
    subject,
    text: message,
  });
  return { sent: recipients.length, recipients: recipients.length };
}

// Sends one email to one address — password resets, receipts, expiry
// reminders. Same SMTP settings as the bulk sender above; throws
// NOT_CONFIGURED when they are missing, so callers can say so
// instead of pretending the mail went out.
export async function sendMail({ to, subject, text }) {
  if (!isMailConfigured()) {
    const err = new Error('Email sending is not set up yet');
    err.code = 'NOT_CONFIGURED';
    throw err;
  }
  const from = process.env.SMTP_FROM || process.env.SMTP_USER;
  await makeTransport().sendMail({ from, to, subject, text });
  return { sent: 1 };
}
