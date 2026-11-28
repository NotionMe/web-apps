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
