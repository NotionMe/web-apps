# Практична робота № 11

## Тема: Автоматизоване тестування та документування API
## Варіант № 4 — «Ресторан та доставка їжі»

---

## Мета роботи

- Опанувати методологію автоматизованого тестування серверних застосунків на базі NestJS і тестового середовища Jest.
- Навчитися проєктувати ізольовані модульні тести сервісів і контролерів із мокуванням залежностей (`jest.fn()`, `Test.createTestingModule()`).
- Опанувати створення наскрізних тестів (E2E) з емуляцією HTTP-запитів через `supertest` та перевіркою валідаційного конвеєра.
- Навчитися збирати метрики покриття коду та аналізувати консольний і HTML-звіт `jest --coverage`.
- Засвоїти специфікацію OpenAPI 3.0 і налаштувати автоматичну генерацію інтерактивної документації через `@nestjs/swagger`.
- Навчитися документувати DTO та маршрути контролерів, а також тестувати захищені маршрути (Bearer JWT) безпосередньо у Swagger UI.

## Технічне забезпечення

| Компонент | Версія / Опис |
| --- | --- |
| ОС | Arch Linux, ядро 7.3.5-arch1-1 |
| Середовище розробки | Neovim, REST Client |
| Платформа виконання | Node.js 24.22.3, npm 12.2.3 |
| Фреймворк | NestJS 11.2.12 (`@nestjs/common`, `@nestjs/core`, `@nestjs/platform-express`) |
| Мова | TypeScript 5.9.3 |
| ORM та база даних | TypeORM 0.3.31, SQLite (`better-sqlite3` 12.11.1) |
| Тестовий фреймворк | Jest 30.5.2, ts-jest 29.4.15, Supertest 7.3.2 |
| Документування | `@nestjs/swagger` 11.4.8, `swagger-ui-express` 5.0.1 |
| Авторизація | `@nestjs/jwt` 11.0.2, власний `JwtAuthGuard` |
| Контейнеризація | Docker 29.10.0, багатоетапний `Dockerfile` |
| Термінал | bash |
| Система контролю версій | Git |

---

## Хід виконання роботи

### 1. Структура проєкту

Застосунок — REST API ресторану з меню страв. Код розділено на модулі за відповідальністю: `dishes` (CRUD меню), `auth` (видача та перевірка JWT), `config` (параметри TypeORM). Сутність варіанта — `Dish` з полями `name`, `cuisine`, `price`, `calories`, `weightGrams`; граничні випадки для тестування — некоректна калорійність і від'ємна вага страви.

```
pr_11/
├── src/
│   ├── auth/            # авторизація адміністратора, JWT-гард
│   ├── config/          # фабрика параметрів TypeORM
│   ├── dishes/          # сутність, DTO, сервіс, контролер і тести
│   ├── app.module.ts
│   └── main.ts          # точка входу + конфігурація Swagger
├── test/                # наскрізні тести та їхній конфіг Jest
├── Dockerfile
└── package.json
```

### 2. Рівень 1. Модульне тестування сервісу

`DishesService` залежить лише від репозиторію TypeORM, тому в тесті реальний репозиторій підміняється об'єктом-замником. Токен провайдера отримуємо через `getRepositoryToken(Dish)`, а сам замник надаємо як `useValue`.

```typescript
const module: TestingModule = await Test.createTestingModule({
  providers: [
    DishesService,
    { provide: getRepositoryToken(Dish), useValue: repository },
  ],
}).compile();

service = module.get<DishesService>(DishesService);
```

Кожен метод замника — це `jest.fn()`, тому після виклику перевіряється не лише результат, а й факт та аргументи звернення до бази. Тест успішного створення страви:

```typescript
it('повинен успішно створити нову страву', async () => {
  repository.save.mockResolvedValue(dish);

  await expect(service.create(dto)).resolves.toEqual(dish);
  expect(repository.create).toHaveBeenCalledWith(dto);
  expect(repository.save).toHaveBeenCalledTimes(1);
});
```

Негативний сценарій пошуку перевіряє, що сервіс не повертає `null`, а кидає `NotFoundException`:

```typescript
it('повинен викидати NotFoundException, якщо страву не знайдено', async () => {
  repository.findOneBy.mockResolvedValue(null);

  await expect(service.findOne('невідомий-id')).rejects.toThrow(NotFoundException);
});
```

Сервіс покритий тестами для `create`, `findOne` (обидва сценарії), `findAll`, `update` (включно з відсутнім записом) та `remove`. Окремо перевіряється, що для відсутнього ID `save`/`remove` не викликаються — це захищає від «тихого» запису в базу.

### 3. Рівень 2. Модульне тестування контролера

Контролер тестується з підставним сервісом: перевіряється лише маршрутизація викликів. Оскільки контролер захищений `@UseGuards(JwtAuthGuard)`, тестовий модуль має надати залежність гарда — `JwtService`:

```typescript
const module: TestingModule = await Test.createTestingModule({
  controllers: [DishesController],
  providers: [
    { provide: DishesService, useValue: service },
    { provide: JwtService, useValue: { verify: jest.fn() } },
  ],
}).compile();
```

