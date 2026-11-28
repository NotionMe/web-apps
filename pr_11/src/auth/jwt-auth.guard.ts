import { ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { CanActivate } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';
import { AccessTokenPayload } from './auth.service';

export type AuthorizedRequest = Request & { user?: AccessTokenPayload };

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwtService: JwtService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthorizedRequest>();
    const [scheme, token] = request.headers.authorization?.split(' ') ?? [];

    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException('Відсутній заголовок Authorization із Bearer-токеном');
    }

    try {
      request.user = this.jwtService.verify<AccessTokenPayload>(token);
      return true;
    } catch {
      throw new UnauthorizedException('Токен недійсний або прострочений');
    }
  }
}
