import nodemailer from 'nodemailer';

export function mailTransport() {
    if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) return null;
    const port = Number(process.env.SMTP_PORT || 587);
    return nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port,
        secure: port === 465,
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
    });
}

export async function sendEmail(to, subject, text) {
    const transport = mailTransport();
    if (!transport || !to) return;
    const senderEmail = process.env.SMTP_FROM || (process.env.SMTP_HOST?.includes('gmail') ? process.env.SMTP_USER : (process.env.ADMIN_EMAIL || process.env.SMTP_USER));
    await transport.sendMail({ from: `FrameFlow <${senderEmail}>`, to, subject, text });
}

export async function sendWhatsApp(to, message) {
    if (!process.env.WHATSAPP_PROVIDER_URL || !to) return;
    await fetch(process.env.WHATSAPP_PROVIDER_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.WHATSAPP_AUTH_TOKEN}` },
        body: JSON.stringify({ to, from: process.env.WHATSAPP_FROM, message })
    }).catch(() => undefined);
}
