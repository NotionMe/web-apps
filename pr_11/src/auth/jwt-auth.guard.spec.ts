import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthorizedRequest, JwtAuthGuard } from './jwt-auth.guard';

describe('JwtAuthGuard', () => {
  let guard: JwtAuthGuard;
  let jwtService: { verify: jest.Mock };
  let request: AuthorizedRequest;

  const contextFor = (): ExecutionContext =>
    ({
      switchToHttp: () => ({ getRequest: () => request }),
    }) as unknown as ExecutionContext;

  beforeEach(() => {
    jwtService = { verify: jest.fn() };
    guard = new JwtAuthGuard(jwtService as unknown as JwtService);
    request = { headers: {} } as AuthorizedRequest;
  });

  it('повинен пропускати запит із валідним Bearer-токеном', () => {
    const payload = { sub: 'admin', email: 'admin@bistro.local', role: 'admin' as const };
    request.headers.authorization = 'Bearer valid-token';
    jwtService.verify.mockReturnValue(payload);

    expect(guard.canActivate(contextFor())).toBe(true);
    expect(request.user).toEqual(payload);
    expect(jwtService.verify).toHaveBeenCalledWith('valid-token');
  });

  it('повинен відхиляти запит без заголовка Authorization', () => {
    expect(() => guard.canActivate(contextFor())).toThrow(UnauthorizedException);
  });

  it('повинен відхиляти запит із некоректною схемою авторизації', () => {
    request.headers.authorization = 'Basic dXNlcjpwYXNz';

    expect(() => guard.canActivate(contextFor())).toThrow(UnauthorizedException);
  });

  it('повинен відхиляти недійсний токен', () => {
    request.headers.authorization = 'Bearer broken-token';
    jwtService.verify.mockImplementation(() => {
      throw new Error('invalid signature');
    });

    expect(() => guard.canActivate(contextFor())).toThrow(UnauthorizedException);
  });
});
