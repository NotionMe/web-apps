import { Test, TestingModule } from '@nestjs/testing';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

describe('AuthController', () => {
  let controller: AuthController;
  let service: { login: jest.Mock };

  beforeEach(async () => {
    service = { login: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [{ provide: AuthService, useValue: service }],
    }).compile();

    controller = module.get<AuthController>(AuthController);
  });

  it('повинен делегувати вхід у AuthService', () => {
    const dto = { email: 'admin@bistro.local', password: 'admin123' };
    const token = { accessToken: 'signed.jwt.token', expiresIn: 3600 };
    service.login.mockReturnValue(token);

    expect(controller.login(dto)).toEqual(token);
    expect(service.login).toHaveBeenCalledWith(dto);
  });
});