Тести фіксують контракт «контролер → сервіс»: `create` передає DTO, `findOne`/`update`/`remove` — ідентифікатор, `findAll` повертає масив без змін.

### 4. Документування API через Swagger

Точка входу налаштовує `DocumentBuilder`, схему Bearer-авторизації та точку доступу `/api/docs`. Документ OpenAPI додатково експортується як JSON за `/api/docs-json`:

```typescript
const swaggerConfig = new DocumentBuilder()
  .setTitle('Bistro API — Меню та доставка страв')
  .setDescription('Технічна документація REST API ресторану: меню страв…')
  .setVersion('1.0')
  .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, 'access-token')
  .addTag('Меню та доставка страв')
  .addTag('Авторизація')
  .build();

const document = SwaggerModule.createDocument(app, swaggerConfig);
SwaggerModule.setup('api/docs', app, document, {
  jsonDocumentUrl: 'api/docs-json',
  swaggerOptions: { persistAuthorization: true },
});
```

Ім'я схеми `'access-token'` передається в `@ApiBearerAuth('access-token')`, тому кнопка **Authorize** застосовує токен саме до захищених методів. Декоратори `@ApiProperty` описують кожне поле DTO разом із прикладом і межами, а `@ApiResponse` — усі коди, які метод реально повертає (включно з `400` для некоректної калорійності чи ваги).

```typescript
@ApiProperty({
  description: 'Енергетична цінність порції, ккал (від 1 до 2000)',
  example: 650,
  minimum: 1,
  maximum: 2000,
})
@IsInt()
@Min(1)
@Max(2000)
calories: number;
```

### 5. Рівень 3. Наскрізні тести (E2E)

E2E-тест піднімає повний `AppModule` з тим самим глобальним `ValidationPipe`, що й у `main.ts`. База даних для тестів — SQLite у пам'яті: файл `test/setup-env.ts` виставляє `DB_PATH=:memory:` до ініціалізації модуля, тому тести не залежать від стану диска.

```typescript
app = moduleRef.createNestApplication();
app.useGlobalPipes(
  new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }),
);
await app.init();

const loginResponse = await request(app.getHttpServer())
  .post('/auth/login')
  .send({ email: 'admin@bistro.local', password: 'admin123' })
  .expect(200);
accessToken = loginResponse.body.accessToken;
```

Перевіряються сценарії варіанта: створення страви з валідними даними (`201`), некоректна калорійність `calories: -100` (`400` із масивом повідомлень), від'ємна вага `weightGrams: -5` (`400`), доступ без токена (`401`), читання меню (`200`) і `404` для невідомого UUID.

### 6. Покриття коду

Конфігурація Jest збирає покриття з усіх файлів `src`, крім модулів, точки входу та фабрики конфігурації бази (`config/**` — інфраструктурний код, який перевіряється E2E-запуском):

```json
"collectCoverageFrom": [
  "**/*.(t|j)s",
  "!**/*.module.ts",
  "!main.ts",
  "!config/**",
  "!**/*.spec.ts"
]
```

Фактичний результат `npm run test:cov`:

```
Test Suites: 5 passed, 5 total
Tests:       25 passed, 25 total
Snapshots:   0 total
Time:        5.932 s

------------------------|---------|----------|---------|---------|-------------------
File                    | % Stmts | % Branch | % Funcs | % Lines | Uncovered Line #s
------------------------|---------|----------|---------|---------|-------------------
All files               |     100 |      100 |     100 |     100 |
 auth                   |     100 |      100 |     100 |     100 |
  auth.controller.ts    |     100 |      100 |     100 |     100 |
  auth.service.ts       |     100 |      100 |     100 |     100 |
  jwt-auth.guard.ts     |     100 |      100 |     100 |     100 |
 dishes                 |     100 |      100 |     100 |     100 |
  dishes.controller.ts  |     100 |      100 |     100 |     100 |
  dishes.service.ts     |     100 |      100 |     100 |     100 |
------------------------|---------|----------|---------|---------|-------------------
```

HTML-звіт підтверджує ті самі показники: 107/107 statements, 18/18 branches, 19/19 functions, 95/95 lines.

Фактичний результат `npm run test:e2e`:

```
PASS test/dishes.e2e-spec.ts
Test Suites: 1 passed, 1 total
Tests:       7 passed, 7 total
Time:        3.516 s
```

### 7. Перевірка роботи застосунку

```bash
npm install
npm run build && npm run start:prod      # http://localhost:3000
npm run test                             # 25 модульних тестів
npm run test:cov                         # звіт покриття
npm run test:e2e                         # наскрізні тести
```

Перевірка документації та захищених маршрутів:

