# Практична робота № 10

## Тема: Комунікація у реальному часі та система нотифікацій
## Варіант № 4 — «Ресторан та доставка їжі»

---

## Мета роботи

- Опанувати принципи організації двостороннього повнодуплексного зв'язку між клієнтом і сервером через WebSocket та Socket.IO у NestJS.
- Навчитися створювати WebSocket Gateway, обробляти хуки життєвого циклу підключень (`OnGatewayConnection`, `OnGatewayDisconnect`) і налаштовувати CORS.
- Опанувати широкомовлення (broadcasting) та ізольовані канали передачі даних — кімнати (Rooms).
- Створити клієнтський інтерфейс на HTML і JavaScript для перевірки взаємодії через Socket.IO та EventSource.
- Засвоїти протокол Server-Sent Events та потокову передачу даних на основі RxJS `Observable`.
- Навчитися інтегрувати поштовий сервіс через `nodemailer` і локальний SMTP-емулятор Mailpit та зв'язувати зміну етапу приготування замовлення з WebSocket- і email-сповіщенням.

## Технічне забезпечення

| Компонент | Версія / Опис |
| --- | --- |
| ОС | Arch Linux, ядро 7.3.5-arch1-1 |
| Середовище розробки | Neovim, браузер Chromium |
| Платформа виконання | Node.js 24.22.3, npm 12.2.3 |
| Фреймворк | NestJS 11.2.12 (`@nestjs/common`, `@nestjs/core`, `@nestjs/platform-express`) |
| WebSocket | `@nestjs/websockets` 11.2.12, `@nestjs/platform-socket.io` 11.2.12, Socket.IO 4.8.4 |
| Потокова передача | Server-Sent Events (`@Sse`), RxJS 7.8.2 |
| Пошта | Nodemailer 7.0.13, Mailpit 1.34.0 (SMTP 1025, Web UI 8025) |
| ORM та база даних | TypeORM 0.3.31, SQLite (`better-sqlite3` 12.11.1) |
| Мова | TypeScript 5.9.3 |
| Контейнеризація | Docker 29.10.0, Docker Compose V2 (опис Mailpit) |
| Термінал | bash |
| Система контролю версій | Git |

---

## Хід виконання роботи

### 1. Архітектура застосунку

Проєкт — бекенд ресторану з меню страв (`DishesModule`) і замовленнями доставки (`DeliveriesModule`). Сповіщення винесені в `NotificationsModule`: шлюз Socket.IO, SSE-контролер, поштовий сервіс і шаблон листа. Залежності спрямовані в один бік: `DeliveriesModule` імпортує `NotificationsModule`, тому бізнес-логіка замовлення не знає деталей транспорту — вона викликає один метод `publishDeliveryUpdate()`.

```
pr_10/
├── public/client.html          # тестовий клієнт: WebSocket, кімнати, SSE, зміна етапу
├── scripts/smoke-test.mjs      # наскрізна перевірка REST → WebSocket → Email
├── src/
│   ├── dishes/                 # меню страв
│   ├── deliveries/             # замовлення доставки та етапи приготування
│   ├── notifications/          # EventsGateway, MailService, SSE-контролер, шаблон листа
│   ├── config/                 # параметри TypeORM
│   ├── app.module.ts
│   └── main.ts
└── docker-compose.yml          # Mailpit: SMTP 1025, Web UI 8025
```

### 2. Рівень 1. WebSocket Gateway

Шлюз оголошується декоратором `@WebSocketGateway` з дозволеним CORS. Хуки життєвого циклу ведуть облік активних клієнтів — це значення потім віддається в SSE-потоці як системна метрика.

```typescript
@WebSocketGateway({ cors: { origin: '*' } })
export class EventsGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private activeClients = 0;

  handleConnection(client: Socket): void {
    this.activeClients += 1;
    this.logger.log(`Клієнт підключився: ${client.id} (активних: ${this.activeClients})`);
  }

  handleDisconnect(client: Socket): void {
    this.activeClients = Math.max(0, this.activeClients - 1);
    this.logger.log(`Клієнт відключився: ${client.id} (активних: ${this.activeClients})`);
  }
}
```

Обробник `ping` повертає `WsResponse`, тому відповідь іде окремою подією `pong` із таймстемпом. Обробник `broadcastNotification` перевіряє текст на порожнечу та транслює подію `globalAlert` усім сокетам:

```typescript
@SubscribeMessage('broadcastNotification')
handleBroadcast(@MessageBody() message: string): WsResponse<{ deliveredAt: string }> {
  if (typeof message !== 'string' || message.trim().length === 0) {
    throw new WsException('Текст сповіщення не може бути порожнім');
  }

  const deliveredAt = new Date().toISOString();
  this.server.emit('globalAlert', { message, deliveredAt });
  return { event: 'notificationSent', data: { deliveredAt } };
}
```

Клієнт `public/client.html` підключає бібліотеку, яку Socket.IO віддає самостійно (`/socket.io/socket.io.js`), тому окремий CDN не потрібен. Сторінка містить поле введення, кнопку надсилання та список подій; відкриття у двох вкладках демонструє широкомовлення.

### 3. Рівень 2. Кімнати та Server-Sent Events

Кімната формується з ідентифікатора замовлення: `delivery_<orderId>`. Ім'я кімнати перевіряється регулярним виразом, щоб клієнт не міг створити довільний канал або передати порожнє значення:

