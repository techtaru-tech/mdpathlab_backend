// Meta WhatsApp Cloud API — just the two calls a receipt needs: upload the PDF, then send an approved template whose
// header is that document. Business-initiated messages must use an approved template (a plain document message only
// works inside a 24-hour window the customer opened), so the receipt always goes as a template.

const GRAPH = 'https://graph.facebook.com/v21.0';

export type WhatsappConfig = { phoneNumberId: string; accessToken: string; template: string; language: string };

export class WhatsappSendError extends Error {}

/** Indian mobile numbers are stored as 10 digits; WhatsApp needs the country code. */
export function toWhatsappNumber(phone: string): string | null {
  const digits = phone.replace(/\D/g, '');
  if (/^[6-9]\d{9}$/.test(digits)) return `91${digits}`;
  if (/^91[6-9]\d{9}$/.test(digits)) return digits;
  return null;
}

async function graphError(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as { error?: { message?: string; code?: number; error_data?: { details?: string } } } | null;
  const e = body?.error;
  const detail = e?.error_data?.details ? ` — ${e.error_data.details}` : '';
  return e?.message ? `WhatsApp error${e.code ? ` ${e.code}` : ''}: ${e.message}${detail}` : `WhatsApp error: HTTP ${res.status}`;
}

export async function uploadPdf(cfg: WhatsappConfig, pdf: Buffer, fileName: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', 'application/pdf');
  form.append('file', new Blob([new Uint8Array(pdf)], { type: 'application/pdf' }), fileName);
  const res = await fetchImpl(`${GRAPH}/${encodeURIComponent(cfg.phoneNumberId)}/media`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.accessToken}` },
    body: form,
  });
  if (!res.ok) throw new WhatsappSendError(await graphError(res));
  const body = (await res.json()) as { id?: string };
  if (!body.id) throw new WhatsappSendError('WhatsApp error: no media id returned');
  return body.id;
}

/** Sends the receipt template; returns WhatsApp's message id. bodyParams fill {{1}}, {{2}}, … in order. */
export async function sendDocumentTemplate(
  cfg: WhatsappConfig,
  to: string,
  media: { id: string; fileName: string },
  bodyParams: string[],
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const res = await fetchImpl(`${GRAPH}/${encodeURIComponent(cfg.phoneNumberId)}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to,
      type: 'template',
      template: {
        name: cfg.template,
        language: { code: cfg.language },
        components: [
          { type: 'header', parameters: [{ type: 'document', document: { id: media.id, filename: media.fileName } }] },
          { type: 'body', parameters: bodyParams.map((text) => ({ type: 'text', text })) },
        ],
      },
    }),
  });
  if (!res.ok) throw new WhatsappSendError(await graphError(res));
  const body = (await res.json()) as { messages?: { id?: string }[] };
  const id = body.messages?.[0]?.id;
  if (!id) throw new WhatsappSendError('WhatsApp error: no message id returned');
  return id;
}
