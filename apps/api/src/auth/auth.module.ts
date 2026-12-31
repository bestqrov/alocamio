import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard, RolesGuard } from './guards';
import { PasswordService } from './password.service';
import { TokenService } from './token.service';
import { MfaService } from './mfa.service';
import { MfaController } from './mfa.controller';
import { PasswordRecoveryService } from './password-recovery.service';
import { AdminPasswordResetController, PasswordController } from './password.controller';

@Module({
  imports: [JwtModule.register({})],
  controllers: [AuthController, MfaController, PasswordController, AdminPasswordResetController],
  providers: [
    AuthService,
    PasswordService,
    TokenService,
    MfaService,
    PasswordRecoveryService,
    // Order matters: authenticate first, then check roles.
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
  exports: [AuthService, PasswordService],
})
export class AuthModule {}