```bash
$ curl -s -o /dev/null -w '%{http_code}' http://localhost:3000/api/docs
200

$ TOKEN=$(curl -s -X POST http://localhost:3000/auth/login \
    -H 'Content-Type: application/json' \
    -d '{"email":"admin@bistro.local","password":"admin123"}' | jq -r .accessToken)

$ curl -s -X POST http://localhost:3000/dishes \
    -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
    -d '{"name":"Паста Карбонара","cuisine":"Італійська кухня","price":320,"calories":650,"weightGrams":350}'
201 Created
{"id":"f0eff8a0-…","name":"Паста Карбонара","cuisine":"Італійська кухня","price":320,"calories":650,"weightGrams":350,…}

$ curl -s -X POST http://localhost:3000/dishes \
    -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
    -d '{"name":"Тест","cuisine":"Тест","price":100,"calories":-100,"weightGrams":300}'
400 Bad Request
{"message":["calories must not be less than 1"],"error":"Bad Request","statusCode":400}

$ curl -s -o /dev/null -w '%{http_code}' -X POST http://localhost:3000/dishes \
    -H 'Content-Type: application/json' \
    -d '{"name":"Тест","cuisine":"Тест","price":100,"calories":100,"weightGrams":300}'
401
```

### 8. Скриншоти

Swagger UI з маршрутами меню, схемою Bearer та захищеними операціями:

![Swagger UI](docs/screenshots/swagger-ui.png)

HTML-звіт покриття `coverage/lcov-report/index.html`:

![Звіт покриття](docs/screenshots/coverage-report.png)

### 9. Бонус: контейнеризація

`Dockerfile` зібраний за схемою multi-stage: етап `builder` встановлює залежності, компілює TypeScript і прибирає dev-залежності, фінальний етап на `node:24-alpine` містить лише `dist`, production-залежності та каталог для SQLite; процес запускається від непривілейованого користувача `node`.

```bash
docker build -t bistro-api .
docker run -p 3000:3000 -e JWT_SECRET=change-me bistro-api
```

### 10. Обмеження

- Docker-демон у середовищі виконання не запущений, тому образ не збирався; `Dockerfile` перевірений статично, а застосунок запускався напряму через Node.js.
- Як СКБД використано SQLite (`better-sqlite3`), а не PostgreSQL: це прибирає зовнішню залежність для навчального запуску. Схема описана декларативно через TypeORM, тому заміна драйвера зводиться до зміни `type` і `database` у `config/database.config.ts`.
- Облікові дані адміністратора за замовчуванням (`admin@bistro.local` / `admin123`) призначені лише для демонстрації та перевизначаються змінними `ADMIN_EMAIL` і `ADMIN_PASSWORD`.

---

## Висновки

- Реалізовано п'ять тестових наборів Jest (25 тестів), які покривають сервіс меню, контролер, сервіс авторизації, контролер авторизації та JWT-гард; досягнуто 100 % покриття statements, branches, functions і lines для бізнес-коду.
- Засвоєно мокування залежностей NestJS через `getRepositoryToken()` і `useValue`: тести не звертаються до реальної бази та виконуються за секунди.
- Створено сім E2E-тестів на `supertest`, які перевіряють валідацію DTO (калорійність і вага страви), видачу JWT, захист маршрутів (401), створення (201), читання (200) і 404.
- Налаштовано Swagger UI за адресою `/api/docs` з експортом OpenAPI JSON за `/api/docs-json`, схемою Bearer JWT і повною анотацією DTO та відповідей.
- Підготовлено багатоетапний `Dockerfile` і `.dockerignore` для публікації застосунку.

---

# Лістинг

Повний вихідний код проєкту. Службові файли (`node_modules`, `dist`, `coverage`, `data`) не наводяться.


## package.json

```json
{
  "name": "bistro-api",
  "version": "1.0.0",
  "description": "Практична робота №11 — автоматизоване тестування та документування API онлайн-магазину електроніки",
  "private": true,
  "license": "MIT",
  "scripts": {
    "build": "tsc -p tsconfig.build.json",
    "start": "npm run build && node dist/main",
    "start:dev": "ts-node src/main.ts",
    "start:prod": "node dist/main",
    "test": "jest",
    "test:watch": "jest --watch",
    "test:cov": "jest --coverage",
    "test:e2e": "jest --config ./test/jest-e2e.json --runInBand"
  },
  "jest": {
    "moduleFileExtensions": [
      "js",
      "json",
      "ts"
    ],
    "rootDir": "src",
    "testRegex": ".*\\.spec\\.ts$",
    "transform": {
      "^.+\\.(t|j)s$": "ts-jest"
    },
    "collectCoverageFrom": [
      "**/*.(t|j)s",
      "!**/*.module.ts",
      "!main.ts",
      "!config/**",
      "!**/*.spec.ts"
    ],
    "coverageDirectory": "../coverage",
    "testEnvironment": "node"
  },
  "dependencies": {
    "@nestjs/common": "^11.2.12",
    "@nestjs/config": "^4.0.4",
    "@nestjs/core": "^11.2.12",
    "@nestjs/jwt": "^11.0.2",
    "@nestjs/platform-express": "^11.2.12",
    "@nestjs/swagger": "^11.4.8",
    "@nestjs/typeorm": "^11.0.3",
    "better-sqlite3": "^12.11.1",
    "class-transformer": "^0.5.1",
    "class-validator": "^0.15.1",
    "reflect-metadata": "^0.2.2",
    "rxjs": "^7.8.2",
    "swagger-ui-express": "^5.0.1",
    "typeorm": "^0.3.31"
  },
  "devDependencies": {
    "@nestjs/testing": "^11.2.12",
    "@types/express": "^5.0.6",
    "@types/jest": "^30.0.0",
    "@types/node": "^26.6.11",
    "@types/supertest": "^7.2.1",
    "jest": "^30.5.2",
    "source-map-support": "^0.5.21",
    "supertest": "^7.3.2",
    "ts-jest": "^29.4.15",
    "ts-node": "^10.9.2",
    "typescript": "~5.9"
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
  "exclude": ["node_modules", "test", "dist", "**/*spec.ts"]
}
```

