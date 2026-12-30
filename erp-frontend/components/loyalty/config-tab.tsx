'use client';

import { useState } from 'react';
import { useForm, useWatch, type FieldPath } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { MapPin } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';
import { JoinQrCard } from '@/components/loyalty/join-qr-card';
import { ModuleOff } from '@/components/loyalty/module-off';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { CurrencyInput } from '@/components/ui/currency-input';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { chargeFieldErrors } from '@/hooks/use-charges';
import { isModuleDisabled, useSaveProgram } from '@/hooks/use-loyalty';
import { apiErrorMessage } from '@/lib/api';
import type { ProgramInput, ProgramResponse } from '@/types/loyalty';

const int = (min: number, max: number) =>
  z.string().refine((v) => /^\d+$/.test(v) && Number(v) >= min && Number(v) <= max, `Informe um número de ${min} a ${max}`);
const coordinate = (limit: number) =>
  z.string().refine((v) => v === '' || Math.abs(Number(v.replace(',', '.'))) <= limit, `Informe um número entre -${limit} e ${limit}`);
const text = (max: number) => z.string().max(max, `Máximo de ${max} caracteres`);
const required = (max: number) => text(max).refine((v) => v.trim() !== '', 'Campo obrigatório');

const schema = z
  .object({
    name: required(60),
    logoUrl: text(500).refine((v) => v.trim() === '' || /^https:\/\/\S+\.\S+$/.test(v.trim()), 'Use um endereço que comece com https://'),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Cor inválida'),
    ruleType: z.enum(['per_visit', 'per_amount']),
    amountPerPointCents: z.number().int().max(1_000_000, 'Máximo de R$ 10.000,00'),
    goal: int(1, 1000),
    rewardDescription: required(120),
    redeemMode: z.enum(['reset', 'subtract']),
    lat: coordinate(90),
    lng: coordinate(180),
    radiusM: int(10, 1000),
    relevantText: text(80),
    contactText: text(200),
    termsText: text(1000),
  })
  .superRefine((v, ctx) => {
    if (v.ruleType === 'per_amount' && v.amountPerPointCents < 1)
      ctx.addIssue({ code: 'custom', path: ['amountPerPointCents'], message: 'Informe o valor por ponto' });
    if (!v.lat !== !v.lng)
      ctx.addIssue({ code: 'custom', path: [v.lat ? 'lng' : 'lat'], message: 'Preencha latitude e longitude' });
  });

type Values = z.infer<typeof schema>;

const toValues = (p: ProgramInput | null): Values => ({
  name: p?.name ?? '',
  logoUrl: p?.logoUrl ?? '',
  color: p?.color ?? '#000000',
  ruleType: p?.ruleType ?? 'per_visit',
  amountPerPointCents: p?.amountPerPointCents ?? 0,
  goal: String(p?.goal ?? 10),
  rewardDescription: p?.rewardDescription ?? '',
  redeemMode: p?.redeemMode ?? 'reset',
  lat: p?.lat?.toString() ?? '',
  lng: p?.lng?.toString() ?? '',
  radiusM: String(p?.radiusM ?? 100),
  relevantText: p?.relevantText ?? '',
  contactText: p?.contactText ?? '',
  termsText: p?.termsText ?? '',
});

const orNull = (v: string) => v.trim() || null;
const numberOrNull = (v: string) => (v ? Number(v.replace(',', '.')) : null);

const toInput = (v: Values): ProgramInput => ({
  ...v,
  logoUrl: orNull(v.logoUrl),
  amountPerPointCents: v.ruleType === 'per_amount' ? v.amountPerPointCents : null,
  goal: Number(v.goal),
  lat: numberOrNull(v.lat),
  lng: numberOrNull(v.lng),
  radiusM: Number(v.radiusM),
  relevantText: orNull(v.relevantText),
  contactText: orNull(v.contactText),
  termsText: orNull(v.termsText),
});

type TextName = 'name' | 'logoUrl' | 'goal' | 'rewardDescription' | 'lat' | 'lng' | 'radiusM' | 'relevantText' | 'contactText';

