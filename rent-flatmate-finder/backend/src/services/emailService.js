import nodemailer from 'nodemailer';

let transporter = null;

function getTransporter() {
  if (transporter) return transporter;

  if (!process.env.SMTP_HOST || !process.env.SMTP_USER) {
    console.warn('[emailService] SMTP not configured - emails will be logged to console instead of sent.');
    return null;
  }

  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
  return transporter;
}

async function send(to, subject, html) {
  const t = getTransporter();
  if (!t) {
    console.log(`[emailService] (no SMTP configured) Would send email to ${to}: ${subject}`);
    return { skipped: true };
  }
  try {
    await t.sendMail({
      from: process.env.EMAIL_FROM || 'no-reply@rentflat.example.com',
      to,
      subject,
      html,
    });
    return { sent: true };
  } catch (err) {
    // Email failures should never crash the request that triggered them.
    console.error('[emailService] Failed to send email:', err.message);
    return { error: err.message };
  }
}

export async function notifyOwnerOfHighInterest({ ownerEmail, ownerName, tenantName, listingTitle, score, explanation }) {
  return send(
    ownerEmail,
    `Strong match on your listing "${listingTitle}"`,
    `<p>Hi ${ownerName},</p>
     <p><strong>${tenantName}</strong> just expressed interest in your listing "<strong>${listingTitle}</strong>" with an AI compatibility score of <strong>${score}/100</strong>.</p>
     <p>${explanation}</p>
     <p>Log in to Rent & Flatmate Finder to review and respond.</p>`
  );
}

export async function notifyTenantOfInterestResponse({ tenantEmail, tenantName, listingTitle, status }) {
  const verb = status === 'accepted' ? 'accepted' : 'declined';
  return send(
    tenantEmail,
    `Your interest in "${listingTitle}" was ${verb}`,
    `<p>Hi ${tenantName},</p>
     <p>The owner has <strong>${verb}</strong> your interest in "<strong>${listingTitle}</strong>".</p>
     ${status === 'accepted' ? '<p>You can now chat with the owner in real time on the platform.</p>' : ''}`
  );
}
