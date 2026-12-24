import {
  IsEmail,
  IsString,
  IsNotEmpty,
  MinLength,
  IsOptional,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CompanyDto {
  @IsString({ message: 'Informe o nome da empresa' })
  @IsNotEmpty({ message: 'Informe o nome da empresa' })
  name!: string;

  @IsEmail({}, { message: 'E-mail da empresa inválido' })
  @IsNotEmpty({ message: 'Informe o e-mail da empresa' })
  email!: string;

  @IsString({ message: 'Telefone inválido' })
  @IsOptional()
  phone!: string;
}

export class UserDto {
  @IsString({ message: 'Informe o nome completo' })
  @IsNotEmpty({ message: 'Informe o nome completo' })
  fullName!: string;

  @IsEmail({}, { message: 'E-mail inválido' })
  @IsNotEmpty({ message: 'Informe o e-mail' })
  email!: string;

  @IsString({ message: 'Senha inválida' })
  @IsNotEmpty({ message: 'Informe a senha' })
  @MinLength(6, { message: 'A senha deve ter pelo menos 6 caracteres' })
  password!: string;
}

export class RegisterDto {
  @ValidateNested()
  @Type(() => CompanyDto)
  @IsNotEmpty({ message: 'Informe os dados da empresa' })
  company!: CompanyDto;

  @ValidateNested()
  @Type(() => UserDto)
  @IsNotEmpty({ message: 'Informe os dados do usuário' })
  user!: UserDto;
}
