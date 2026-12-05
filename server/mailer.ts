import { isSafeWebhookUrl, signWebhookPayload } from './security.ts';

export interface PasswordResetNotificationParams {
  toEmail: string;
  recipientName: string;
  resetUrl: string;
  expiresInMinutes: number;
  appName: string;
  authSecret: string;
}

export interface DeliveryResult {
  delivered: boolean;
  channel: 'resend' | 'webhook' | 'none';
  detail: string;
}

export async function sendPasswordResetNotification(
  params: PasswordResetNotificationParams
): Promise<DeliveryResult> {
  const emailApiKey = (process.env.EMAIL_API_KEY || '').trim();
  const emailFrom = (process.env.EMAIL_FROM || '').trim();
  const webhookUrl = (process.env.PASSWORD_RESET_WEBHOOK || '').trim();
  const allowLocalHttp = process.env.NODE_ENV !== 'production';

  // Prioritas 1: Resend Email API jika EMAIL_API_KEY & EMAIL_FROM tersedia
  if (emailApiKey && emailFrom) {
    const html = `
      <div style="font-family: sans-serif; line-height: 1.6; color: #0f172a; max-width: 560px;">
        <h2 style="color: #047857; margin-bottom: 8px;">Permintaan Reset Kata Sandi</h2>
        <p>Assalamu'alaikum <strong>${escapeHtml(params.recipientName)}</strong>,</p>
        <p>Kami menerima permintaan untuk mengatur ulang kata sandi akun Anda pada <strong>${escapeHtml(params.appName)}</strong>.</p>
        <p style="margin: 20px 0;">
          <a href="${escapeHtml(params.resetUrl)}" style="display:inline-block;background:#047857;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600;">
            Atur Ulang Kata Sandi
          </a>
        </p>
        <p style="font-size: 13px; color: #475569;">
          Tautan ini hanya berlaku satu kali selama <strong>${params.expiresInMinutes} menit</strong>.
          Apabila Anda tidak mengajukan permintaan ini, abaikan email ini dan kata sandi Anda tidak akan berubah.
        </p>
      </div>
    `.trim();

    const text = [
      `Permintaan Reset Kata Sandi — ${params.appName}`,
      `Assalamu'alaikum ${params.recipientName},`,
      `Gunakan tautan berikut untuk mengatur ulang kata sandi Anda (berlaku satu kali selama ${params.expiresInMinutes} menit):`,
      params.resetUrl,
      `Jika Anda tidak mengajukan permintaan ini, abaikan pesan ini.`,
    ].join('\n\n');

    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${emailApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: emailFrom,
          to: [params.toEmail],
          subject: `[${params.appName}] Tautan Reset Kata Sandi`,
          html,
          text,
        }),
        signal: AbortSignal.timeout(8000),
      });

      if (!response.ok) {
        return {
          delivered: false,
          channel: 'resend',
          detail: `Layanan email Resend mengembalikan status HTTP ${response.status}.`,
        };
      }
      return {
        delivered: true,
        channel: 'resend',
        detail: 'Email reset kata sandi dikirim melalui Resend API.',
      };
    } catch {
      return {
        delivered: false,
        channel: 'resend',
        detail: 'Gagal menghubungi layanan email Resend.',
      };
    }
  }

  // Prioritas 2: Outbound PASSWORD_RESET_WEBHOOK (mis. Apps Script / Relay Email eksternal)
  if (webhookUrl && isSafeWebhookUrl(webhookUrl, allowLocalHttp)) {
    const payloadJson = JSON.stringify({
      event: 'PASSWORD_RESET_REQUESTED',
      appName: params.appName,
      recipientEmail: params.toEmail,
      recipientName: params.recipientName,
      resetUrl: params.resetUrl,
      expiresInMinutes: params.expiresInMinutes,
      requestedAt: new Date().toISOString(),
    });

    try {
      const response = await fetch(webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Webhook-Signature': signWebhookPayload(payloadJson, params.authSecret),
        },
        body: payloadJson,
        signal: AbortSignal.timeout(8000),
      });

      if (!response.ok) {
        return {
          delivered: false,
          channel: 'webhook',
          detail: `Webhook reset kata sandi mengembalikan status HTTP ${response.status}.`,
        };
      }
      return {
        delivered: true,
        channel: 'webhook',
        detail: 'Permintaan pengiriman email diteruskan ke PASSWORD_RESET_WEBHOOK.',
      };
    } catch {
      return {
        delivered: false,
        channel: 'webhook',
        detail: 'Gagal menghubungi PASSWORD_RESET_WEBHOOK.',
      };
    }
  }

  return {
    delivered: false,
    channel: 'none',
    detail: 'Belum ada layanan email (EMAIL_API_KEY/EMAIL_FROM) atau PASSWORD_RESET_WEBHOOK yang dikonfigurasi.',
  };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