export function ConfigTab({ data }: { data: ProgramResponse }) {
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(data.program) });
  const save = useSaveProgram();
  const [locating, setLocating] = useState(false);
  const ruleType = useWatch({ control: form.control, name: 'ruleType' });

  const submit = form.handleSubmit((values) =>
    save.mutate(toInput(values), {
      onError: (error) => {
        const fields = Object.entries(chargeFieldErrors(error)).filter(([name]) => name in values);
        fields.forEach(([name, message]) => form.setError(name as FieldPath<Values>, { message }));
        if (!fields.length) toast.error(apiErrorMessage(error, 'Não foi possível salvar'));
      },
    }),
  );

  const locate = () => {
    // GAP: no contract state for a denied or unavailable location; toast.
    const fail = () => {
      setLocating(false);
      toast.error('Não foi possível obter a localização. Preencha manualmente.');
    };
    if (!navigator.geolocation) return fail();
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocating(false);
        form.setValue('lat', coords.latitude.toFixed(6), { shouldValidate: true });
        form.setValue('lng', coords.longitude.toFixed(6), { shouldValidate: true });
      },
      fail,
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  const field = (name: TextName, label: string, props?: React.ComponentProps<'input'>) => (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <Input className="h-11" {...props} {...field} />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );

  const radios = (name: 'ruleType' | 'redeemMode', label: string, options: [string, string][]) => (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel asChild>
            <span id={`${name}-label`}>{label}</span>
          </FormLabel>
          <RadioGroup value={field.value} onValueChange={field.onChange} aria-labelledby={`${name}-label`} className="gap-0">
            {options.map(([value, text]) => (
              <label key={value} className="flex min-h-11 items-center gap-3 text-sm">
                <RadioGroupItem value={value} />
                {text}
              </label>
            ))}
          </RadioGroup>
          <FormMessage />
        </FormItem>
      )}
    />
  );

  if (isModuleDisabled(save.error)) return <ModuleOff />;

  return (
    <div className="space-y-4">
      <Card>
        <CardContent>
          <Form {...form}>
            <form onSubmit={submit} className="space-y-4" noValidate>
              {field('name', 'Nome do programa')}
              {field('logoUrl', 'URL da logo (https)', { type: 'url', placeholder: 'https://' })}
              <FormField
                control={form.control}
                name="color"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Cor</FormLabel>
                    <FormControl>
                      <Input type="color" className="h-11 w-24 p-1" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              {radios('ruleType', 'Regra', [
                ['per_visit', '1 ponto por compra/atendimento'],
                ['per_amount', '1 ponto a cada R$ X'],
              ])}
              {ruleType === 'per_amount' && (
                <FormField
                  control={form.control}
                  name="amountPerPointCents"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Valor de X</FormLabel>
                      <FormControl>
                        <CurrencyInput
                          className="h-11"
                          ref={field.ref}
                          onBlur={field.onBlur}
                          value={(field.value ?? 0) / 100}
                          onValueChange={(v) => field.onChange(Math.round(v * 100))}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
              {field('goal', 'Meta (pontos)', { inputMode: 'numeric' })}
              {field('rewardDescription', 'Prêmio')}
              {radios('redeemMode', 'Ao resgatar', [
                ['reset', 'Zerar os pontos'],
                ['subtract', 'Descontar a meta'],
              ])}
              <div className="grid grid-cols-2 gap-3">
                {field('lat', 'Latitude', { inputMode: 'text' })}
                {field('lng', 'Longitude', { inputMode: 'text' })}
              </div>
              {field('radiusM', 'Raio (m)', { inputMode: 'numeric' })}
              <Button type="button" variant="outline" className="h-11 w-full" disabled={locating} onClick={locate}>
                <MapPin aria-hidden="true" />
                Usar minha localização
              </Button>
              {field('relevantText', 'Texto de proximidade', { maxLength: 80 })}
              {field('contactText', 'Contato', { maxLength: 200 })}
              <FormField
                control={form.control}
                name="termsText"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Regras</FormLabel>
                    <FormControl>
                      <textarea rows={4} maxLength={1000} className="w-full rounded-md border bg-transparent px-3 py-2 text-base md:text-sm" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <Button type="submit" className="h-12 w-full" disabled={save.isPending}>Salvar</Button>
            </form>
          </Form>
        </CardContent>
      </Card>
      {/* GAP: a tenant without a slug has no join link; the QR card is omitted. */}
      {data.program && data.slug && <JoinQrCard slug={data.slug} name={data.program.name} reward={data.program.rewardDescription} />}
    </div>
  );
}
