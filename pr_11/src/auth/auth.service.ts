import { timingSafeEqual } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { LoginDto } from './dto/login.dto';

export interface AccessTokenPayload {
  sub: string;
  email: string;
  role: 'admin';
}

@Injectable()
export class AuthService {
  constructor(private readonly jwtService: JwtService) {}

  login(dto: LoginDto): { accessToken: string; expiresIn: number } {
    const email = process.env.ADMIN_EMAIL ?? 'admin@bistro.local';
    const password = process.env.ADMIN_PASSWORD ?? 'admin123';

    if (!this.matches(dto.email, email) || !this.matches(dto.password, password)) {
      throw new UnauthorizedException('Невірний email або пароль');
    }

    const payload: AccessTokenPayload = { sub: 'admin', email, role: 'admin' };
    return {
      accessToken: this.jwtService.sign(payload),
      expiresIn: 3600,
    };
  }

  /** Порівняння сталого часу, щоб не зливати довжину пароля через таймінги. */
  private matches(actual: string, expected: string): boolean {
    const actualBuffer = Buffer.from(actual);
    const expectedBuffer = Buffer.from(expected);
    return (
      actualBuffer.length === expectedBuffer.length &&
      timingSafeEqual(actualBuffer, expectedBuffer)
    );
  }
}
