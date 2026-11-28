import { DeliveryStatus } from '../../deliveries/delivery-status.enum';

export interface DeliveryStatusEmailData {
  orderId: string;
  dishName: string;
  customerEmail: string;
  status: DeliveryStatus;
  courierName: string | null;
  updatedAt: string;
}

export const DELIVERY_STATUS_LABELS: Record<DeliveryStatus, string> = {
  [DeliveryStatus.PENDING]: 'Замовлення прийнято',
  [DeliveryStatus.COOKING]: 'Страва готується',
  [DeliveryStatus.READY]: 'Страва готова до видачі',
  [DeliveryStatus.HANDED_TO_COURIER]: 'Передано кур’єру',
  [DeliveryStatus.DELIVERED]: 'Доставлено',
  [DeliveryStatus.CANCELLED]: 'Скасовано',
};

const STATUS_HINTS: Record<DeliveryStatus, string> = {
  [DeliveryStatus.PENDING]: 'Ми прийняли замовлення та передали його на кухню.',
  [DeliveryStatus.COOKING]: 'Шеф-кухар уже готує вашу страву зі свіжих інгредієнтів.',
  [DeliveryStatus.READY]: 'Страва готова та очікує передачі кур’єру.',
  [DeliveryStatus.HANDED_TO_COURIER]: 'Кур’єр вирушив до вас — орієнтовно 25–40 хвилин.',
  [DeliveryStatus.DELIVERED]: 'Смачного! Дякуємо, що обрали Bistro.',
  [DeliveryStatus.CANCELLED]: 'Замовлення скасовано. Кошти повернемо протягом 3 робочих днів.',
};

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function buildDeliveryStatusEmail(data: DeliveryStatusEmailData): string {
  const orderNumber = escapeHtml(data.orderId.slice(0, 8).toUpperCase());
  const statusLabel = DELIVERY_STATUS_LABELS[data.status];
  const statusHint = STATUS_HINTS[data.status];
  const updatedAt = escapeHtml(new Date(data.updatedAt).toLocaleString('uk-UA'));
  const courierRow = data.courierName
    ? `<tr>
                    <td style="padding:12px;border-bottom:1px solid #e5e7eb;color:#6b7280;">Кур’єр</td>
                    <td style="padding:12px;border-bottom:1px solid #e5e7eb;text-align:right;font-weight:600;">${escapeHtml(data.courierName)}</td>
                  </tr>`
    : '';

  return `<!DOCTYPE html>
<html lang="uk">
  <body style="margin:0;padding:0;background:#fdf6ef;font-family:'Segoe UI',Arial,sans-serif;color:#2b2118;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fdf6ef;padding:32px 0;">
      <tr>
        <td align="center">
          <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 8px 24px rgba(76,45,20,0.10);">
            <tr>
              <td style="background:linear-gradient(135deg,#b45309,#ea580c);padding:28px 32px;color:#ffffff;">
                <div style="font-size:22px;font-weight:700;letter-spacing:0.4px;">Bistro</div>
                <div style="font-size:13px;opacity:0.9;margin-top:4px;">Меню та доставка страв</div>
              </td>
            </tr>
            <tr>
              <td style="padding:32px;">
                <h1 style="margin:0 0 8px;font-size:22px;">Замовлення №${orderNumber}</h1>
                <p style="margin:0 0 24px;font-size:15px;line-height:1.6;">
                  Етап приготування змінено на <strong>«${statusLabel}»</strong>.
                  ${statusHint}
                </p>
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px;">
                  <tr>
                    <td style="padding:12px;border-bottom:1px solid #e5e7eb;color:#6b7280;">Страва</td>
                    <td style="padding:12px;border-bottom:1px solid #e5e7eb;text-align:right;font-weight:600;">${escapeHtml(data.dishName)}</td>
                  </tr>
                  ${courierRow}
                  <tr>
                    <td style="padding:12px;border-bottom:1px solid #e5e7eb;color:#6b7280;">Отримувач</td>
                    <td style="padding:12px;border-bottom:1px solid #e5e7eb;text-align:right;">${escapeHtml(data.customerEmail)}</td>
                  </tr>
                  <tr>
                    <td style="padding:12px;color:#6b7280;">Оновлено</td>
                    <td style="padding:12px;text-align:right;">${updatedAt}</td>
                  </tr>
                </table>
                <div style="margin-top:28px;text-align:center;">
                  <a href="http://localhost:3000/client.html"
                     style="display:inline-block;padding:14px 28px;border-radius:10px;background:#ea580c;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;">
                    Відстежити замовлення
                  </a>
                </div>
                <p style="margin:28px 0 0;font-size:12px;color:#9ca3af;line-height:1.6;">
                  Це автоматичне повідомлення, відповідати на нього не потрібно.
                  Якщо ви не оформлювали замовлення, зверніться до підтримки ресторану.
                </p>
              </td>
            </tr>
            <tr>
              <td style="background:#fff7ed;padding:18px 32px;font-size:12px;color:#9a6b4b;text-align:center;">
                © 2026 Bistro — ресторан та доставка страв
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}
