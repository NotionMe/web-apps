import { Module } from '@nestjs/common';
import { EventsGateway } from './events.gateway';
import { MailService } from './mail.service';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

@Module({
  controllers: [NotificationsController],
  providers: [EventsGateway, MailService, NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
