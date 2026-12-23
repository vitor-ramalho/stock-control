import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  UseGuards,
} from '@nestjs/common';
import { UsersService, Actor } from './users.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { TenantId } from '../../common/decorators/tenant-id.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { UserRole } from './entities/user.entity';
import { AllowWhenRestricted } from '../entitlements/allow-when-restricted.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

@Controller('users')
@UseGuards(JwtAuthGuard, RolesGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Post()
  @Roles(UserRole.ADMIN)
  create(
    @Body() createUserDto: CreateUserDto,
    @TenantId() tenantId: string,
    @CurrentUser() actor: Actor,
  ) {
    return this.usersService.create(createUserDto, tenantId, actor);
  }

  @Get()
  @Roles(UserRole.ADMIN)
  findAll(@TenantId() tenantId: string) {
    return this.usersService.findAll(tenantId);
  }

  @Get(':id')
  @Roles(UserRole.ADMIN)
  findOne(@Param('id') id: string, @TenantId() tenantId: string) {
    return this.usersService.findOne(id, tenantId);
  }

  // A restricted tenant may still change its own password (and nothing else), see the interceptor.
  @Patch(':id')
  @AllowWhenRestricted('self-password')
  @Roles(UserRole.ADMIN)
  update(
    @Param('id') id: string,
    @Body() updateUserDto: UpdateUserDto,
    @TenantId() tenantId: string,
    @CurrentUser() actor: Actor,
  ) {
    return this.usersService.update(id, updateUserDto, tenantId, actor);
  }

  @Delete(':id')
  @Roles(UserRole.ADMIN)
  remove(
    @Param('id') id: string,
    @TenantId() tenantId: string,
    @CurrentUser() actor: Actor,
  ) {
    return this.usersService.remove(id, tenantId, actor);
  }
}
