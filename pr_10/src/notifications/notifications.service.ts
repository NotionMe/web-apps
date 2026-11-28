import { Injectable } from '@nestjs/common';
import { DeliveryStatus } from '../deliveries/delivery-status.enum';
import { EventsGateway } from './events.gateway';
import { MailService } from './mail.service';
import {
  buildDeliveryStatusEmail,
  DELIVERY_STATUS_LABELS,
} from './templates/delivery-status.template';

export interface DeliveryNotice {
  orderId: string;
  dishName: string;
  customerEmail: string;
  status: DeliveryStatus;
  courierName: string | null;
  updatedAt: string;
}

@Injectable()
export class NotificationsService {
  constructor(
    private readonly events: EventsGateway,
    private readonly mail: MailService,
  ) {}

  roomFor(orderId: string): string {
    return `delivery_${orderId}`;
  }

  async publishDeliveryUpdate(notice: DeliveryNotice): Promise<void> {
    this.events.emitToRoom(this.roomFor(notice.orderId), 'courierLocationUpdated', {
      orderId: notice.orderId,
      status: notice.status,
      courierName: notice.courierName,
      updatedAt: notice.updatedAt,
    });

    const orderNumber = notice.orderId.slice(0, 8).toUpperCase();
    await this.mail.sendNotificationEmail(
      notice.customerEmail,
      `Замовлення №${orderNumber}: ${DELIVERY_STATUS_LABELS[notice.status]}`,
      buildDeliveryStatusEmail(notice),
    );
  }
}
