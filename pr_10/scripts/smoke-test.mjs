/**
 * Наскрізна перевірка реального часу:
 * 1) створює страву й замовлення доставки через REST API;
 * 2) підписується на кімнату delivery_<id> через Socket.IO;
 * 3) змінює етап приготування та очікує подію courierLocationUpdated;
 * 4) перевіряє, що Mailpit отримав лист із тим самим номером замовлення.
 *
 * Запуск: npm run smoke (застосунок і Mailpit мають бути вже запущені).
 */
import { io } from 'socket.io-client';

const API = process.env.API_URL ?? 'http://localhost:3000';
const MAILPIT = process.env.MAILPIT_URL ?? 'http://localhost:8025';

async function request(path, options = {}) {
  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers ?? {}) },
  });

  if (!response.ok) {
    throw new Error(`${options.method ?? 'GET'} ${path} → ${response.status}: ${await response.text()}`);
  }

  return response.status === 204 ? null : response.json();
}

function waitForRoomEvent(socket, orderId, timeoutMs = 10_000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Подію courierLocationUpdated не отримано')), timeoutMs);
    socket.once('courierLocationUpdated', (payload) => {
      clearTimeout(timer);
      if (payload.orderId !== orderId) {
        reject(new Error(`Отримано подію для іншого замовлення: ${payload.orderId}`));
        return;
      }
      resolve(payload);
    });
  });
}

async function main() {
  const dish = await request('/dishes', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Паста Карбонара',
      cuisine: 'Італійська кухня',
      price: 320,
      calories: 650,
      weightGrams: 350,
    }),
  });

  const order = await request('/orders', {
    method: 'POST',
    body: JSON.stringify({ dishId: dish.id, customerEmail: 'client@example.com' }),
  });
  console.log(`Створено замовлення ${order.id} (${order.status})`);

  const socket = io(API, { transports: ['websocket'] });
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });

  const room = `delivery_${order.id}`;
  const joined = new Promise((resolve) => socket.once('joined', resolve));
  socket.emit('joinRoom', { roomId: room });
  console.log('joinRoom →', await joined);

  const eventPromise = waitForRoomEvent(socket, order.id);
  const result = await request(`/orders/${order.id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status: 'HANDED_TO_COURIER', courierName: 'Олег' }),
  });
  console.log('PATCH →', result);

  console.log('WebSocket-подія →', await eventPromise);

  const inbox = await fetch(`${MAILPIT}/api/v1/messages?limit=5`).then((response) => response.json());
  const subject = `Замовлення №${order.id.slice(0, 8).toUpperCase()}`;
  const letter = inbox.messages.find((message) => message.Subject.startsWith(subject));

  if (!letter) {
    throw new Error(`Mailpit не отримав лист із темою «${subject}»`);
  }
  console.log(`Email у Mailpit → «${letter.Subject}» для ${letter.To[0].Address}`);

  socket.close();
  console.log('\nПеревірка успішна: REST + WebSocket + Email працюють узгоджено.');
}

main().catch((error) => {
  console.error('Перевірка не вдалася:', error.message);
  process.exitCode = 1;
});
