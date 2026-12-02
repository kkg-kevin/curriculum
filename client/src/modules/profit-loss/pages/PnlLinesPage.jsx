import { useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Trail } from "../components/nav";
import { useQuery } from "@tanstack/react-query";
import { FiExternalLink } from "react-icons/fi";
import { BRAND } from "../../../theme/brand";
import { PageHeader, WorkbenchStyles } from "../../../components/ui/Workbench";
import { KIND_LABELS, NO_RECORD, kshSigned, marginText, pnlApi, recordPath } from "../services/pnlApi";
import { Chips, Filters, LinesTable, PnlStyles, Profit, SearchBox, box, h2, muted, usePnlFilters } from "../components/kit";
import { BudgetCard } from "../components/BudgetParts";
import { BUDGET_RECORD_TYPES } from "../services/pnlApi";

// Every line behind a figure: one record of a programme (/profit-loss/p/:programme/r/:type/:id —
// id "none" for the programme's lines that name no single record), or a filtered list
// (/profit-loss/lines?programme=&side=&kind=).

export default function PnlLinesPage() {
  const route = useParams();
  const [params, setParams] = useSearchParams();
  const f = usePnlFilters();
  const programme = route.programme || params.get("programme") || "";
  const recordType = route.recordType && route.recordType !== "none" ? route.recordType : "";
  const recordId = route.recordId || "";
  const side = params.get("side") || "";
  const kind = params.get("kind") || "";
  // One record: every line of it, whatever programme the address came through (a TOT run's lines
  // are under Training even when opened from Bootcamps).
  const oneRecord = !!recordType && recordId && recordId !== "none";
  const query = { ...f.query, programme: oneRecord ? "" : programme, recordType, recordId, side, kind };
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["profit-loss", "lines", query],
    queryFn: () => pnlApi.lines(query),
    enabled: !!f.ready,
    staleTime: 30 * 1000,
  });
  const [q, setQ] = useState("");
  const [only, setOnly] = useState("");
  const allLines = data?.lines || [];
  const kindsHere = useMemo(() => [...new Set(allLines.map((l) => l.kind))], [allLines]);
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return allLines.filter((l) => !only || l.kind === only).filter((l) => words.every((w) => `${l.title} ${l.sub || ""} ${l.recordLabel || ""}`.toLowerCase().includes(w)));
  }, [allLines, q, only]);
  const summary = useQuery({ queryKey: ["profit-loss", "summary", f.query], queryFn: () => pnlApi.summary(f.query), enabled: !!f.ready, staleTime: 30 * 1000 });
  const programmeLabel = summary.data?.programmeList?.find((p) => p.key === programme)?.label;
  const title = data?.record?.label || (recordId === "none" ? NO_RECORD[programme] : null) || (kind ? KIND_LABELS[kind] : null) || programmeLabel || "All lines";
  const back = programme ? `/profit-loss/p/${programme}${f.keep}` : `/profit-loss${f.keep}`;
  const t = data?.totals;
  const path = recordType && recordId !== "none" ? recordPath(recordType, recordId) : null;

  return (
    <div className="pl">
      <PnlStyles />
      <WorkbenchStyles />
      <Trail steps={[
        { label: "Profit & loss", to: `/profit-loss${f.keep}` },
        ...(programme ? [{ label: programmeLabel || "Programme", to: back }] : []),
        { label: title },
      ]} />
      <PageHeader
        title={title}
        subtitle={[data?.record?.sub, programme && programmeLabel && title !== programmeLabel ? programmeLabel : null, kind && title !== KIND_LABELS[kind] ? KIND_LABELS[kind] : null].filter(Boolean).join(" · ") || null}
        actions={path ? <Link to={path} className="pl-btn"><FiExternalLink size={14} /> Open it</Link> : null}
      />
      <Filters f={f} hubs={summary.data?.hubs || []} exportParams={query} range={data ? { ...data.filters, allTime: f.filters.period === "all" } : null} />
      {isError && <div style={{ ...box, color: BRAND.danger }}>{error?.response?.data?.message || "The lines couldn't be loaded."}</div>}
      {t && (
        <section style={{ ...box, display: "flex", gap: 22, flexWrap: "wrap", alignItems: "baseline" }}>
          <Fig label="Money in" value={kshSigned(t.moneyIn)} />
          <Fig label="Costs" value={kshSigned(t.costs)} />
          <Fig label={t.profit < 0 ? "Loss" : "Profit"} value={<Profit value={t.profit} strong />} />
          <Fig label="Margin" value={marginText(t.margin)} />
        </section>
      )}
      {oneRecord && BUDGET_RECORD_TYPES.includes(recordType) && <BudgetCard type={recordType} id={recordId} />}
      <section style={{ ...box, padding: 0, overflow: "hidden" }}>
        <div style={{ padding: "16px 18px 6px" }}>
          <h2 style={h2}>{data ? `${data.lines.length}${data.truncated ? "+" : ""} ${data.lines.length === 1 ? "line" : "lines"}` : "Lines"}</h2>
          <p style={{ ...muted, margin: "3px 0 0" }}>Money in is shown with +, costs with −. Open a line to see the invoice, claim or booking it came from.</p>
          {!kind && (
            <div className="pl-seg" role="group" aria-label="Show" style={{ marginTop: 10 }}>
              {[["", "Everything"], ["in", "Money in"], ["out", "Costs"]].map(([k, l]) => (
                <button key={k} type="button" aria-pressed={side === k} onClick={() => { const next = new URLSearchParams(params); if (k) next.set("side", k); else next.delete("side"); setParams(next, { replace: true }); }}>{l}</button>
              ))}
            </div>
          )}
        </div>
        {allLines.length > 5 && (
          <div className="pl-tools" style={{ padding: "0 18px 12px" }}>
            {kindsHere.length > 1 && <Chips label="Kind" value={only} onChange={setOnly} options={[{ key: "", label: "Every kind", count: allLines.length }, ...kindsHere.map((k) => ({ key: k, label: KIND_LABELS[k] || k, count: allLines.filter((l) => l.kind === k).length }))]} />}
            <SearchBox value={q} onChange={setQ} placeholder="Search lines" />
          </div>
        )}
        {isLoading ? <p style={{ ...muted, padding: 16 }}>Loading…</p> : <LinesTable lines={shown} showRecord={!recordType && recordId !== "none"} empty={allLines.length ? "Nothing matches." : "Nothing in this period."} />}
      </section>
    </div>
  );
}

const Fig = ({ label, value }) => (
  <div>
    <div style={{ fontSize: 11, fontWeight: 800, textTransform: "uppercase", letterSpacing: ".05em", color: BRAND.muted }}>{label}</div>
    <div style={{ fontSize: 20, fontWeight: 900, marginTop: 3, fontVariantNumeric: "tabular-nums" }}>{value}</div>
  </div>
);