```typescript
const ROOM_ID_PATTERN = /^[a-zA-Z0-9_.:-]{1,64}$/;

@SubscribeMessage('joinRoom')
handleJoinRoom(
  @MessageBody('roomId') roomId: string,
  @ConnectedSocket() client: Socket,
): WsResponse<{ status: string; roomId: string }> {
  this.assertRoomId(roomId);
  void client.join(roomId);
  this.logger.log(`Клієнт ${client.id} приєднався до кімнати: ${roomId}`);
  return { event: 'joined', data: { status: 'success', roomId } };
}
```

Адресна відправка виконується методом `server.to(roomId).emit(...)`, тому подію отримують лише підписники конкретного замовлення:

```typescript
emitToRoom(roomId: string, event: string, payload: unknown): void {
  this.server.to(roomId).emit(event, payload);
  this.logger.log(`Сповіщення «${event}» надіслано в кімнату ${roomId}`);
}
```

SSE-ендпоінт побудований на RxJS: `interval(5000)` генерує подію кожні п'ять секунд, `map` формує об'єкт `MessageEvent` із часом сервера, аптаймом і кількістю активних підключень.

```typescript
@Sse('events/stream')
streamServerMetrics(): Observable<MessageEvent> {
  const startedAt = Date.now();

  return interval(5000).pipe(
    map(() => ({
      data: {
        serverTime: new Date().toISOString(),
        uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
        activeConnections: this.eventsGateway.getActiveClients(),
        status: 'online',
      },
    })),
  );
}
```

На клієнті потік читає вбудований `EventSource`, який самостійно перепідключається після обриву:

```javascript
const eventSource = new EventSource('/notifications/events/stream');
eventSource.onmessage = ({ data }) => appendEvent('sse-events', data, 'sse');
```

### 4. Рівень 3. Mailpit, Nodemailer та комплексний сценарій

Mailpit розгортається через Docker Compose: порт `1025` приймає SMTP-листи, порт `8025` віддає вебінтерфейс. Пастка перехоплює всю пошту, тому жоден лист не потрапляє реальному отримувачу.

```yaml
services:
  mailpit:
    image: axllent/mailpit:latest
    container_name: bistro_mailpit
    restart: unless-stopped
    ports:
      - "1025:1025" # SMTP-порт для nodemailer
      - "8025:8025" # Web UI для перегляду листів
```

`MailService` створює транспорт один раз у конструкторі та логує `messageId` кожного надісланого листа:

```typescript
this.transporter = nodemailer.createTransport({
  host: config.get<string>('SMTP_HOST') ?? 'localhost',
  port: Number(config.get<string>('SMTP_PORT') ?? 1025),
  ignoreTLS: true,
});

const info = await this.transporter.sendMail({ from: this.from, to, subject, html });
this.logger.log(`Лист успішно надіслано на ${to} (Message ID: ${info.messageId})`);
```

HTML-шаблон листа (`templates/delivery-status.template.ts`) містить логотип-заголовок, таблицю зі стравою, кур'єром і отримувачем, кнопку переходу та підпис. Підпис і текст етапу беруться зі словників `DELIVERY_STATUS_LABELS` і `STATUS_HINTS`, а всі підставлені значення проходять через `escapeHtml`, тому назва страви чи email не можуть зламати розмітку.

Комплексний сценарій запускається методом `PATCH /orders/:id/status`. Сервіс зберігає новий етап і одразу викликає фасад нотифікацій:

```typescript
async publishDeliveryUpdate(notice: DeliveryNotice): Promise<void> {
  this.events.emitToRoom(this.roomFor(notice.orderId), 'courierLocationUpdated', {
    orderId: notice.orderId,
    status: notice.status,
    courierName: notice.courierName,
    updatedAt: notice.updatedAt,
  });

  await this.mail.sendNotificationEmail(
    notice.customerEmail,
    `Замовлення №${orderNumber}: ${DELIVERY_STATUS_LABELS[notice.status]}`,
    buildDeliveryStatusEmail(notice),
  );
}
```

Етапи замовлення описані переліком `DeliveryStatus`: `PENDING`, `COOKING`, `READY`, `HANDED_TO_COURIER`, `DELIVERED`, `CANCELLED`. Поле `courierName` необов'язкове та зберігається в замовленні, тому лист і подія містять ім'я кур'єра, коли його призначено.

### 5. Результати запуску

```bash
npm install
docker compose up -d          # Mailpit: SMTP 1025, Web UI http://localhost:8025
npm run start:dev             # застосунок: http://localhost:3000
```

Перевірка виконувалась скриптом `npm run smoke`, який створює страву й замовлення, підписується на кімнату, змінює етап на `HANDED_TO_COURIER` і звіряє отриманий лист у Mailpit. Фактичний вивід:

```
Створено замовлення 26c92b90-637b-4a1c-aa90-9b131ad01a22 (PENDING)
joinRoom → {
  status: 'success',
  roomId: 'delivery_26c92b90-637b-4a1c-aa90-9b131ad01a22'
}
PATCH → {
  success: true,
  message: 'Статус замовлення 26c92b90-… змінено на HANDED_TO_COURIER; подію надіслано в кімнату delivery_26c92b90-…, лист — на client@example.com'
}
WebSocket-подія → {
  orderId: '26c92b90-…',
  status: 'HANDED_TO_COURIER',
  courierName: 'Олег',
  updatedAt: '2026-11-28T21:13:18.000Z'
}
Email у Mailpit → «Замовлення №26C92B90: Передано кур’єру» для client@example.com

Перевірка успішна: REST + WebSocket + Email працюють узгоджено.
```

