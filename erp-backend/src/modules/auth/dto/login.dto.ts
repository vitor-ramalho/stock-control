import {
  IsEmail,
  IsString,
  IsNotEmpty,
  IsOptional,
  Matches,
} from 'class-validator';

export class LoginDto {
  @IsEmail({}, { message: 'E-mail inválido' })
  @IsNotEmpty({ message: 'Informe o e-mail' })
  email!: string;

  @IsString({ message: 'Senha inválida' })
  @IsNotEmpty({ message: 'Informe a senha' })
  password!: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9-]+$/, {
    message:
      'O identificador da empresa deve ter só letras minúsculas, números e hífens',
  })
  tenantSlug?: string;
}
