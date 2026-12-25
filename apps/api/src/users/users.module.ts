import { Module } from '@nestjs/common';
import { AdminUsersController } from './admin-users.controller';
import { UsersService } from './users.service';
import { MeController } from './me.controller';

@Module({
  controllers: [AdminUsersController, MeController],
  providers: [UsersService],
})
export class UsersModule {}
