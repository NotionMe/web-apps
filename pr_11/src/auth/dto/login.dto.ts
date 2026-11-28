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
