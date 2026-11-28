import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DishesModule } from '../dishes/dishes.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { DeliveriesController } from './deliveries.controller';
import { DeliveriesService } from './deliveries.service';
import { DeliveryOrder } from './entities/delivery-order.entity';

@Module({
  imports: [TypeOrmModule.forFeature([DeliveryOrder]), DishesModule, NotificationsModule],
  controllers: [DeliveriesController],
  providers: [DeliveriesService],
})
export class DeliveriesModule {}