Логи сервера підтверджують життєвий цикл сокета та адресну доставку:

```
[EventsGateway] Клієнт підключився: J-COyydDxAaebR8dAAAB (активних: 2)
[EventsGateway] Клієнт J-COyydDxAaebR8dAAAB приєднався до кімнати: delivery_26c92b90-…
[EventsGateway] Сповіщення «courierLocationUpdated» надіслано в кімнату delivery_26c92b90-…
[MailService] Лист успішно надіслано на client@example.com (Message ID: <22fa9a5f-…@bistro.local>)
```

SSE-потік повертає подію кожні п'ять секунд:

```
data: {"serverTime":"2026-11-28T21:11:42.308Z","uptimeSeconds":5,"activeConnections":1,"status":"online"}
```

### 6. Скриншоти

Клієнт `client.html`: підключення встановлено, кімната `delivery_<id>` приєднана, широкомовлення доставлено, етап замовлення оновлено до `DELIVERED` із кур'єром, SSE-тік отримано.

![Клієнт реального часу](docs/screenshots/realtime-client.png)

Mailpit: листи з етапами «Передано кур'єру» і «Доставлено».

![Вхідні Mailpit](docs/screenshots/mailpit-inbox.png)

Заголовки та HTML-версія листа у Mailpit:

![Лист у Mailpit](docs/screenshots/mailpit-letter.png)

HTML-шаблон листа, відтворений із вмісту, який отримав Mailpit:

![HTML-шаблон листа](docs/screenshots/email-template.png)

### 7. Обмеження

- Docker-демон у середовищі виконання не запущений (немає прав root), тому Mailpit запускався як нативний бінарний файл `mailpit v1.34.0` з тими самими портами `1025`/`8025`. Файл `docker-compose.yml` відповідає вимогам роботи та перевірений статично.
- Як СКБД використано SQLite: для навчального сценарію цього достатньо, а TypeORM дозволяє замінити драйвер на PostgreSQL зміною конфігурації.
- Email-адреса отримувача береться з тіла запиту `POST /orders`; реальна пошта не надсилається, усі листи перехоплює Mailpit.

---

## Висновки

- Реалізовано WebSocket Gateway на Socket.IO з обробкою підключень і відключень, подіями `ping`/`pong`, широкомовленням `globalAlert` та адресними кімнатами `delivery_<id>`.
- Створено тестовий клієнт `client.html`, який демонструє двосторонній обмін, роботу кімнат, SSE-потік і зміну етапу приготування без перезавантаження сторінки.
- Реалізовано SSE-ендпоінт `/notifications/events/stream` на RxJS `interval()`/`map()`, який щоп'ять секунд віддає метрики сервера.
- Інтегровано Nodemailer і Mailpit: зміна етапу надсилає HTML-лист із назвою страви, іменем кур'єра та часом оновлення.
- Побудовано наскрізний бізнес-сценарій `PATCH /orders/:id/status`, який синхронно оновлює стан, публікує подію `courierLocationUpdated` у кімнату та надсилає лист, що підтверджено скриптом `smoke-test.mjs`.

---

# Лістинг

Повний вихідний код проєкту. Службові файли (`node_modules`, `dist`, `data`) не наводяться.


## package.json

```json
{
  "name": "bistro-delivery",
  "version": "1.0.0",
  "description": "Практична робота №10 — WebSocket, SSE та email-нотифікації онлайн-магазину електроніки",
  "private": true,
  "license": "MIT",
  "scripts": {
    "build": "tsc -p tsconfig.build.json",
    "start": "npm run build && node dist/main",
    "start:dev": "ts-node src/main.ts",
    "start:prod": "node dist/main",
    "smoke": "node scripts/smoke-test.mjs"
  },
  "dependencies": {
    "@nestjs/common": "^11.2.12",
    "@nestjs/config": "^4.0.2",
    "@nestjs/core": "^11.2.12",
    "@nestjs/platform-express": "^11.2.12",
    "@nestjs/platform-socket.io": "^11.2.12",
    "@nestjs/typeorm": "^11.0.3",
    "@nestjs/websockets": "^11.2.12",
    "better-sqlite3": "^12.11.1",
    "class-transformer": "^0.5.1",
    "class-validator": "^0.15.1",
    "nodemailer": "^7.0.9",
    "reflect-metadata": "^0.2.2",
    "rxjs": "^7.8.2",
    "socket.io": "^4.8.1",
    "typeorm": "^0.3.31"
  },
  "devDependencies": {
    "@types/express": "^5.0.6",
    "@types/node": "^26.6.11",
    "@types/nodemailer": "^7.0.4",
    "socket.io-client": "^4.8.1",
    "ts-node": "^10.9.2",
    "typescript": "^5.9.3"
  },
  "allowScripts": {
    "better-sqlite3@12.11.1": true,
    "@scarf/scarf": false
  }
}
```

## tsconfig.json

