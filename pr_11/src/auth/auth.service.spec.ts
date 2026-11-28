import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  let service: AuthService;
  let jwtService: { sign: jest.Mock };

  beforeEach(async () => {
    jwtService = { sign: jest.fn().mockReturnValue('signed.jwt.token') };

    const module: TestingModule = await Test.createTestingModule({
      providers: [AuthService, { provide: JwtService, useValue: jwtService }],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('повинен видавати токен для коректних облікових даних', () => {
    const result = service.login({
      email: 'admin@bistro.local',
      password: 'admin123',
    });

    expect(result.accessToken).toBe('signed.jwt.token');
    expect(result.expiresIn).toBe(3600);
    expect(jwtService.sign).toHaveBeenCalledWith({
      sub: 'admin',
      email: 'admin@bistro.local',
      role: 'admin',
    });
  });

  it('повинен відхиляти невірний пароль', () => {
    expect(() =>
      service.login({ email: 'admin@bistro.local', password: 'wrong-password' }),
    ).toThrow(UnauthorizedException);
    expect(jwtService.sign).not.toHaveBeenCalled();
  });

  it('повинен відхиляти невідомий email', () => {
    expect(() =>
      service.login({ email: 'intruder@example.com', password: 'admin123' }),
    ).toThrow(UnauthorizedException);
  });

  it('повинен коректно порівнювати паролі різної довжини', () => {
    expect(() => service.login({ email: 'admin@bistro.local', password: 'a' })).toThrow(
      UnauthorizedException,
    );
  });
});
