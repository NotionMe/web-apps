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
