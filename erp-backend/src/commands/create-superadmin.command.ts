import { Command, CommandRunner } from 'nest-commander';
import { DataSource } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { Tenant } from '../modules/tenant/entities/tenant.entity';
import { User, UserRole } from '../modules/users/entities/user.entity';

@Command({
  name: 'create-superadmin',
  description:
    'Create the platform superadmin from SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD',
})
export class CreateSuperadminCommand extends CommandRunner {
  constructor(private readonly dataSource: DataSource) {
    super();
  }

  async run(): Promise<void> {
    const email = (process.env.SUPERADMIN_EMAIL ?? '').trim().toLowerCase();
    const password = process.env.SUPERADMIN_PASSWORD ?? '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('SUPERADMIN_EMAIL is missing or invalid');
    }
    if (password.length < 12) {
      throw new Error('SUPERADMIN_PASSWORD must have at least 12 characters');
    }

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();
    try {
      if (await queryRunner.manager.findOne(User, { where: { email } })) {
        throw new Error(`A user with email ${email} already exists`);
      }

      let tenant = await queryRunner.manager.findOne(Tenant, {
        where: { slug: 'platform' },
      });
      if (!tenant) {
        tenant = queryRunner.manager.create(Tenant, {
          name: 'Platform',
          slug: 'platform',
          isActive: true,
        });
        await queryRunner.manager.save(tenant);
      }

      const user = queryRunner.manager.create(User, {
        email,
        password: await bcrypt.hash(password, 10),
        name: 'Superadmin',
        role: UserRole.SUPERADMIN,
        isActive: true,
        tenantId: tenant.id,
      });
      await queryRunner.manager.save(user);
      await queryRunner.commitTransaction();
      console.log(`Superadmin ${email} created on tenant 'platform'`);
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }
}
