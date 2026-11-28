import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DishesService } from '../dishes/dishes.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateDeliveryDto } from './dto/create-delivery.dto';
import { UpdateDeliveryStatusDto } from './dto/update-delivery-status.dto';
import { DeliveryStatus } from './delivery-status.enum';
import { DeliveryOrder } from './entities/delivery-order.entity';

@Injectable()
export class DeliveriesService {
  constructor(
    @InjectRepository(DeliveryOrder)
    private readonly deliveries: Repository<DeliveryOrder>,
    private readonly dishes: DishesService,
    private readonly notifications: NotificationsService,
  ) {}

  async create(dto: CreateDeliveryDto): Promise<DeliveryOrder> {
    const dish = await this.dishes.findOne(dto.dishId);
    return this.deliveries.save(
      this.deliveries.create({
        dishId: dish.id,
        dishName: dish.name,
        customerEmail: dto.customerEmail,
        status: DeliveryStatus.PENDING,
      }),
    );
  }

  async findOne(id: string): Promise<DeliveryOrder> {
    const order = await this.deliveries.findOneBy({ id });
    if (!order) {
      throw new NotFoundException(`Замовлення з ідентифікатором ${id} не знайдено`);
    }
    return order;
  }

  async updateStatus(
    id: string,
    dto: UpdateDeliveryStatusDto,
  ): Promise<{ success: boolean; message: string }> {
    const order = await this.findOne(id);
    order.status = dto.status;
    if (dto.courierName) {
      order.courierName = dto.courierName;
    }
    const saved = await this.deliveries.save(order);

    await this.notifications.publishDeliveryUpdate({
      orderId: saved.id,
      dishName: saved.dishName,
      customerEmail: saved.customerEmail,
      status: saved.status,
      courierName: saved.courierName,
      updatedAt: saved.updatedAt.toISOString(),
    });

    return {
      success: true,
      message: `Статус замовлення ${saved.id} змінено на ${saved.status}; подію надіслано в кімнату delivery_${saved.id}, лист — на ${saved.customerEmail}`,
    };
  }
}
