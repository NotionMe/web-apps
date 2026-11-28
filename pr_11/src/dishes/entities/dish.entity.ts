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