## .env.example

```bash
PORT=3000
DB_PATH=data/store.sqlite
JWT_SECRET=change-me-in-production
JWT_EXPIRES_IN=3600
ADMIN_EMAIL=admin@bistro.local
ADMIN_PASSWORD=admin123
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

## .dockerignore

```text
node_modules
dist
coverage
data
.git
.env
*.log
README.md
test
```

## Dockerfile

```dockerfile
# ---- Етап 1: збірка TypeScript та встановлення залежностей ----
FROM node:24-alpine AS builder

# better-sqlite3 компілюється з вихідних кодів, тому потрібен toolchain
RUN apk add --no-cache python3 make g++

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY tsconfig*.json nest-cli.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

# ---- Етап 2: мінімальний робочий образ ----
FROM node:24-alpine AS runtime

ENV NODE_ENV=production \
    PORT=3000 \
    DB_PATH=/app/data/store.sqlite

WORKDIR /app

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY package.json ./

RUN mkdir -p /app/data && chown -R node:node /app
USER node

EXPOSE 3000
CMD ["node", "dist/main"]
```

## src/main.ts

```typescript
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Bistro API — Меню та доставка страв')
    .setDescription(
      'Технічна документація REST API ресторану: меню страв, авторизація адміністратора та керування позиціями меню.',
    )
    .setVersion('1.0')
    .addBearerAuth(
      { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      'access-token',
    )
    .addTag('Меню та доставка страв')
    .addTag('Авторизація')
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document, {
    jsonDocumentUrl: 'api/docs-json',
    swaggerOptions: { persistAuthorization: true },
  });

  await app.listen(Number(process.env.PORT ?? 3000));
}

void bootstrap();
```

## src/app.module.ts

```typescript
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from './auth/auth.module';
import { buildDatabaseOptions } from './config/database.config';
import { DishesModule } from './dishes/dishes.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({ useFactory: buildDatabaseOptions }),
    AuthModule,
    DishesModule,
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

/**
 * SQLite-файл не створюється автоматично, якщо його каталогу не існує,
 * тому директорію для бази готуємо до ініціалізації TypeORM.
 */
export function buildDatabaseOptions(): TypeOrmModuleOptions {
  const database = process.env.DB_PATH ?? 'data/store.sqlite';
  if (database !== ':memory:') {
    mkdirSync(dirname(database), { recursive: true });
  }

  return {
    type: 'better-sqlite3',
    database,
    entities: [Dish],
    synchronize: true,
  };
}
```

## src/auth/auth.module.ts

```typescript
import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';

@Global()
@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>('JWT_SECRET') ?? 'dev-only-secret',
        signOptions: {
          expiresIn: Number(config.get<string>('JWT_EXPIRES_IN') ?? 3600),
        },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtAuthGuard],
  exports: [JwtAuthGuard, JwtModule],
})
export class AuthModule {}
```

## src/auth/auth.controller.ts

```typescript
import {
  Body,
  Controller,
  HttpCode,
  Post,
} from '@nestjs/common';
import {
  ApiBody,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';

@ApiTags('Авторизація')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  @HttpCode(200)
  @ApiOperation({ summary: 'Отримання JWT-токена адміністратора' })
  @ApiBody({ type: LoginDto })
  @ApiResponse({ status: 200, description: 'Токен успішно видано' })
  @ApiResponse({ status: 401, description: 'Невірні облікові дані' })
  login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }
}
```

## src/auth/auth.service.ts

```typescript
import { timingSafeEqual } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { LoginDto } from './dto/login.dto';

export interface AccessTokenPayload {
  sub: string;
  email: string;
  role: 'admin';
}

@Injectable()
export class AuthService {
  constructor(private readonly jwtService: JwtService) {}

  login(dto: LoginDto): { accessToken: string; expiresIn: number } {
    const email = process.env.ADMIN_EMAIL ?? 'admin@bistro.local';
    const password = process.env.ADMIN_PASSWORD ?? 'admin123';

    if (!this.matches(dto.email, email) || !this.matches(dto.password, password)) {
      throw new UnauthorizedException('Невірний email або пароль');
    }

    const payload: AccessTokenPayload = { sub: 'admin', email, role: 'admin' };
    return {
      accessToken: this.jwtService.sign(payload),
      expiresIn: 3600,
    };
  }

