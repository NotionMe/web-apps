import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  WsException,
  WsResponse,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';

const ROOM_ID_PATTERN = /^[a-zA-Z0-9_.:-]{1,64}$/;

@WebSocketGateway({ cors: { origin: '*' } })
export class EventsGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(EventsGateway.name);
  private activeClients = 0;

  handleConnection(client: Socket): void {
    this.activeClients += 1;
    this.logger.log(`Клієнт підключився: ${client.id} (активних: ${this.activeClients})`);
  }

  handleDisconnect(client: Socket): void {
    this.activeClients = Math.max(0, this.activeClients - 1);
    this.logger.log(`Клієнт відключився: ${client.id} (активних: ${this.activeClients})`);
  }

  getActiveClients(): number {
    return this.activeClients;
  }

  @SubscribeMessage('ping')
  handlePing(@MessageBody() payload: unknown): WsResponse<{
    timestamp: string;
    echo: unknown;
  }> {
    return {
      event: 'pong',
      data: { timestamp: new Date().toISOString(), echo: payload ?? null },
    };
  }

  @SubscribeMessage('broadcastNotification')
  handleBroadcast(@MessageBody() message: string): WsResponse<{ deliveredAt: string }> {
    if (typeof message !== 'string' || message.trim().length === 0) {
      throw new WsException('Текст сповіщення не може бути порожнім');
    }

    const deliveredAt = new Date().toISOString();
    this.server.emit('globalAlert', { message, deliveredAt });
    return { event: 'notificationSent', data: { deliveredAt } };
  }

  @SubscribeMessage('joinRoom')
  handleJoinRoom(
    @MessageBody('roomId') roomId: string,
    @ConnectedSocket() client: Socket,
  ): WsResponse<{ status: string; roomId: string }> {
    this.assertRoomId(roomId);
    void client.join(roomId);
    this.logger.log(`Клієнт ${client.id} приєднався до кімнати: ${roomId}`);
    return { event: 'joined', data: { status: 'success', roomId } };
  }

  @SubscribeMessage('leaveRoom')
  handleLeaveRoom(
    @MessageBody('roomId') roomId: string,
    @ConnectedSocket() client: Socket,
  ): WsResponse<{ status: string; roomId: string }> {
    this.assertRoomId(roomId);
    void client.leave(roomId);
    this.logger.log(`Клієнт ${client.id} вийшов з кімнати: ${roomId}`);
    return { event: 'left', data: { status: 'success', roomId } };
  }

  emitToRoom(roomId: string, event: string, payload: unknown): void {
    this.server.to(roomId).emit(event, payload);
    this.logger.log(`Сповіщення «${event}» надіслано в кімнату ${roomId}`);
  }

  private assertRoomId(roomId: string): void {
    if (typeof roomId !== 'string' || !ROOM_ID_PATTERN.test(roomId)) {
      throw new WsException('Некоректний ідентифікатор кімнати');
    }
  }
}