```json
{
  "compilerOptions": {
    "module": "commonjs",
    "declaration": true,
    "removeComments": true,
    "emitDecoratorMetadata": true,
    "experimentalDecorators": true,
    "allowSyntheticDefaultImports": true,
    "esModuleInterop": true,
    "target": "ES2023",
    "sourceMap": true,
    "outDir": "./dist",
    "incremental": true,
    "skipLibCheck": true,
    "strict": true,
    "strictNullChecks": true,
    "strictPropertyInitialization": false,
    "noImplicitAny": true,
    "forceConsistentCasingInFileNames": true,
    "noFallthroughCasesInSwitch": true
  }
}
```

## tsconfig.build.json

```json
{
  "extends": "./tsconfig.json",
  "exclude": ["node_modules", "dist", "**/*spec.ts"]
}
```

## .env.example

```bash
PORT=3000
DB_PATH=data/store.sqlite
SMTP_HOST=localhost
SMTP_PORT=1025
MAIL_FROM="Bistro" <no-reply@bistro.local>
```

## .gitignore

```text
node_modules/
dist/
coverage/
data/
.env
*.log
.DS_Store
```

## docker-compose.yml

```yaml
services:
  mailpit:
    image: axllent/mailpit:latest
    container_name: bistro_mailpit
    restart: unless-stopped
    ports:
      - "1025:1025" # SMTP-порт для nodemailer
      - "8025:8025" # Web UI для перегляду листів
```

## src/main.ts

```typescript
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { join } from 'node:path';
import { AppModule } from './app.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  app.enableCors({ origin: '*' });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );
  app.useStaticAssets(join(process.cwd(), 'public'));

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);
  console.log(`Bistro запущено на http://localhost:${port}`);
  console.log(`Тестовий клієнт: http://localhost:${port}/client.html`);
}

void bootstrap();
```

## src/app.module.ts

```typescript
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { buildDatabaseOptions } from './config/database.config';
import { DeliveriesModule } from './deliveries/deliveries.module';
import { DishesModule } from './dishes/dishes.module';
import { NotificationsModule } from './notifications/notifications.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({ useFactory: buildDatabaseOptions }),
    DishesModule,
    NotificationsModule,
    DeliveriesModule,
  ],
})
export class AppModule {}
```

## src/config/database.config.ts

```typescript
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { Dish } from '../dishes/entities/dish.entity';
import { DeliveryOrder } from '../deliveries/entities/delivery-order.entity';

export function buildDatabaseOptions(): TypeOrmModuleOptions {
  const database = process.env.DB_PATH ?? 'data/store.sqlite';
  if (database !== ':memory:') {
    mkdirSync(dirname(database), { recursive: true });
  }

  return {
    type: 'better-sqlite3',
    database,
    entities: [Dish, DeliveryOrder],
    synchronize: true,
  };
}
```

## src/dishes/dishes.module.ts

```typescript
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DishesController } from './dishes.controller';
import { DishesService } from './dishes.service';
import { Dish } from './entities/dish.entity';

@Module({
  imports: [TypeOrmModule.forFeature([Dish])],
  controllers: [DishesController],
  providers: [DishesService],
  exports: [DishesService],
})
export class DishesModule {}
```

## src/dishes/dishes.controller.ts

```typescript
import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CreateDishDto } from './dto/create-dish.dto';
import { DishesService } from './dishes.service';
import { Dish } from './entities/dish.entity';

@Controller('dishes')
export class DishesController {
  constructor(private readonly dishesService: DishesService) {}

  @Get()
  findAll(): Promise<Dish[]> {
    return this.dishesService.findAll();
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<Dish> {
    return this.dishesService.findOne(id);
  }

  @Post()
  create(@Body() dto: CreateDishDto): Promise<Dish> {
    return this.dishesService.create(dto);
  }
}
```

## src/dishes/dishes.service.ts

```typescript
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CreateDishDto } from './dto/create-dish.dto';
import { Dish } from './entities/dish.entity';

@Injectable()
export class DishesService {
  constructor(
    @InjectRepository(Dish)
    private readonly dishes: Repository<Dish>,
  ) {}

  create(dto: CreateDishDto): Promise<Dish> {
    return this.dishes.save(this.dishes.create(dto));
  }

  findAll(): Promise<Dish[]> {
    return this.dishes.find({ order: { name: 'ASC' } });
  }

  async findOne(id: string): Promise<Dish> {
    const dish = await this.dishes.findOneBy({ id });
    if (!dish) {
      throw new NotFoundException(`Страву з ідентифікатором ${id} не знайдено`);
    }
    return dish;
  }
}
```

## src/dishes/dto/create-dish.dto.ts

```typescript
import {
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateDishDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  cuisine: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  price: number;

  @IsInt()
  @Min(1)
  @Max(2000)
  calories: number;

  @IsInt()
  @Min(1)
  @Max(5000)
  weightGrams: number;
}
```

## src/dishes/entities/dish.entity.ts

```typescript
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('dishes')
export class Dish {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 120 })
  name: string;

  @Column({ length: 60 })
  cuisine: string;

  @Column({ type: 'float' })
  price: number;

  @Column({ type: 'integer' })
  calories: number;

  @Column({ type: 'integer' })
  weightGrams: number;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
```

## src/deliveries/delivery-status.enum.ts

```typescript
export enum DeliveryStatus {
  PENDING = 'PENDING',
  COOKING = 'COOKING',
  READY = 'READY',
  HANDED_TO_COURIER = 'HANDED_TO_COURIER',
  DELIVERED = 'DELIVERED',
  CANCELLED = 'CANCELLED',
}
```

## src/deliveries/deliveries.module.ts

```typescript
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DishesModule } from '../dishes/dishes.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { DeliveriesController } from './deliveries.controller';
import { DeliveriesService } from './deliveries.service';
import { DeliveryOrder } from './entities/delivery-order.entity';

