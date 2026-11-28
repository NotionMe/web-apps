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
