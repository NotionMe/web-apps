import { Controller, MessageEvent, Sse } from '@nestjs/common';
import { interval, map, Observable } from 'rxjs';
import { EventsGateway } from './events.gateway';

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly eventsGateway: EventsGateway) {}

  @Sse('events/stream')
  streamServerMetrics(): Observable<MessageEvent> {
    const startedAt = Date.now();

    return interval(5000).pipe(
      map(() => ({
        data: {
          serverTime: new Date().toISOString(),
          uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
          activeConnections: this.eventsGateway.getActiveClients(),
          status: 'online',
        },
      })),
    );
  }
}