@Module({
  imports: [TypeOrmModule.forFeature([DeliveryOrder]), DishesModule, NotificationsModule],
  controllers: [DeliveriesController],
  providers: [DeliveriesService],
})
export class DeliveriesModule {}
```

## src/deliveries/deliveries.controller.ts

```typescript
import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { DeliveriesService } from './deliveries.service';
import { CreateDeliveryDto } from './dto/create-delivery.dto';
import { UpdateDeliveryStatusDto } from './dto/update-delivery-status.dto';
import { DeliveryOrder } from './entities/delivery-order.entity';

@Controller('orders')
export class DeliveriesController {
  constructor(private readonly deliveriesService: DeliveriesService) {}

  @Post()
  create(@Body() dto: CreateDeliveryDto): Promise<DeliveryOrder> {
    return this.deliveriesService.create(dto);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<DeliveryOrder> {
    return this.deliveriesService.findOne(id);
  }

  @Patch(':id/status')
  updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDeliveryStatusDto,
  ): Promise<{ success: boolean; message: string }> {
    return this.deliveriesService.updateStatus(id, dto);
  }
}
```

## src/deliveries/deliveries.service.ts

```typescript
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DishesService } from '../dishes/dishes.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateDeliveryDto } from './dto/create-delivery.dto';
import { UpdateDeliveryStatusDto } from './dto/update-delivery-status.dto';
import { DeliveryStatus } from './delivery-status.enum';
import { DeliveryOrder } from './entities/delivery-order.entity';

@Injectable()
export class DeliveriesService {
  constructor(
    @InjectRepository(DeliveryOrder)
    private readonly deliveries: Repository<DeliveryOrder>,
    private readonly dishes: DishesService,
    private readonly notifications: NotificationsService,
  ) {}

  async create(dto: CreateDeliveryDto): Promise<DeliveryOrder> {
    const dish = await this.dishes.findOne(dto.dishId);
    return this.deliveries.save(
      this.deliveries.create({
        dishId: dish.id,
        dishName: dish.name,
        customerEmail: dto.customerEmail,
        status: DeliveryStatus.PENDING,
      }),
    );
  }

  async findOne(id: string): Promise<DeliveryOrder> {
    const order = await this.deliveries.findOneBy({ id });
    if (!order) {
      throw new NotFoundException(`Замовлення з ідентифікатором ${id} не знайдено`);
    }
    return order;
  }

  async updateStatus(
    id: string,
    dto: UpdateDeliveryStatusDto,
  ): Promise<{ success: boolean; message: string }> {
    const order = await this.findOne(id);
    order.status = dto.status;
    if (dto.courierName) {
      order.courierName = dto.courierName;
    }
    const saved = await this.deliveries.save(order);

    await this.notifications.publishDeliveryUpdate({
      orderId: saved.id,
      dishName: saved.dishName,
      customerEmail: saved.customerEmail,
      status: saved.status,
      courierName: saved.courierName,
      updatedAt: saved.updatedAt.toISOString(),
    });

    return {
      success: true,
      message: `Статус замовлення ${saved.id} змінено на ${saved.status}; подію надіслано в кімнату delivery_${saved.id}, лист — на ${saved.customerEmail}`,
    };
  }
}
```

## src/deliveries/dto/create-delivery.dto.ts

```typescript
import { IsEmail, IsUUID } from 'class-validator';

export class CreateDeliveryDto {
  @IsUUID()
  dishId: string;

  @IsEmail()
  customerEmail: string;
}
```

## src/deliveries/dto/update-delivery-status.dto.ts

```typescript
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { DeliveryStatus } from '../delivery-status.enum';

export class UpdateDeliveryStatusDto {
  @IsEnum(DeliveryStatus)
  status: DeliveryStatus;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  courierName?: string;
}
```

## src/deliveries/entities/delivery-order.entity.ts

```typescript
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { DeliveryStatus } from '../delivery-status.enum';

@Entity('deliveries')
export class DeliveryOrder {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  dishId: string;

  @Column({ length: 120 })
  dishName: string;

  @Column({ length: 160 })
  customerEmail: string;

  @Column({ type: 'text', default: DeliveryStatus.PENDING })
  status: DeliveryStatus;

