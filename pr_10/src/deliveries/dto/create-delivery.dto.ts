import { IsEmail, IsUUID } from 'class-validator';

export class CreateDeliveryDto {
  @IsUUID()
  dishId: string;

  @IsEmail()
  customerEmail: string;
}
