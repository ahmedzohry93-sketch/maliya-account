import { pageMeta } from "@/lib/route-meta";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { exportToExcel, exportToPDF, type Section } from "@/lib/export-utils";
import { DateRangeFields, ReportShell, StatementCard } from "@/components/report-shell";
import { isRootAccount, type AccountRow } from "@/lib/account-tree";
import { fiscalYearStart, today } from "@/lib/report-period";

export const Route = createFileRoute("/_app/equity-changes")({
  head: () => pageMeta("قائمة التغيرات في حقوق الملكية", "رصيد أول المدة والإضافات والتخفيضات وصافي الربح ورصيد آخر المدة لحقوق الملكية."),
  component: EquityChangesPage,
});

type Row = { id: string; code: string; name: string; opening: number; inc: number; dec: number; closing: number };

function EquityChangesPage() {
  const [from, setFrom] = useState(fiscalYearStart());
  const [to, setTo] = useState(today());

  const { data } = useQuery({
    queryKey: ["equity-changes", from, to],
    queryFn: async () => {
      const { data: accounts } = await supabase.from("accounts").select("id, code, name, type, parent_id").order("code");
      let q = supabase
        .from("journal_lines")
        .select("account_id, debit, credit, journal_entries!inner(status, entry_date)")
        .eq("journal_entries.status", "posted");
      if (to) q = q.lte("journal_entries.entry_date", to);
      const { data: lines } = await q;
      return { accounts: (accounts ?? []) as AccountRow[], lines: (lines ?? []) as any[] };
    },
  });

  const { rows, netOpening, netPeriod } = useMemo(() => {
    const accounts = data?.accounts ?? [];
    const type = new Map(accounts.map((a) => [a.id, a.type]));
    const hasChild = new Set(accounts.map((a) => a.parent_id).filter(Boolean) as string[]);
    const m = new Map<string, Row>();
    accounts
      .filter((a) => a.type === "equity" && !isRootAccount(a) && !hasChild.has(a.id))
      .forEach((a) => m.set(a.id, { id: a.id, code: a.code, name: a.name, opening: 0, inc: 0, dec: 0, closing: 0 }));
    let netOpening = 0, netPeriod = 0;
    (data?.lines ?? []).forEach((l) => {
      const before = from && l.journal_entries.entry_date < from;
      const credit = Number(l.credit) - Number(l.debit);
      const t = type.get(l.account_id);
      if (t === "revenue" || t === "expense") {
        if (before) netOpening += credit; else netPeriod += credit;
        return;
      }
      const r = m.get(l.account_id);
      if (!r) return;
      if (before) r.opening += credit;
      else { r.inc += Number(l.credit); r.dec += Number(l.debit); }
    });
    const rows = [...m.values()].map((r) => ({ ...r, closing: r.opening + r.inc - r.dec }))
      .filter((r) => Math.abs(r.opening) + r.inc + r.dec > 0.004);
    return { rows, netOpening, netPeriod };
  }, [data, from]);

  const sum = (k: keyof Row) => rows.reduce((s, r) => s + (r[k] as number), 0);
  const tot = {
    opening: sum("opening") + netOpening,
    inc: sum("inc") + Math.max(netPeriod, 0),
    dec: sum("dec") + Math.max(-netPeriod, 0),
  };
  const closing = tot.opening + tot.inc - tot.dec;
  const fmt = (n: number) => (Math.abs(n) < 0.005 ? "—" : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

  const headers = ["الكود", "البيان", "رصيد أول المدة", "إضافات", "تخفيضات / مسحوبات", "رصيد آخر المدة"];
  const sections = (): Section[] => [{
    title: "التغيرات في حقوق الملكية",
    headers,
    rows: [
      ...rows.map((r) => [r.code, r.name, r.opening, r.inc, r.dec, r.closing]),
      ["", netPeriod >= 0 ? "الأرباح المحتجزة / صافي ربح الفترة" : "الأرباح المحتجزة / صافي خسارة الفترة", netOpening, Math.max(netPeriod, 0), Math.max(-netPeriod, 0), netOpening + netPeriod],
    ],
    totals: ["", "إجمالي حقوق الملكية", tot.opening, tot.inc, tot.dec, closing],
  }];

  return (
    <ReportShell
      title="قائمة التغيرات في حقوق الملكية"
      subtitle={`عن الفترة من ${from || "..."} إلى ${to}`}
      onExcel={() => exportToExcel("equity-changes", "قائمة التغيرات في حقوق الملكية", sections())}
      onPdf={() => exportToPDF("equity-changes", "قائمة التغيرات في حقوق الملكية", sections())}
      filters={<DateRangeFields from={from} to={to} onFrom={setFrom} onTo={setTo} />}
    >
      <StatementCard>
        <div className="overflow-x-auto">
          <table className="rpt-table w-full text-[13px]">
            <thead>
              <tr>{headers.map((h) => <th key={h} className="px-2 py-1.5 text-start">{h}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="px-2 py-1 num">{r.code}</td>
                  <td className="px-2 py-1">{r.name}</td>
                  <td className="px-2 py-1 num">{fmt(r.opening)}</td>
                  <td className="px-2 py-1 num">{fmt(r.inc)}</td>
                  <td className="px-2 py-1 num">{fmt(r.dec)}</td>
                  <td className="px-2 py-1 num font-semibold">{fmt(r.closing)}</td>
                </tr>
              ))}
              <tr>
                <td className="px-2 py-1" />
                <td className="px-2 py-1">{netPeriod >= 0 ? "الأرباح المحتجزة / صافي ربح الفترة" : "الأرباح المحتجزة / صافي خسارة الفترة"}</td>
                <td className="px-2 py-1 num">{fmt(netOpening)}</td>
                <td className="px-2 py-1 num">{fmt(Math.max(netPeriod, 0))}</td>
                <td className="px-2 py-1 num">{fmt(Math.max(-netPeriod, 0))}</td>
                <td className="px-2 py-1 num font-semibold">{fmt(netOpening + netPeriod)}</td>
              </tr>
            </tbody>
            <tfoot>
              <tr className="font-bold">
                <td className="px-2 py-1.5" />
                <td className="px-2 py-1.5">إجمالي حقوق الملكية</td>
                <td className="px-2 py-1.5 num">{fmt(tot.opening)}</td>
                <td className="px-2 py-1.5 num">{fmt(tot.inc)}</td>
                <td className="px-2 py-1.5 num">{fmt(tot.dec)}</td>
                <td className="px-2 py-1.5 num">{fmt(closing)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </StatementCard>
    </ReportShell>
  );
}