  @Column({ type: 'varchar', length: 80, nullable: true })
  courierName: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
```

## src/notifications/notifications.module.ts

```typescript
import { Module } from '@nestjs/common';
import { EventsGateway } from './events.gateway';
import { MailService } from './mail.service';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

@Module({
  controllers: [NotificationsController],
  providers: [EventsGateway, MailService, NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
```

## src/notifications/notifications.controller.ts

```typescript
import { Controller, MessageEvent, Sse } from '@nestjs/common';
import { interval, map, Observable } from 'rxjs';
import { EventsGateway } from './events.gateway';

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly eventsGateway: EventsGateway) {}

  @Sse('events/stream')
  streamServerMetrics(): Observable<MessageEvent> {
    const startedAt = Date.now();

    return interval(5000).pipe(
      map(() => ({
        data: {
          serverTime: new Date().toISOString(),
          uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
          activeConnections: this.eventsGateway.getActiveClients(),
          status: 'online',
        },
      })),
    );
  }
}
```

## src/notifications/notifications.service.ts

```typescript
import { Injectable } from '@nestjs/common';
import { DeliveryStatus } from '../deliveries/delivery-status.enum';
import { EventsGateway } from './events.gateway';
import { MailService } from './mail.service';
import {
  buildDeliveryStatusEmail,
  DELIVERY_STATUS_LABELS,
} from './templates/delivery-status.template';

export interface DeliveryNotice {
  orderId: string;
  dishName: string;
  customerEmail: string;
  status: DeliveryStatus;
  courierName: string | null;
  updatedAt: string;
}

@Injectable()
export class NotificationsService {
  constructor(
    private readonly events: EventsGateway,
    private readonly mail: MailService,
  ) {}

  roomFor(orderId: string): string {
    return `delivery_${orderId}`;
  }

  async publishDeliveryUpdate(notice: DeliveryNotice): Promise<void> {
    this.events.emitToRoom(this.roomFor(notice.orderId), 'courierLocationUpdated', {
      orderId: notice.orderId,
      status: notice.status,
      courierName: notice.courierName,
      updatedAt: notice.updatedAt,
    });

    const orderNumber = notice.orderId.slice(0, 8).toUpperCase();
    await this.mail.sendNotificationEmail(
      notice.customerEmail,
      `Замовлення №${orderNumber}: ${DELIVERY_STATUS_LABELS[notice.status]}`,
      buildDeliveryStatusEmail(notice),
    );
  }
}
```

## src/notifications/events.gateway.ts

```typescript
import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  WsException,
  WsResponse,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';

const ROOM_ID_PATTERN = /^[a-zA-Z0-9_.:-]{1,64}$/;

@WebSocketGateway({ cors: { origin: '*' } })
export class EventsGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(EventsGateway.name);
  private activeClients = 0;

  handleConnection(client: Socket): void {
    this.activeClients += 1;
    this.logger.log(`Клієнт підключився: ${client.id} (активних: ${this.activeClients})`);
  }

  handleDisconnect(client: Socket): void {
    this.activeClients = Math.max(0, this.activeClients - 1);
    this.logger.log(`Клієнт відключився: ${client.id} (активних: ${this.activeClients})`);
  }

  getActiveClients(): number {
    return this.activeClients;
  }

  @SubscribeMessage('ping')
  handlePing(@MessageBody() payload: unknown): WsResponse<{
    timestamp: string;
    echo: unknown;
  }> {
    return {
      event: 'pong',
      data: { timestamp: new Date().toISOString(), echo: payload ?? null },
    };
  }

  @SubscribeMessage('broadcastNotification')
  handleBroadcast(@MessageBody() message: string): WsResponse<{ deliveredAt: string }> {
    if (typeof message !== 'string' || message.trim().length === 0) {
      throw new WsException('Текст сповіщення не може бути порожнім');
    }

    const deliveredAt = new Date().toISOString();
    this.server.emit('globalAlert', { message, deliveredAt });
    return { event: 'notificationSent', data: { deliveredAt } };
  }

  @SubscribeMessage('joinRoom')
  handleJoinRoom(
    @MessageBody('roomId') roomId: string,
    @ConnectedSocket() client: Socket,
  ): WsResponse<{ status: string; roomId: string }> {
    this.assertRoomId(roomId);
    void client.join(roomId);
    this.logger.log(`Клієнт ${client.id} приєднався до кімнати: ${roomId}`);
    return { event: 'joined', data: { status: 'success', roomId } };
  }

  @SubscribeMessage('leaveRoom')
  handleLeaveRoom(
    @MessageBody('roomId') roomId: string,
    @ConnectedSocket() client: Socket,
  ): WsResponse<{ status: string; roomId: string }> {
    this.assertRoomId(roomId);
    void client.leave(roomId);
    this.logger.log(`Клієнт ${client.id} вийшов з кімнати: ${roomId}`);
    return { event: 'left', data: { status: 'success', roomId } };
  }

  emitToRoom(roomId: string, event: string, payload: unknown): void {
    this.server.to(roomId).emit(event, payload);
    this.logger.log(`Сповіщення «${event}» надіслано в кімнату ${roomId}`);
  }

  private assertRoomId(roomId: string): void {
    if (typeof roomId !== 'string' || !ROOM_ID_PATTERN.test(roomId)) {
      throw new WsException('Некоректний ідентифікатор кімнати');
    }
  }
}
```

## src/notifications/mail.service.ts

```typescript
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { Transporter } from 'nodemailer';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: Transporter;
  private readonly from: string;

  constructor(config: ConfigService) {
    this.transporter = nodemailer.createTransport({
      host: config.get<string>('SMTP_HOST') ?? 'localhost',
      port: Number(config.get<string>('SMTP_PORT') ?? 1025),
      ignoreTLS: true,
    });
    this.from = config.get<string>('MAIL_FROM') ?? '"Bistro" <no-reply@bistro.local>';
  }

