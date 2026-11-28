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
