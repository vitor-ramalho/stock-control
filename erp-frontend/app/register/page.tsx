'use client';

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { LoadingSpinner } from '@/components/ui/loading-spinner';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2, MessageCircle } from 'lucide-react';
import { useRegister } from '@/hooks/use-auth';
import { WHATSAPP_URL } from '@/lib/contact';
import type { RegisterResponse } from '@/types';

const registerSchema = z.object({
  // Company fields
  companyName: z.string().min(1, 'Nome da empresa é obrigatório'),
  companyEmail: z.string().email('E-mail da empresa inválido'),
  companyPhone: z.string().optional(),
  
  // Admin user fields
  fullName: z.string().min(1, 'Nome completo é obrigatório'),
  email: z.string().email('E-mail inválido'),
  password: z.string().min(6, 'A senha deve ter pelo menos 6 caracteres'),
  confirmPassword: z.string().min(6, 'Confirmação de senha é obrigatória'),
}).refine((data) => data.password === data.confirmPassword, {
  message: 'As senhas não coincidem',
  path: ['confirmPassword'],
});

type RegisterFormData = z.infer<typeof registerSchema>;

export default function RegisterPage() {
  const registerMutation = useRegister();

  const form = useForm<RegisterFormData>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      companyName: '',
      companyEmail: '',
      companyPhone: '',
      fullName: '',
      email: '',
      password: '',
      confirmPassword: '',
    },
  });

  const onSubmit = async (data: RegisterFormData) => {
    // useRegister's onError shows the toast; success swaps the form for the next-steps card.
    await registerMutation.mutateAsync({
      company: {
        name: data.companyName,
        email: data.companyEmail,
        phone: data.companyPhone,
      },
      user: {
        fullName: data.fullName,
        email: data.email,
        password: data.password,
      },
    }).catch(() => undefined);
  };

  return (
    <div className="flex min-h-screen flex-col">
      {/* Header */}
      <header className="border-b">
        <div className="container mx-auto px-4 py-4">
          <Link href="/" className="inline-flex min-h-12 items-center gap-2 text-sm font-medium text-gray-600 hover:text-gray-900">
            <ArrowLeft className="h-4 w-4" />
            Voltar para Início
          </Link>
        </div>
      </header>

      {/* Main Content */}
      <div className="flex flex-1 items-center justify-center bg-linear-to-br from-gray-50 to-gray-100 px-4 py-12">
        {registerMutation.data ? (
          <RegisteredCard data={registerMutation.data} />
        ) : (
        <Card className="w-full max-w-xl shadow-lg">
          <CardHeader className="space-y-1">
            <CardTitle className="text-2xl font-bold text-center">Criar Conta</CardTitle>
            <CardDescription className="text-center">
              Cadastre sua empresa e crie o usuário administrador
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
                {/* Company Section */}
                <div className="space-y-4">
                  <h3 className="text-lg font-semibold border-b pb-2">Dados da Empresa</h3>
                  
                  <FormField
                    control={form.control}
                    name="companyName"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Nome da Empresa *</FormLabel>
                        <FormControl>
                          <Input
                            placeholder="Minha Empresa Ltda"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="companyEmail"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>E-mail da Empresa *</FormLabel>
                        <FormControl>
                          <Input
                            placeholder="contato@empresa.com"
                            type="email"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="companyPhone"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Telefone (Opcional)</FormLabel>
                        <FormControl>
                          <Input
                            placeholder="(11) 99999-9999"
                            type="tel"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                {/* Admin User Section */}
                <div className="space-y-4">
                  <h3 className="text-lg font-semibold border-b pb-2">Usuário Administrador</h3>
                  
                  <FormField
                    control={form.control}
                    name="fullName"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Nome Completo *</FormLabel>
                        <FormControl>
                          <Input
                            placeholder="João Silva"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="email"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>E-mail *</FormLabel>
                        <FormControl>
                          <Input
                            placeholder="seu@email.com"
                            type="email"
                            autoComplete="email"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="password"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Senha *</FormLabel>
                        <FormControl>
                          <Input
                            placeholder="••••••"
                            type="password"
                            autoComplete="new-password"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="confirmPassword"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Confirmar Senha *</FormLabel>
                        <FormControl>
                          <Input
                            placeholder="••••••"
                            type="password"
                            autoComplete="new-password"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <Button
                  type="submit"
                  className="w-full min-h-12"
                  disabled={registerMutation.isPending}
                >
                  {registerMutation.isPending ? (
                    <>
                      <LoadingSpinner size="sm" className="mr-2" />
                      Criando conta...
                    </>
                  ) : (
                    'Criar Conta'
                  )}
                </Button>

                <p className="text-center text-xs text-gray-500">
                  Ao criar a conta, você concorda com os{' '}
                  <Link href="/termos" className="inline-block py-4 -my-4 text-blue-600 underline">Termos de uso</Link>{' '}
                  e a{' '}
                  <Link href="/privacidade" className="inline-block py-4 -my-4 text-blue-600 underline">Política de privacidade</Link>.
                </p>

                <div className="text-center text-sm text-gray-600">
                  Já tem uma conta?{' '}
                  <Link href="/login" className="inline-block py-4 -my-4 font-medium text-blue-600 hover:underline">
                    Fazer login
                  </Link>
                </div>
              </form>
            </Form>
          </CardContent>
        </Card>
        )}
      </div>
    </div>
  );
}

function RegisteredCard({ data }: { data: RegisterResponse }) {
  return (
    <Card className="w-full max-w-xl shadow-lg" role="status">
      <CardHeader className="items-center space-y-2 text-center">
        <CheckCircle2 className="mx-auto h-12 w-12 text-green-600" aria-hidden="true" />
        <CardTitle className="text-2xl font-bold">Recebemos seu cadastro</CardTitle>
        <CardDescription>
          {data.tenant.name ? <>A empresa <strong>{data.tenant.name}</strong> foi cadastrada.</> : 'Sua empresa foi cadastrada.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5 text-sm text-gray-700">
        <ol className="list-decimal space-y-2 pl-5">
          <li>A softV confere os dados e libera o acesso da sua empresa.</li>
          <li>Quando estiver liberado, entre com o e-mail e a senha que você acabou de criar.</li>
          {data.tenant.slug && (
            <li>
              Se o mesmo e-mail estiver em mais de uma empresa, use o identificador{' '}
              <code className="rounded bg-gray-100 px-1.5 py-0.5 font-mono">{data.tenant.slug}</code> no login.
            </li>
          )}
        </ol>
        <p>Quer agilizar a liberação? Fale com a gente pelo WhatsApp.</p>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button asChild className="min-h-12 flex-1">
            <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
              <MessageCircle className="mr-2 h-4 w-4" aria-hidden="true" />
              Falar no WhatsApp
            </a>
          </Button>
          <Button asChild variant="outline" className="min-h-12 flex-1">
            <Link href="/login">Ir para o login</Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