  async sendNotificationEmail(to: string, subject: string, html: string): Promise<string> {
    const info = await this.transporter.sendMail({
      from: this.from,
      to,
      subject,
      html,
    });

    this.logger.log(`Лист успішно надіслано на ${to} (Message ID: ${info.messageId})`);
    return info.messageId;
  }
}
```

## src/notifications/templates/delivery-status.template.ts

```typescript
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
```

## public/client.html

```html
<!DOCTYPE html>
<html lang="uk">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Bistro — панель доставки</title>
    <script src="/socket.io/socket.io.js"></script>
    <style>
      :root {
        color-scheme: dark;
        --bg: #14100c;
        --panel: #1d1712;
        --panel-soft: #26201a;
        --border: #362c23;
        --text: #f4ece4;
        --muted: #b3a294;
        --accent: #ea580c;
        --success: #3ecf8e;
        --danger: #ff6b6b;
      }

      * { box-sizing: border-box; }

      body {
        margin: 0;
        min-height: 100vh;
        background: radial-gradient(circle at 12% -10%, #3a2113, transparent 55%), var(--bg);
        color: var(--text);
        font-family: 'Segoe UI', system-ui, sans-serif;
        padding: 28px;
      }

      header { max-width: 1180px; margin: 0 auto 22px; display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
      h1 { margin: 0; font-size: 24px; letter-spacing: 0.2px; }
      .subtitle { margin: 4px 0 0; color: var(--muted); font-size: 14px; }

      .badge { padding: 7px 14px; border-radius: 999px; font-size: 13px; font-weight: 600; border: 1px solid var(--border); background: var(--panel); color: var(--muted); }
      .badge.online { color: var(--success); border-color: rgba(62, 207, 142, 0.35); background: rgba(62, 207, 142, 0.08); }
      .badge.offline { color: var(--danger); border-color: rgba(255, 107, 107, 0.35); background: rgba(255, 107, 107, 0.08); }

      main { max-width: 1180px; margin: 0 auto; display: grid; grid-template-columns: repeat(auto-fit, minmax(330px, 1fr)); gap: 18px; }

      section { background: var(--panel); border: 1px solid var(--border); border-radius: 16px; padding: 20px; }
      section h2 { margin: 0 0 4px; font-size: 16px; }
      section p.hint { margin: 0 0 16px; color: var(--muted); font-size: 13px; line-height: 1.5; }

      .field { display: flex; gap: 8px; margin-bottom: 10px; flex-wrap: wrap; }
      .field > input, .field > select { flex: 1 1 140px; min-width: 0; }
      input, select {
        background: var(--panel-soft); border: 1px solid var(--border); color: var(--text);
        border-radius: 10px; padding: 10px 12px; font-size: 14px; outline: none;
      }
      input:focus, select:focus { border-color: var(--accent); }

      button {
        background: var(--accent); color: #fff; border: 0; border-radius: 10px;
        padding: 10px 16px; font-size: 14px; font-weight: 600; cursor: pointer; transition: filter 0.15s;
      }
      button:hover { filter: brightness(1.1); }
      button.ghost { background: transparent; border: 1px solid var(--border); color: var(--text); font-weight: 500; }
      button.ghost:hover { border-color: var(--accent); color: var(--accent); }

      ul.events { list-style: none; margin: 14px 0 0; padding: 0; max-height: 260px; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; }
      ul.events li { background: var(--panel-soft); border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px; font-size: 13px; line-height: 1.5; }
      ul.events li time { display: block; color: var(--muted); font-size: 11px; margin-bottom: 3px; }
      ul.events li.room { border-left: 3px solid var(--success); }
      ul.events li.error { border-left: 3px solid var(--danger); }
      ul.events li.sse { border-left: 3px solid #b388ff; }

      .empty { color: var(--muted); font-size: 13px; margin-top: 12px; }
      pre { white-space: pre-wrap; word-break: break-word; }
    </style>
  </head>
  <body>
    <header>
      <div>
        <h1>Bistro — панель доставки</h1>
        <p class="subtitle">Практична робота №10: WebSocket, кімнати, SSE та email-нотифікації</p>
      </div>
      <span id="connection" class="badge offline">Не підключено</span>
    </header>

    <main>
      <section>
        <h2>Глобальне широкомовлення</h2>
        <p class="hint">Подія <code>broadcastNotification</code> транслюється всім активним сокетам через <code>server.emit('globalAlert')</code>. Відкрийте сторінку у двох вкладках.</p>
        <div class="field">
          <input id="broadcast-text" type="text" placeholder="Текст сповіщення" value="Кухня відкрита: сьогодні нова паста Карбонара" />
          <button id="broadcast-send">Надіслати</button>
        </div>
        <div class="field">
          <button class="ghost" id="ping">Перевірити ping</button>
        </div>
        <ul class="events" id="broadcast-events"></ul>
      </section>

      <section>
        <h2>Кімната доставки</h2>
        <p class="hint">Підписка на кімнату <code>delivery_&lt;orderId&gt;</code>. Події надходять лише учасникам цієї кімнати.</p>
        <div class="field">
          <input id="room-id" type="text" placeholder="delivery_101" value="delivery_101" />
          <button id="room-join">Приєднатися</button>
          <button class="ghost" id="room-leave">Вийти</button>
        </div>
        <ul class="events" id="room-events"></ul>
      </section>

      <section>
        <h2>Етап приготування замовлення</h2>
        <p class="hint"><code>PATCH /orders/:id/status</code> оновлює етап, надсилає подію <code>courierLocationUpdated</code> у кімнату та HTML-лист через Mailpit (<code>http://localhost:8025</code>).</p>
        <div class="field">
          <input id="order-id" type="text" placeholder="UUID замовлення" />
          <input id="courier-name" type="text" placeholder="Кур’єр (необов’язково)" value="Олег" />
        </div>
        <div class="field">
          <select id="order-status">
            <option value="COOKING">COOKING — готується</option>
            <option value="READY">READY — готово до видачі</option>
            <option value="HANDED_TO_COURIER" selected>HANDED_TO_COURIER — передано кур’єру</option>
            <option value="DELIVERED">DELIVERED — доставлено</option>
            <option value="CANCELLED">CANCELLED — скасовано</option>
          </select>
          <button id="order-update">Оновити етап</button>
        </div>
        <pre id="order-result" class="empty">Тут з’явиться відповідь сервера.</pre>
      </section>

      <section>
        <h2>Потік Server-Sent Events</h2>
        <p class="hint">Ендпоінт <code>/notifications/events/stream</code> щоразу за 5 секунд повертає системні метрики сервера.</p>
        <div class="field">
          <button id="sse-start">Підключитися до потоку</button>
          <button class="ghost" id="sse-stop">Відключитися</button>
        </div>
        <ul class="events" id="sse-events"></ul>
      </section>
    </main>

    <script>
      const socket = io({ transports: ['websocket'] });
      const connectionBadge = document.getElementById('connection');

      const appendEvent = (listId, text, kind = '') => {
        const list = document.getElementById(listId);
        const item = document.createElement('li');
        item.className = `event-item ${kind}`.trim();

        const time = document.createElement('time');
        time.textContent = new Date().toLocaleTimeString('uk-UA');

        const body = document.createElement('span');
        body.textContent = text;

        item.append(time, body);
        list.prepend(item);

        while (list.children.length > 30) {
          list.lastElementChild.remove();
        }
      };

      socket.on('connect', () => {
        connectionBadge.textContent = `Підключено: ${socket.id}`;
        connectionBadge.className = 'badge online';
        appendEvent('broadcast-events', 'З’єднання встановлено');
      });

      socket.on('disconnect', () => {
        connectionBadge.textContent = 'З’єднання втрачено';
        connectionBadge.className = 'badge offline';
        appendEvent('broadcast-events', 'Сервер закрив з’єднання', 'error');
      });

      socket.on('pong', ({ timestamp, echo }) => {
        appendEvent('broadcast-events', `pong ${timestamp} (echo: ${JSON.stringify(echo)})`);
      });

      socket.on('globalAlert', ({ message, deliveredAt }) => {
        appendEvent('broadcast-events', `${message} — ${deliveredAt}`, 'room');
      });

      socket.on('joined', ({ roomId }) => {
        appendEvent('room-events', `Приєднано до кімнати ${roomId}`, 'room');
      });

      socket.on('left', ({ roomId }) => {
        appendEvent('room-events', `Вихід із кімнати ${roomId}`);
      });

      socket.on('courierLocationUpdated', ({ orderId, status, courierName, updatedAt }) => {
        const courier = courierName ? `, кур’єр: ${courierName}` : '';
        appendEvent('room-events', `Замовлення ${orderId}: етап ${status}${courier} (${updatedAt})`, 'room');
      });

      socket.on('exception', (error) => {
        appendEvent('room-events', `Помилка: ${error.message}`, 'error');
      });

      document.getElementById('broadcast-send').addEventListener('click', () => {
        const input = document.getElementById('broadcast-text');
        socket.emit('broadcastNotification', input.value.trim());
      });

      document.getElementById('ping').addEventListener('click', () => {
        socket.emit('ping', { from: socket.id, at: new Date().toISOString() });
      });

      document.getElementById('room-join').addEventListener('click', () => {
        const roomId = document.getElementById('room-id').value.trim();
        socket.emit('joinRoom', { roomId });
      });

      document.getElementById('room-leave').addEventListener('click', () => {
        const roomId = document.getElementById('room-id').value.trim();
        socket.emit('leaveRoom', { roomId });
      });

      document.getElementById('order-update').addEventListener('click', async () => {
        const orderId = document.getElementById('order-id').value.trim();
        const status = document.getElementById('order-status').value;
        const courierName = document.getElementById('courier-name').value.trim();
        const output = document.getElementById('order-result');

        try {
          const response = await fetch(`/orders/${orderId}/status`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status, courierName: courierName || undefined }),
          });
          const payload = await response.json();
          output.textContent = `${response.status} ${response.statusText}\n${JSON.stringify(payload, null, 2)}`;
        } catch (error) {
          output.textContent = `Помилка запиту: ${error.message}`;
        }
      });

      let eventSource = null;

      document.getElementById('sse-start').addEventListener('click', () => {
        if (eventSource) {
          return;
        }

        eventSource = new EventSource('/notifications/events/stream');
        eventSource.onmessage = ({ data }) => {
          appendEvent('sse-events', data, 'sse');
        };
        eventSource.onerror = () => {
          appendEvent('sse-events', 'Помилка SSE-потоку, браузер перепідключиться автоматично', 'error');
        };
        appendEvent('sse-events', 'EventSource підключено до /notifications/events/stream');
      });

      document.getElementById('sse-stop').addEventListener('click', () => {
        if (!eventSource) {
          return;
        }
        eventSource.close();
        eventSource = null;
        appendEvent('sse-events', 'EventSource відключено');
      });
    </script>
  </body>
</html>
```

## scripts/smoke-test.mjs

```javascript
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
```