  /** Порівняння сталого часу, щоб не зливати довжину пароля через таймінги. */
  private matches(actual: string, expected: string): boolean {
    const actualBuffer = Buffer.from(actual);
    const expectedBuffer = Buffer.from(expected);
    return (
      actualBuffer.length === expectedBuffer.length &&
      timingSafeEqual(actualBuffer, expectedBuffer)
    );
  }
}
```

## src/auth/jwt-auth.guard.ts

```typescript
import { ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { CanActivate } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';
import { AccessTokenPayload } from './auth.service';

export type AuthorizedRequest = Request & { user?: AccessTokenPayload };

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwtService: JwtService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthorizedRequest>();
    const [scheme, token] = request.headers.authorization?.split(' ') ?? [];

    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException('Відсутній заголовок Authorization із Bearer-токеном');
    }

    try {
      request.user = this.jwtService.verify<AccessTokenPayload>(token);
      return true;
    } catch {
      throw new UnauthorizedException('Токен недійсний або прострочений');
    }
  }
}
```

## src/auth/dto/login.dto.ts

```typescript
import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsNotEmpty, IsString } from 'class-validator';

export class LoginDto {
  @ApiProperty({
    description: 'Email адміністратора магазину',
    example: 'admin@bistro.local',
  })
  @IsEmail()
  email: string;

  @ApiProperty({
    description: 'Пароль адміністратора',
    example: 'admin123',
  })
  @IsString()
  @IsNotEmpty()
  password: string;
}
```

## src/auth/auth.controller.spec.ts

```typescript
import { Test, TestingModule } from '@nestjs/testing';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

describe('AuthController', () => {
  let controller: AuthController;
  let service: { login: jest.Mock };

  beforeEach(async () => {
    service = { login: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [{ provide: AuthService, useValue: service }],
    }).compile();

    controller = module.get<AuthController>(AuthController);
  });

  it('повинен делегувати вхід у AuthService', () => {
    const dto = { email: 'admin@bistro.local', password: 'admin123' };
    const token = { accessToken: 'signed.jwt.token', expiresIn: 3600 };
    service.login.mockReturnValue(token);

    expect(controller.login(dto)).toEqual(token);
    expect(service.login).toHaveBeenCalledWith(dto);
  });
});
```

## src/auth/auth.service.spec.ts

```typescript
import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  let service: AuthService;
  let jwtService: { sign: jest.Mock };

  beforeEach(async () => {
    jwtService = { sign: jest.fn().mockReturnValue('signed.jwt.token') };

    const module: TestingModule = await Test.createTestingModule({
      providers: [AuthService, { provide: JwtService, useValue: jwtService }],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('повинен видавати токен для коректних облікових даних', () => {
    const result = service.login({
      email: 'admin@bistro.local',
      password: 'admin123',
    });

    expect(result.accessToken).toBe('signed.jwt.token');
    expect(result.expiresIn).toBe(3600);
    expect(jwtService.sign).toHaveBeenCalledWith({
      sub: 'admin',
      email: 'admin@bistro.local',
      role: 'admin',
    });
  });

  it('повинен відхиляти невірний пароль', () => {
    expect(() =>
      service.login({ email: 'admin@bistro.local', password: 'wrong-password' }),
    ).toThrow(UnauthorizedException);
    expect(jwtService.sign).not.toHaveBeenCalled();
  });

  it('повинен відхиляти невідомий email', () => {
    expect(() =>
      service.login({ email: 'intruder@example.com', password: 'admin123' }),
    ).toThrow(UnauthorizedException);
  });

  it('повинен коректно порівнювати паролі різної довжини', () => {
    expect(() => service.login({ email: 'admin@bistro.local', password: 'a' })).toThrow(
      UnauthorizedException,
    );
  });
});
```

## src/auth/jwt-auth.guard.spec.ts

```typescript
import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthorizedRequest, JwtAuthGuard } from './jwt-auth.guard';

describe('JwtAuthGuard', () => {
  let guard: JwtAuthGuard;
  let jwtService: { verify: jest.Mock };
  let request: AuthorizedRequest;

  const contextFor = (): ExecutionContext =>
    ({
      switchToHttp: () => ({ getRequest: () => request }),
    }) as unknown as ExecutionContext;

  beforeEach(() => {
    jwtService = { verify: jest.fn() };
    guard = new JwtAuthGuard(jwtService as unknown as JwtService);
    request = { headers: {} } as AuthorizedRequest;
  });

  it('повинен пропускати запит із валідним Bearer-токеном', () => {
    const payload = { sub: 'admin', email: 'admin@bistro.local', role: 'admin' as const };
    request.headers.authorization = 'Bearer valid-token';
    jwtService.verify.mockReturnValue(payload);

    expect(guard.canActivate(contextFor())).toBe(true);
    expect(request.user).toEqual(payload);
    expect(jwtService.verify).toHaveBeenCalledWith('valid-token');
  });

  it('повинен відхиляти запит без заголовка Authorization', () => {
    expect(() => guard.canActivate(contextFor())).toThrow(UnauthorizedException);
  });

  it('повинен відхиляти запит із некоректною схемою авторизації', () => {
    request.headers.authorization = 'Basic dXNlcjpwYXNz';

    expect(() => guard.canActivate(contextFor())).toThrow(UnauthorizedException);
  });

  it('повинен відхиляти недійсний токен', () => {
    request.headers.authorization = 'Bearer broken-token';
    jwtService.verify.mockImplementation(() => {
      throw new Error('invalid signature');
    });

    expect(() => guard.canActivate(contextFor())).toThrow(UnauthorizedException);
  });
});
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
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CreateDishDto } from './dto/create-dish.dto';
import { UpdateDishDto } from './dto/update-dish.dto';
import { DishesService } from './dishes.service';
import { Dish } from './entities/dish.entity';

