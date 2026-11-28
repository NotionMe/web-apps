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
