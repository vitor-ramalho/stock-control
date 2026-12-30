"use client";

import { formatCurrency } from "@/lib/currency";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import api from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageLoading } from "@/components/ui/loading-spinner";
import { ErrorState } from "@/components/ui/states";
import { AlertTriangle, ArrowDownCircle, ArrowUpCircle, DollarSign, Package, ShoppingCart } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import Link from "next/link";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import { useCurrentCashRegister } from "@/hooks/use-cash-register";
import { paymentMethodLabel } from "@/lib/labels";
import { salesByMethodEntries } from "@/components/cash-register/cash-summary-breakdown";
import { isLowStock } from "@/lib/stock";
import { useModules } from "@/hooks/use-modules";
import { useFinanceSummary } from "@/hooks/use-finance";
import { usePermissions } from "@/hooks/use-permissions";
import { useRestrictedProps } from "@/hooks/use-plan";

export default function DashboardPage() {
  const { isEnabled, isLoading: modulesLoading } = useModules();
  const router = useRouter();
  // Fidelidade-only tenant: go to the counter, and fire none of the sales/cash requests (they 403).
  const toLoyalty = isEnabled("fidelidade") && !isEnabled("pdv");
  const ready = !modulesLoading && !toLoyalty;
  useEffect(() => {
    if (toLoyalty) router.replace("/fidelidade");
  }, [toLoyalty, router]);
  const restrictedProps = useRestrictedProps();
  const todayStr = format(new Date(), "yyyy-MM-dd");
  const { canManageProducts: isManager } = usePermissions();
  const showFinance = isEnabled("financeiro") && isManager;
  const { data: finance } = useFinanceSummary(showFinance);
  // Same backend summary as the Caixa page, so both show the same drawer cash.
  const { data: cashRegister } = useCurrentCashRegister(ready);
  const {
    data: stats,
    isLoading,
    error,
  } = useQuery({
    queryKey: ["dashboard"],
    enabled: ready,
    queryFn: async () => {
      const today = new Date().toISOString().split("T")[0];

      const [salesResult, productsResult] = await Promise.allSettled([
        api.get("/sales", {
          params: { page: 1, limit: 100, startDate: today, endDate: today },
        }),
        api.get("/products"),
      ]);

      const salesData =
        salesResult.status === "fulfilled"
          ? salesResult.value.data
          : { data: [], total: 0 };

      const productsData =
        productsResult.status === "fulfilled" ? productsResult.value.data : [];

      const todaySalesList = Array.isArray(salesData?.data)
        ? salesData.data
        : Array.isArray(salesData)
          ? salesData
          : [];

      const todaySalesTotal = todaySalesList.reduce(
        (sum: number, sale: { total?: number | string }) =>
          sum + Number(sale.total || 0),
        0,
      );

      const lowStockProducts = (
        Array.isArray(productsData) ? productsData : []
      ).filter((product: { quantity?: number }) =>
        isLowStock(Number(product.quantity || 0)),
      );

      return {
        todaySales: {
          count:
            typeof salesData?.total === "number"
              ? salesData.total
              : todaySalesList.length,
          total: todaySalesTotal,
        },
        lowStockProducts,
      };
    },
  });

  if (!ready || isLoading) return <PageLoading />;
  if (error) return <ErrorState message="Falha ao carregar o painel" />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Painel</h1>
        <p className="text-muted-foreground">Visão geral do seu negócio</p>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {isEnabled("pdv") && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium">
                Vendas de Hoje
              </CardTitle>
              <ShoppingCart className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">
                {stats?.todaySales?.count || 0}
              </div>
              <p className="text-xs text-muted-foreground">
                {formatCurrency(stats?.todaySales?.total ?? 0)} em receita
              </p>
            </CardContent>
          </Card>
        )}

        {isEnabled("caixa") && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium">Caixa</CardTitle>
              <DollarSign className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              {cashRegister ? (
                <>
                  <div className="text-2xl font-bold">
                    {formatCurrency(cashRegister.summary.expectedCash)}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    em dinheiro na gaveta
                  </p>
                  {salesByMethodEntries(cashRegister.summary).map(
                    ([method, value]) => (
                      <p key={method} className="text-xs text-muted-foreground">
                        {paymentMethodLabel(method)}: {formatCurrency(value)}
                      </p>
                    ),
                  )}
                  <Badge variant="outline" className="text-green-600 mt-1">
                    Aberto
                  </Badge>
                </>
              ) : (
                <>
                  <div className="text-2xl font-bold">{formatCurrency(0)}</div>
                  <Badge variant="secondary">Fechado</Badge>
                </>
              )}
            </CardContent>
          </Card>
        )}

        {isEnabled("estoque") && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium">
                Estoque Baixo
              </CardTitle>
              <Package className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">
                {stats?.lowStockProducts?.length || 0}
              </div>
              <p className="text-xs text-muted-foreground">
                Produtos precisam de atenção
              </p>
            </CardContent>
          </Card>
        )}
      </div>

      {showFinance && finance && (
        <div className="grid gap-4 md:grid-cols-3">
          <Link href={`/financeiro?tab=pagar&status=aberto&dueFrom=${todayStr}&dueTo=${todayStr}`}>
            <Card className="h-full hover:bg-muted/50">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium">A pagar hoje</CardTitle>
                <ArrowUpCircle className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{formatCurrency(finance.payToday.sum)}</div>
                <p className="text-xs text-muted-foreground">{finance.payToday.count} {finance.payToday.count === 1 ? "título" : "títulos"}</p>
              </CardContent>
            </Card>
          </Link>
          <Link href={`/financeiro?tab=receber&status=aberto&dueFrom=${todayStr}&dueTo=${todayStr}`}>
            <Card className="h-full hover:bg-muted/50">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium">A receber hoje</CardTitle>
                <ArrowDownCircle className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{formatCurrency(finance.receiveToday.sum)}</div>
                <p className="text-xs text-muted-foreground">{finance.receiveToday.count} {finance.receiveToday.count === 1 ? "título" : "títulos"}</p>
              </CardContent>
            </Card>
          </Link>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium">Vencidos</CardTitle>
              <AlertTriangle className="h-4 w-4 text-red-600" />
            </CardHeader>
            <CardContent className="space-y-1">
              <Link href="/financeiro?tab=receber&status=vencido" className="block hover:underline">
                <span className="text-2xl font-bold">{finance.overdueReceive.count}</span>{" "}
                <span className="text-xs text-muted-foreground">a receber · {formatCurrency(finance.overdueReceive.sum)}</span>
              </Link>
              <Link href="/financeiro?tab=pagar&status=vencido" className="block hover:underline">
                <span className="text-2xl font-bold">{finance.overduePay.count}</span>{" "}
                <span className="text-xs text-muted-foreground">a pagar · {formatCurrency(finance.overduePay.sum)}</span>
              </Link>
            </CardContent>
          </Card>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Ações Rápidas</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {isEnabled("pdv") && (
              <Link href="/pos">
                <Button className="w-full" size="lg">
                  Abrir PDV
                </Button>
              </Link>
            )}
            {isEnabled("servicos") && (
              restrictedProps.disabled ? (
                <Button
                  {...restrictedProps}
                  variant={isEnabled("pdv") ? "outline" : "default"}
                  className="w-full"
                  size="lg"
                >
                  Nova OS
                </Button>
              ) : (
                <Link href="/servicos/nova">
                  <Button
                    variant={isEnabled("pdv") ? "outline" : "default"}
                    className="w-full"
                    size="lg"
                  >
                    Nova OS
                  </Button>
                </Link>
              )
            )}
            {isEnabled("estoque") && (
              <Link href="/products">
                <Button variant="outline" className="w-full" size="lg">
                  Produtos
                </Button>
              </Link>
            )}
            {isEnabled("caixa") && (
              <Link href="/cash">
                <Button variant="outline" className="w-full" size="lg">
                  Caixa
                </Button>
              </Link>
            )}
            {isEnabled("recorrencia") && (
              <Link href="/recorrencia">
                <Button variant="outline" className="w-full" size="lg">
                  Recorrência
                </Button>
              </Link>
            )}
            <Link href="/reports">
              <Button variant="outline" className="w-full" size="lg">
                Relatórios
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