@ApiTags('Меню та доставка страв')
@Controller('dishes')
export class DishesController {
  constructor(private readonly dishesService: DishesService) {}

  @Get()
  @ApiOperation({ summary: 'Перелік усіх страв меню' })
  @ApiResponse({ status: 200, description: 'Масив страв', type: [Dish] })
  findAll(): Promise<Dish[]> {
    return this.dishesService.findAll();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Пошук страви за ідентифікатором' })
  @ApiParam({ name: 'id', description: 'UUID страви' })
  @ApiResponse({ status: 200, description: 'Знайдена страва', type: Dish })
  @ApiResponse({ status: 404, description: 'Страву не знайдено' })
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<Dish> {
    return this.dishesService.findOne(id);
  }

  @Post()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Додавання нової страви до меню' })
  @ApiResponse({ status: 201, description: 'Страву успішно створено', type: Dish })
  @ApiResponse({ status: 400, description: 'Некоректна калорійність або вага страви' })
  @ApiResponse({ status: 401, description: 'Відсутній або недійсний JWT-токен' })
  create(@Body() dto: CreateDishDto): Promise<Dish> {
    return this.dishesService.create(dto);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Оновлення характеристик страви' })
  @ApiParam({ name: 'id', description: 'UUID страви' })
  @ApiResponse({ status: 200, description: 'Оновлена страва', type: Dish })
  @ApiResponse({ status: 400, description: 'Некоректні вхідні дані' })
  @ApiResponse({ status: 401, description: 'Відсутній або недійсний JWT-токен' })
  @ApiResponse({ status: 404, description: 'Страву не знайдено' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDishDto,
  ): Promise<Dish> {
    return this.dishesService.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Видалення страви з меню' })
  @ApiParam({ name: 'id', description: 'UUID страви' })
  @ApiResponse({ status: 204, description: 'Страву видалено' })
  @ApiResponse({ status: 401, description: 'Відсутній або недійсний JWT-токен' })
  @ApiResponse({ status: 404, description: 'Страву не знайдено' })
  remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.dishesService.remove(id);
  }
}
```

## src/dishes/dishes.service.ts

```typescript
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CreateDishDto } from './dto/create-dish.dto';
import { UpdateDishDto } from './dto/update-dish.dto';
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

  async update(id: string, dto: UpdateDishDto): Promise<Dish> {
    const dish = await this.findOne(id);
    return this.dishes.save(Object.assign(dish, dto));
  }

  async remove(id: string): Promise<void> {
    await this.dishes.remove(await this.findOne(id));
  }
}
```

## src/dishes/dto/create-dish.dto.ts

```typescript
import { ApiProperty } from '@nestjs/swagger';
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
  @ApiProperty({
    description: 'Назва страви в меню',
    example: 'Паста Карбонара',
    maxLength: 120,
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name: string;

  @ApiProperty({
    description: 'Кухня або розділ меню',
    example: 'Італійська кухня',
    maxLength: 60,
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  cuisine: string;

  @ApiProperty({
    description: 'Ціна порції в гривнях; має бути додатною',
    example: 320,
    minimum: 1,
  })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  price: number;

  @ApiProperty({
    description: 'Енергетична цінність порції, ккал (від 1 до 2000)',
    example: 650,
    minimum: 1,
    maximum: 2000,
  })
  @IsInt()
  @Min(1)
  @Max(2000)
  calories: number;

  @ApiProperty({
    description: 'Вага порції, грамів (від 1 до 5000)',
    example: 350,
    minimum: 1,
    maximum: 5000,
  })
  @IsInt()
  @Min(1)
  @Max(5000)
  weightGrams: number;
}
```

## src/dishes/dto/update-dish.dto.ts

```typescript
import { PartialType } from '@nestjs/swagger';
import { CreateDishDto } from './create-dish.dto';

export class UpdateDishDto extends PartialType(CreateDishDto) {}
```

## src/dishes/entities/dish.entity.ts

```typescript
import { ApiProperty } from '@nestjs/swagger';
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('dishes')
export class Dish {
  @ApiProperty({
    description: 'Унікальний ідентифікатор страви (UUID v4)',
    example: '6f9619ff-8b86-d011-b42d-00c04fc964ff',
  })
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ApiProperty({ description: 'Назва страви в меню', example: 'Паста Карбонара' })
  @Column({ length: 120 })
  name: string;

  @ApiProperty({ description: 'Кухня або розділ меню', example: 'Італійська кухня' })
  @Column({ length: 60 })
  cuisine: string;

  @ApiProperty({ description: 'Ціна порції в гривнях', example: 320 })
  @Column({ type: 'float' })
  price: number;

  @ApiProperty({ description: 'Енергетична цінність порції, ккал', example: 650 })
  @Column({ type: 'integer' })
  calories: number;

  @ApiProperty({ description: 'Вага порції, грамів', example: 350 })
  @Column({ type: 'integer' })
  weightGrams: number;

  @ApiProperty({ description: 'Дата додавання страви до меню' })
  @CreateDateColumn()
  createdAt: Date;

  @ApiProperty({ description: 'Дата останнього оновлення запису' })
  @UpdateDateColumn()
  updatedAt: Date;
}
```

## src/dishes/dishes.controller.spec.ts

```typescript
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { DishesController } from './dishes.controller';
import { DishesService } from './dishes.service';
import { CreateDishDto } from './dto/create-dish.dto';
import { Dish } from './entities/dish.entity';

describe('DishesController', () => {
  let controller: DishesController;
  let service: {
    create: jest.Mock;
    findAll: jest.Mock;
    findOne: jest.Mock;
    update: jest.Mock;
    remove: jest.Mock;
  };

  const dto: CreateDishDto = {
    name: 'Суші-сет Токіо',
    cuisine: 'Японська кухня',
    price: 540,
    calories: 480,
    weightGrams: 600,
  };

  const dish: Dish = {
    id: '6f9619ff-8b86-d011-b42d-00c04fc964ff',
    ...dto,
    createdAt: new Date('2026-09-09T10:00:00Z'),
    updatedAt: new Date('2026-09-09T10:00:00Z'),
  };

  beforeEach(async () => {
    service = {
      create: jest.fn(),
      findAll: jest.fn(),
      findOne: jest.fn(),
      update: jest.fn(),
      remove: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [DishesController],
      providers: [
        { provide: DishesService, useValue: service },
        { provide: JwtService, useValue: { verify: jest.fn() } },
      ],
    }).compile();

    controller = module.get<DishesController>(DishesController);
  });

  it('повинен бути визначений', () => {
    expect(controller).toBeDefined();
  });

  it('create повинен делегувати виклик сервісу та повернути результат', async () => {
    service.create.mockResolvedValue(dish);

    await expect(controller.create(dto)).resolves.toEqual(dish);
    expect(service.create).toHaveBeenCalledTimes(1);
    expect(service.create).toHaveBeenCalledWith(dto);
  });

  it('findAll повинен повертати масив страв із сервісу', async () => {
    service.findAll.mockResolvedValue([dish]);

    await expect(controller.findAll()).resolves.toEqual([dish]);
    expect(service.findAll).toHaveBeenCalledTimes(1);
  });

  it('findOne повинен передавати ідентифікатор у сервіс', async () => {
    service.findOne.mockResolvedValue(dish);

    await expect(controller.findOne(dish.id)).resolves.toEqual(dish);
    expect(service.findOne).toHaveBeenCalledWith(dish.id);
  });

  it('update повинен передавати ідентифікатор і DTO у сервіс', async () => {
    service.update.mockResolvedValue({ ...dish, price: 520 });

    const result = await controller.update(dish.id, { price: 520 });

    expect(result.price).toBe(520);
    expect(service.update).toHaveBeenCalledWith(dish.id, { price: 520 });
  });

  it('remove повинен викликати видалення у сервісі', async () => {
    service.remove.mockResolvedValue(undefined);

    await controller.remove(dish.id);

    expect(service.remove).toHaveBeenCalledWith(dish.id);
  });
});
```

## src/dishes/dishes.service.spec.ts

```typescript
import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { CreateDishDto } from './dto/create-dish.dto';
import { DishesService } from './dishes.service';
import { Dish } from './entities/dish.entity';

interface RepositoryMock {
  create: jest.Mock;
  save: jest.Mock;
  findOneBy: jest.Mock;
  find: jest.Mock;
  remove: jest.Mock;
}

describe('DishesService', () => {
  let service: DishesService;
  let repository: RepositoryMock;

  const dto: CreateDishDto = {
    name: 'Паста Карбонара',
    cuisine: 'Італійська кухня',
    price: 320,
    calories: 650,
    weightGrams: 350,
  };

  const dish: Dish = {
    id: '6f9619ff-8b86-d011-b42d-00c04fc964ff',
    ...dto,
    createdAt: new Date('2026-09-09T10:00:00Z'),
    updatedAt: new Date('2026-09-09T10:00:00Z'),
  };

  beforeEach(async () => {
    repository = {
      create: jest.fn((input: CreateDishDto) => ({ ...input })),
      save: jest.fn(),
      findOneBy: jest.fn(),
      find: jest.fn(),
      remove: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DishesService,
        { provide: getRepositoryToken(Dish), useValue: repository },
      ],
    }).compile();

    service = module.get<DishesService>(DishesService);
  });

  it('повинен бути визначений', () => {
    expect(service).toBeDefined();
  });

  describe('create', () => {
    it('повинен успішно створити нову страву', async () => {
      repository.save.mockResolvedValue(dish);

      await expect(service.create(dto)).resolves.toEqual(dish);
      expect(repository.create).toHaveBeenCalledWith(dto);
      expect(repository.save).toHaveBeenCalledTimes(1);
    });

    it('повинен передати в репозиторій саме ті дані, що надійшли з DTO', async () => {
      repository.save.mockResolvedValue(dish);

      await service.create(dto);

      expect(repository.save).toHaveBeenCalledWith(expect.objectContaining(dto));
    });
  });

  describe('findOne', () => {
    it('повинен повернути страву за коректним ID', async () => {
      repository.findOneBy.mockResolvedValue(dish);

      await expect(service.findOne(dish.id)).resolves.toEqual(dish);
      expect(repository.findOneBy).toHaveBeenCalledWith({ id: dish.id });
    });

    it('повинен викидати NotFoundException, якщо страву не знайдено', async () => {
      repository.findOneBy.mockResolvedValue(null);

      await expect(service.findOne('невідомий-id')).rejects.toThrow(NotFoundException);
    });
  });

  describe('findAll', () => {
    it('повинен повернути всі страви меню', async () => {
      repository.find.mockResolvedValue([dish]);

      await expect(service.findAll()).resolves.toEqual([dish]);
      expect(repository.find).toHaveBeenCalledWith({ order: { name: 'ASC' } });
    });
  });

  describe('update', () => {
    it('повинен оновити знайдену страву', async () => {
      repository.findOneBy.mockResolvedValue({ ...dish });
      repository.save.mockImplementation((entity: Dish) => Promise.resolve(entity));

      const updated = await service.update(dish.id, { calories: 700 });

      expect(updated.calories).toBe(700);
      expect(repository.save).toHaveBeenCalledTimes(1);
    });

    it('повинен викидати NotFoundException для відсутнього ID', async () => {
      repository.findOneBy.mockResolvedValue(null);

      await expect(service.update('невідомий-id', { price: 100 })).rejects.toThrow(
        NotFoundException,
      );
      expect(repository.save).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('повинен видалити знайдену страву', async () => {
      repository.findOneBy.mockResolvedValue(dish);
      repository.remove.mockResolvedValue(dish);

      await service.remove(dish.id);

      expect(repository.remove).toHaveBeenCalledWith(dish);
    });

    it('повинен не викликати remove, якщо страви немає', async () => {
      repository.findOneBy.mockResolvedValue(null);

      await expect(service.remove('невідомий-id')).rejects.toThrow(NotFoundException);
      expect(repository.remove).not.toHaveBeenCalled();
    });
  });
});
```

## test/jest-e2e.json

```json
{
  "moduleFileExtensions": ["js", "json", "ts"],
  "rootDir": "..",
  "testEnvironment": "node",
  "testRegex": ".e2e-spec.ts$",
  "transform": {
    "^.+\\.(t|j)s$": "ts-jest"
  },
  "setupFiles": ["<rootDir>/test/setup-env.ts"]
}
```

## test/setup-env.ts

```typescript
process.env.DB_PATH = ':memory:';
process.env.JWT_SECRET = 'e2e-test-secret';
```

## test/dishes.e2e-spec.ts

```typescript
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from './../src/app.module';

describe('DishesController (e2e)', () => {
  let app: INestApplication;
  let http: ReturnType<INestApplication['getHttpServer']>;
  let accessToken: string;

  const validDish = {
    name: 'Паста Карбонара',
    cuisine: 'Італійська кухня',
    price: 320,
    calories: 650,
    weightGrams: 350,
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }),
    );
    await app.init();
    http = app.getHttpServer();

    const loginResponse = await request(http)
      .post('/auth/login')
      .send({ email: 'admin@bistro.local', password: 'admin123' })
      .expect(200);
    accessToken = loginResponse.body.accessToken;
  });

