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
