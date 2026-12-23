'use client';

import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { LoadingSpinner } from '@/components/ui/loading-spinner';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SIMULATOR_MODES, isSerialSupported, type ScaleConfig } from '@/lib/scale/config';
import { ScaleDisconnectedError } from '@/lib/scale/reader';
import type { Frame } from '@/lib/scale/protocol';
import { formatQuantity } from '@/lib/stock';
import { useScaleStore } from '@/store/scale';
import { connectScale, forgetScalePort, markScaleDisconnected, selectScalePort } from '@/hooks/use-scale-connection';


const FRAME_LABEL: Record<Frame['status'], string> = {
  stable: 'Estável',
  unstable: 'Instável',
  zero: 'Zero',
  negative: 'Negativo',
  overload: 'Sobrecarga',
  invalid: 'Leitura inválida',
};

const TEST_SILENCE_MS = 10_000;

function OptionSelect<T extends string | number>({
  id, value, options, onChange,
}: { id: string; value: T; options: ReadonlyArray<readonly [T, string]>; onChange: (v: T) => void }) {
  return (
    <Select
      value={String(value)}
      onValueChange={(v) => onChange(options.find(([o]) => String(o) === v)![0])}
    >
      <SelectTrigger id={id} className="w-full"><SelectValue /></SelectTrigger>
      <SelectContent>
        {options.map(([o, label]) => <SelectItem key={String(o)} value={String(o)}>{label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return <div className="space-y-1"><Label htmlFor={id}>{label}</Label>{children}</div>;
}

/** Live reading: asks the scale every 500 ms; 10 s with no frame at all means wrong protocol/baud (AC5, 14). */
function useConnectionTest(active: boolean, stop: () => void) {
  const reader = useScaleStore((s) => s.reader);
  const [frame, setFrame] = useState<Frame | null>(null);
  const [noResponse, setNoResponse] = useState(false);

  useEffect(() => {
    if (!active || !reader) return;
    let cancelled = false;
    useScaleStore.getState().simulatorPort?.resetRead();
    (async () => {
      setFrame(null);
      setNoResponse(false);
      let lastFrameAt = Date.now();
      while (!cancelled) {
        try {
          const f = await reader.requestFrame(300);
          if (cancelled) return;
          if (f) {
            lastFrameAt = Date.now();
            setFrame(f);
          } else if (Date.now() - lastFrameAt >= TEST_SILENCE_MS) {
            setNoResponse(true);
            stop();
            return;
          }
        } catch (e) {
          if (e instanceof ScaleDisconnectedError) void markScaleDisconnected();
          stop();
          return;
        }
        await new Promise((r) => setTimeout(r, 500));
      }
    })();
    return () => { cancelled = true; };
  }, [active, reader, stop]);

  return { frame, noResponse };
}

export function ScaleSettingsDialog({ onClose }: { onClose: () => void }) {
  const saved = useScaleStore((s) => s.config);
  const status = useScaleStore((s) => s.status);
  const portLabel = useScaleStore((s) => s.portLabel);
  const setConfig = useScaleStore((s) => s.setConfig);
  const [draft, setDraft] = useState<ScaleConfig>(saved);
  const [testing, setTesting] = useState(false);
  const { frame, noResponse } = useConnectionTest(testing, () => setTesting(false));

  const supported = isSerialSupported();
  const unsupported = !supported && draft.protocol !== 'simulator';
  const patch = (p: Partial<ScaleConfig>) => setDraft((d) => ({ ...d, ...p }));
  const patchSim = (p: Partial<ScaleConfig['simulator']>) => setDraft((d) => ({ ...d, simulator: { ...d.simulator, ...p } }));

  const save = () => {
    setTesting(false);
    setConfig(draft);
    void connectScale();
  };

  const protocols: Array<readonly [ScaleConfig['protocol'], string]> = [
    ['off', 'Desligada'],
    ['toledo-filizola', 'Toledo / Filizola (ENQ → STX…ETX)'],
    ...((process.env.NODE_ENV !== 'production' || process.env.NEXT_PUBLIC_SCALE_SIMULATOR === '1') ? [['simulator', 'Simulador'] as const] : []),
  ];
  const serialFields = draft.protocol === 'toledo-filizola';
  const kg = frame?.status === 'stable' ? formatQuantity(frame.kg, 'KG') : '—';

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>Balança</DialogTitle>
          <DialogDescription>Configuração desta estação (fica salva neste computador).</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {unsupported && (
            <p role="alert" className="rounded-md border border-orange-200 bg-orange-50 p-3 text-sm text-orange-800">
              Este navegador/endereço não acessa a balança. Use Chrome ou Edge no computador, em https. O peso será digitado.
            </p>
          )}

          <Field id="scale-protocol" label="Protocolo">
            <OptionSelect id="scale-protocol" value={draft.protocol}
              options={unsupported ? protocols.filter(([p]) => p !== 'toledo-filizola') : protocols}
              onChange={(protocol) => patch({ protocol })} />
          </Field>

          {serialFields && !unsupported && (
            <div className="grid grid-cols-2 gap-3">
              <Field id="scale-baud" label="Velocidade (baud)">
                <OptionSelect id="scale-baud" value={draft.baudRate} options={[[2400, '2400'], [4800, '4800'], [9600, '9600']]} onChange={(baudRate) => patch({ baudRate })} />
              </Field>
              <Field id="scale-databits" label="Bits de dados">
                <OptionSelect id="scale-databits" value={draft.dataBits} options={[[8, '8'], [7, '7']]} onChange={(dataBits) => patch({ dataBits })} />
              </Field>
              <Field id="scale-parity" label="Paridade">
                <OptionSelect id="scale-parity" value={draft.parity} options={[['none', 'Nenhuma'], ['even', 'Par'], ['odd', 'Ímpar']]} onChange={(parity) => patch({ parity })} />
              </Field>
              <Field id="scale-stopbits" label="Stop bits">
                <OptionSelect id="scale-stopbits" value={draft.stopBits} options={[[1, '1'], [2, '2']]} onChange={(stopBits) => patch({ stopBits })} />
              </Field>
              <Field id="scale-decimals" label="Casas decimais do peso">
                <OptionSelect id="scale-decimals" value={draft.decimals} options={[[3, '3 (g)'], [2, '2 (10 g)']]} onChange={(decimals) => patch({ decimals })} />
              </Field>
            </div>
          )}

          {(process.env.NODE_ENV !== 'production' || process.env.NEXT_PUBLIC_SCALE_SIMULATOR === '1') && draft.protocol === 'simulator' && (
            <div className="grid grid-cols-2 gap-3 rounded-md border border-amber-300 bg-amber-50 p-3">
              <Field id="sim-weight" label="Peso simulado (kg)">
                <Input id="sim-weight" inputMode="decimal" defaultValue={String(draft.simulator.weightKg).replace('.', ',')}
                  onChange={(e) => {
                    const v = Number(e.target.value.replace(',', '.'));
                    if (v > 0 && v <= 99.999) patchSim({ weightKg: v });
                  }} />
              </Field>
              <Field id="sim-unstable" label="Leituras instáveis">
                <Input id="sim-unstable" type="number" min={0} max={20} value={draft.simulator.unstableReads}
                  onChange={(e) => patchSim({ unstableReads: Math.min(20, Math.max(0, Math.trunc(Number(e.target.value) || 0))) })} />
              </Field>
              <div className="col-span-2">
                <Field id="sim-mode" label="Modo">
                  <OptionSelect id="sim-mode" value={draft.simulator.mode} options={SIMULATOR_MODES.map((m) => [m, m] as const)} onChange={(mode) => patchSim({ mode })} />
                </Field>
              </div>
            </div>
          )}

          {draft.protocol !== 'off' && !unsupported && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={draft.autoRead} onChange={(e) => patch({ autoRead: e.target.checked })} />
              Ler o peso automaticamente ao adicionar produto em kg
            </label>
          )}

          {/* Connection state of the SAVED config */}
          {!unsupported && saved.protocol !== 'off' && (
            <div className="space-y-3 rounded-lg bg-muted p-4" aria-live="polite">
              {status === 'connecting' && <LoadingSpinner size="sm" text="Conectando…" />}
              {status === 'no-port' && <p className="text-sm">Nenhuma porta selecionada</p>}
              {status === 'disconnected' && <p className="text-sm text-destructive">Balança desconectada.</p>}
              {status === 'error-busy' && (
                <p role="alert" className="text-sm text-destructive">
                  Porta ocupada ou indisponível. Feche outros programas/abas que usam a balança.
                </p>
              )}
              {status === 'connected' && !testing && !noResponse && (
                <p className="text-sm">Conectada: {portLabel ?? 'Porta serial'}</p>
              )}
              {noResponse && (
                <p role="alert" className="text-sm text-destructive">
                  Balança não respondeu: confira protocolo e velocidade (baud).
                </p>
              )}
              {testing && (
                <div className="flex items-center justify-between">
                  <span className="text-3xl font-bold tabular-nums" data-testid="scale-test-weight">{kg}</span>
                  <Badge variant={frame?.status === 'stable' ? 'default' : 'secondary'}>
                    {frame ? FRAME_LABEL[frame.status] : 'Aguardando…'}
                  </Badge>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                {saved.protocol === 'toledo-filizola' && (status === 'no-port' || status === 'error-busy' || status === 'disconnected') && (
                  <Button type="button" onClick={() => void selectScalePort()}>
                    {status === 'no-port' ? 'Selecionar porta' : 'Selecionar outra porta'}
                  </Button>
                )}
                {(status === 'error-busy' || status === 'disconnected') && (
                  <Button type="button" variant="outline" onClick={() => void connectScale()}>Tentar novamente</Button>
                )}
                {status === 'connected' && (testing
                  ? <Button type="button" variant="outline" onClick={() => setTesting(false)}>Parar teste</Button>
                  : <Button type="button" variant="outline" onClick={() => setTesting(true)}>{noResponse ? 'Tentar novamente' : 'Testar conexão'}</Button>)}
                {status === 'connected' && saved.protocol === 'toledo-filizola' && saved.port && (
                  <Button type="button" variant="ghost" onClick={() => { setTesting(false); void forgetScalePort(); }}>Esquecer porta</Button>
                )}
              </div>
            </div>
          )}

          <div className="flex gap-2">
            <Button type="button" variant="outline" className="flex-1" onClick={onClose}>Fechar</Button>
            <Button type="button" className="flex-1" onClick={save} disabled={unsupported && draft.protocol !== 'off'}>Salvar</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