  afterAll(async () => {
    await app.close();
  });

  it('/auth/login (POST) — видає JWT-токен адміністратору [200]', () => {
    expect(accessToken).toEqual(expect.any(String));
  });

  it('/dishes (POST) — створює страву з валідними даними [201 Created]', async () => {
    const response = await request(http)
      .post('/dishes')
      .set('Authorization', `Bearer ${accessToken}`)
      .send(validDish)
      .expect(201);

    expect(response.body).toMatchObject(validDish);
    expect(response.body.id).toEqual(expect.any(String));
  });

  it('/dishes (POST) — відхиляє некоректну калорійність [400 Bad Request]', async () => {
    const response = await request(http)
      .post('/dishes')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ ...validDish, calories: -100 })
      .expect(400);

    expect(Array.isArray(response.body.message)).toBe(true);
    expect(response.body.message.join(' ')).toContain('calories');
  });

  it('/dishes (POST) — відхиляє від’ємну вагу страви [400 Bad Request]', async () => {
    const response = await request(http)
      .post('/dishes')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ ...validDish, weightGrams: -5 })
      .expect(400);

    expect(response.body.message.join(' ')).toContain('weightGrams');
  });

  it('/dishes (POST) — забороняє доступ без токена [401 Unauthorized]', () => {
    return request(http).post('/dishes').send(validDish).expect(401);
  });

  it('/dishes (GET) — повертає створену страву [200]', async () => {
    const response = await request(http).get('/dishes').expect(200);

    expect(response.body).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: validDish.name })]),
    );
  });

  it('/dishes/:id (GET) — повертає 404 для невідомого ідентифікатора', async () => {
    await request(http)
      .get('/dishes/6f9619ff-8b86-d011-b42d-00c04fc964ff')
      .expect(404);
  });
});
```
