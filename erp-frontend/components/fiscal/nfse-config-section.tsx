'use client';

import { useState } from 'react';
import { CheckCircle2, CircleAlert, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageLoading } from '@/components/ui/loading-spinner';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ErrorState } from '@/components/ui/states';
import {
  useNfseConfig,
  useNfseReadiness,
  useSaveNfseConfig,
  type NfseConfig,
  type NfseConfigInput,
  type NfseReadiness,
} from '@/hooks/use-nfse';
import { apiErrorMessage } from '@/hooks/use-service-orders';
import { nfseEnvironmentLabel } from '@/lib/labels';

const OP_SIMP = [
  { value: 1, label: 'Não optante pelo Simples Nacional' },
  { value: 2, label: 'MEI' },
  { value: 3, label: 'ME/EPP (Simples Nacional)' },
];
const REG_AP = [
  { value: 1, label: 'Tributos federais e ISS pelo Simples Nacional (DAS)' },
  { value: 2, label: 'Federais pelo Simples e ISS pela NFS-e (legislação municipal)' },
  { value: 3, label: 'Federais e ISS pela NFS-e (legislações próprias)' },
];

export function NfseReadinessCard({ readiness }: { readiness: NfseReadiness }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          Prontidão da NFS-e
          <Badge variant={readiness.ready ? 'default' : 'secondary'}>{readiness.ready ? 'Pronto' : 'Pendente'}</Badge>
          <Badge variant="outline">{nfseEnvironmentLabel(readiness.transmissionMode, readiness.environment)}</Badge>
        </CardTitle>
        <CardDescription>
          Município: {readiness.municipality.status === 'aderente_emissor_nacional'
            ? `${readiness.municipality.name} - Aderente ao emissor nacional`
            : 'Não verificado'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="space-y-2 text-sm">
          {readiness.checks.map((c) => (
            <li key={c.key} className="flex items-start gap-2">
              {c.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 text-green-600" />
                : c.blocking ? <XCircle className="mt-0.5 h-4 w-4 text-destructive" />
                : <CircleAlert className="mt-0.5 h-4 w-4 text-amber-600" />}
              <span>
                {c.label}
                {c.detail && <span className="block text-xs text-muted-foreground">{c.detail}</span>}
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function ConfigForm({ establishmentId, config }: { establishmentId: string; config: NfseConfig | null }) {
  const save = useSaveNfseConfig();
  const [env, setEnv] = useState(config?.environment ?? 'HOMOLOGATION');
  const [im, setIm] = useState(config?.municipalRegistration ?? '');
  const [cTribNac, setCTribNac] = useState(config?.defaultCTribNac ?? '');
  const [nbs, setNbs] = useState(config?.defaultCNbs ?? '');
  const [desc, setDesc] = useState(config?.defaultServiceDescription ?? '');
  const [opSimp, setOpSimp] = useState(config?.opSimpNac ?? 3);
  const [regAp, setRegAp] = useState(config?.regApTribSN ?? 1);
  const [issRetido, setIssRetido] = useState(config?.issRetido ?? false);
  const [aliq, setAliq] = useState(config?.aliquotaIss != null ? String(config.aliquotaIss) : '');
  const [serie, setSerie] = useState(config?.dpsSerie ?? '1');
  const [error, setError] = useState<string | null>(null);

  // Mirrors the DPS rules: MEI cannot retain ISS; the rate is only sent for Simples ME/EPP inside the DAS with retained ISS.
  const retainAllowed = opSimp !== 2;
  const aliqEnabled = opSimp === 3 && regAp === 1 && issRetido && retainAllowed;
  const aliqNum = Number(aliq.replace(',', '.'));
  const aliqInvalid = aliqEnabled && (!aliq || !(aliqNum >= 1.8 && aliqNum <= 5));
  const invalid =
    (im !== '' && !/^\d{1,15}$/.test(im)) ||
    (cTribNac !== '' && !/^\d{6}$/.test(cTribNac)) ||
    (nbs !== '' && !/^\d{9}$/.test(nbs)) ||
    !/^\d{1,5}$/.test(serie) ||
    aliqInvalid;

  const submit = () => {
    setError(null);
    const body: NfseConfigInput = { establishmentId, environment: env, opSimpNac: opSimp, issRetido: retainAllowed && issRetido, dpsSerie: serie };
    if (im) body.municipalRegistration = im;
    if (cTribNac) body.defaultCTribNac = cTribNac;
    if (nbs) body.defaultCNbs = nbs;
    if (desc) body.defaultServiceDescription = desc;
    if (opSimp === 3) body.regApTribSN = regAp;
    if (aliqEnabled) body.aliquotaIss = aliqNum;
    save.mutate(body, { onError: (e) => setError(apiErrorMessage(e, 'Regra tributária violada')) });
  };

  const num = <T extends number>(set: (v: T) => void) => (v: string) => set(Number(v) as T);

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="space-y-2">
        <Label>Ambiente</Label>
        <Select value={env} onValueChange={(v) => setEnv(v as typeof env)}>
          <SelectTrigger aria-label="Ambiente"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="HOMOLOGATION">Produção restrita (homologação)</SelectItem>
            <SelectItem value="PRODUCTION">Produção</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="nfse-im">Inscrição municipal (IM)</Label>
        <Input id="nfse-im" inputMode="numeric" value={im} onChange={(e) => setIm(e.target.value)} />
        <p className="text-xs text-muted-foreground">Somente dígitos, até 15.</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="nfse-ctribnac">Código de tributação nacional (cTribNac)</Label>
        <Input id="nfse-ctribnac" inputMode="numeric" maxLength={6} value={cTribNac} onChange={(e) => setCTribNac(e.target.value)} />
        <p className="text-xs text-muted-foreground">6 dígitos: item e subitem da LC 116 + desdobramento nacional.</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="nfse-nbs">NBS (opcional)</Label>
        <Input id="nfse-nbs" inputMode="numeric" maxLength={9} value={nbs} onChange={(e) => setNbs(e.target.value)} />
        <p className="text-xs text-muted-foreground">9 dígitos.</p>
      </div>
      <div className="space-y-2 md:col-span-2">
        <Label htmlFor="nfse-desc">Descrição padrão do serviço</Label>
        <Input id="nfse-desc" maxLength={500} value={desc} onChange={(e) => setDesc(e.target.value)} />
        <p className="text-xs text-muted-foreground">Usada quando a OS não tem descrição própria. Até 500 caracteres.</p>
      </div>
      <div className="space-y-2">
        <Label>Regime (Simples Nacional)</Label>
        <Select value={String(opSimp)} onValueChange={num(setOpSimp)}>
          <SelectTrigger aria-label="Regime Simples Nacional"><SelectValue /></SelectTrigger>
          <SelectContent>
            {OP_SIMP.map((o) => <SelectItem key={o.value} value={String(o.value)}>{o.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label>Regime de apuração (regApTribSN)</Label>
        <Select value={String(regAp)} onValueChange={num(setRegAp)} disabled={opSimp !== 3}>
          <SelectTrigger aria-label="Regime de apuração"><SelectValue /></SelectTrigger>
          <SelectContent>
            {REG_AP.map((o) => <SelectItem key={o.value} value={String(o.value)}>{o.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">Aplicável somente a ME/EPP.</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="nfse-iss-retido" className="flex items-center gap-2">
          <input
            id="nfse-iss-retido"
            type="checkbox"
            checked={retainAllowed && issRetido}
            disabled={!retainAllowed}
            onChange={(e) => setIssRetido(e.target.checked)}
          />
          ISS retido pelo tomador
        </Label>
        <p className="text-xs text-muted-foreground">MEI não pode ter ISS retido.</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="nfse-aliq">Alíquota ISS (%)</Label>
        <Input
          id="nfse-aliq"
          inputMode="decimal"
          disabled={!aliqEnabled}
          value={aliqEnabled ? aliq : ''}
          onChange={(e) => setAliq(e.target.value)}
          aria-invalid={aliqInvalid}
        />
        <p className="text-xs text-muted-foreground">
          Somente para ME/EPP com ISS retido no DAS: entre 1,8% e 5%.
        </p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="nfse-serie">Série da DPS</Label>
        <Input id="nfse-serie" inputMode="numeric" maxLength={5} value={serie} onChange={(e) => setSerie(e.target.value)} />
        <p className="text-xs text-muted-foreground">1 a 5 dígitos.</p>
      </div>
      {error && <p role="alert" className="text-sm text-destructive md:col-span-2">{error}</p>}
      <div className="md:col-span-2">
        <Button disabled={invalid || save.isPending} onClick={submit}>Salvar configuração de NFS-e</Button>
      </div>
    </div>
  );
}

export function NfseConfigSection({ establishmentId }: { establishmentId: string | null }) {
  const configQuery = useNfseConfig(establishmentId, !!establishmentId);
  const readiness = useNfseReadiness(establishmentId, !!establishmentId);

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>NFS-e</CardTitle>
          <CardDescription>Configuração de emissão de NFS-e (padrão nacional) do estabelecimento.</CardDescription>
        </CardHeader>
        <CardContent>
          {!establishmentId ? (
            <p className="text-sm text-muted-foreground">Selecione um estabelecimento na lista acima para configurar a NFS-e.</p>
          ) : configQuery.isLoading ? (
            <PageLoading />
          ) : configQuery.isError || !configQuery.data ? (
            <ErrorState message="Falha ao carregar a configuração de NFS-e." retry={() => configQuery.refetch()} />
          ) : (
            <ConfigForm
              key={`${establishmentId}-${configQuery.data.config ? 'saved' : 'new'}`}
              establishmentId={establishmentId}
              config={configQuery.data.config}
            />
          )}
        </CardContent>
      </Card>
      {establishmentId && readiness.data && <NfseReadinessCard readiness={readiness.data} />}
      {establishmentId && readiness.isError && <ErrorState message="Falha ao carregar a prontidão da NFS-e." retry={() => readiness.refetch()} />}
    </>
  );
}
