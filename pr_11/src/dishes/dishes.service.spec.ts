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
