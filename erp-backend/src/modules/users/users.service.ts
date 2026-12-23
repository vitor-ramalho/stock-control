import {
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { User, UserRole } from './entities/user.entity';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { revokesSessions } from './session-revocation';

export interface Actor {
  userId: string;
  role: UserRole;
}

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly entitlements: EntitlementsService,
  ) {}

  /** Privilege checks; must run before any write. `target` is set for update/remove. */
  private assertCanManage(
    actor: Actor,
    target?: User,
    requestedRole?: UserRole,
  ): void {
    const isSuper = actor.role === UserRole.SUPERADMIN;
    if (requestedRole === UserRole.SUPERADMIN && !isSuper) {
      throw new ForbiddenException(
        'Apenas um superadmin pode atribuir o perfil superadmin',
      );
    }
    if (!target) return;
    if (target.role === UserRole.SUPERADMIN && !isSuper) {
      throw new ForbiddenException(
        'Apenas um superadmin pode gerenciar um superadmin',
      );
    }
    if (
      target.id === actor.userId &&
      requestedRole !== undefined &&
      requestedRole !== target.role
    ) {
      throw new ForbiddenException(
        'Você não pode alterar o seu próprio perfil',
      );
    }
  }

  async create(
    createUserDto: CreateUserDto,
    tenantId: string,
    actor: Actor,
  ): Promise<User> {
    if (!tenantId) {
      throw new BadRequestException('TenantId is required');
    }
    this.assertCanManage(actor, undefined, createUserDto.role);
    const hashedPassword = await bcrypt.hash(createUserDto.password, 10);

    return this.withSlot(
      createUserDto.role !== UserRole.SUPERADMIN,
      tenantId,
      async (repo) => {
        const existingUser = await repo.findOne({
          where: { email: createUserDto.email, tenantId },
        });

        if (existingUser) {
          throw new ConflictException(
            'Já existe um usuário com este e-mail nesta empresa',
          );
        }

        const user = repo.create({
          ...createUserDto,
          password: hashedPassword,
          tenantId,
        });

        return repo.save(user);
      },
    );
  }

  /** Runs `fn` under the plan user-limit lock when the write consumes a slot, else directly. */
  private withSlot<T>(
    consumesSlot: boolean,
    tenantId: string,
    fn: (repo: Repository<User>) => Promise<T>,
  ): Promise<T> {
    return consumesSlot
      ? this.entitlements.withUserSlot(tenantId, (m) =>
          fn(m.getRepository(User)),
        )
      : fn(this.userRepository);
  }

  async findAll(tenantId: string): Promise<User[]> {
    return this.userRepository.find({
      where: { tenantId },
      select: [
        'id',
        'email',
        'name',
        'role',
        'isActive',
        'createdAt',
        'updatedAt',
      ],
    });
  }

  async findOne(id: string, tenantId: string): Promise<User> {
    const user = await this.userRepository.findOne({
      where: { id, tenantId },
      select: [
        'id',
        'email',
        'name',
        'role',
        'isActive',
        'createdAt',
        'updatedAt',
      ],
    });

    if (!user) {
      throw new NotFoundException('Usuário não encontrado');
    }

    return user;
  }

  /** Auth-only lookup: includes tokenVersion and the tenant's active flag. */
  async findActiveAuthContext(
    id: string,
    tenantId: string,
  ): Promise<User | null> {
    return this.userRepository.findOne({
      where: { id, tenantId },
      select: {
        id: true,
        tenantId: true,
        email: true,
        role: true,
        isActive: true,
        tokenVersion: true,
        tenant: { id: true, isActive: true },
      },
      relations: { tenant: true },
    });
  }

  async findByEmail(email: string, tenantId: string): Promise<User | null> {
    return this.userRepository.findOne({
      where: { email, tenantId },
    });
  }

  async findByEmailOnly(email: string): Promise<User | null> {
    return this.userRepository.findOne({
      where: { email },
    });
  }

  async findManyByEmail(email: string): Promise<User[]> {
    return this.userRepository.find({
      where: { email },
    });
  }

  async update(
    id: string,
    updateUserDto: UpdateUserDto,
    tenantId: string,
    actor: Actor,
  ): Promise<User> {
    const user = await this.findOne(id, tenantId);
    this.assertCanManage(actor, user, updateUserDto.role);
    const reactivates =
      updateUserDto.isActive === true &&
      !user.isActive &&
      user.role !== UserRole.SUPERADMIN;

    const updateData: UpdateUserDto = { ...updateUserDto };
    if (updateData.password) {
      updateData.password = await bcrypt.hash(updateData.password, 10);
    }

    const revoke = revokesSessions(user, updateData);
    Object.assign(user, updateData);
    return this.withSlot(reactivates, tenantId, async (repo) => {
      const saved = await repo.save(user);
      if (revoke) {
        // findOne does not select tokenVersion, so bump atomically in SQL.
        await repo.increment({ id, tenantId }, 'tokenVersion', 1);
      }
      return saved;
    });
  }

  async remove(id: string, tenantId: string, actor: Actor): Promise<void> {
    const user = await this.findOne(id, tenantId);
    this.assertCanManage(actor, user);
    await this.userRepository.remove(user);
  }
}
