import { useState, useEffect, useRef } from "react";
import {
  Download, Target, X, Play, Pause, CheckCircle2, RefreshCw, Coffee, Lock, Upload, Plus, Trash2, Code2, Flame, TrendingUp, TrendingDown, Pencil,
  Heart, Dumbbell, Brain, BookOpen, GraduationCap, Wallet, BedDouble, Droplets,
} from "lucide-react";
import { jsPDF } from "jspdf";
import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import {
  BarChart, Bar, LineChart, Line, XAxis, YAxis, Tooltip,
  ResponsiveContainer, Area, AreaChart, CartesianGrid, ReferenceLine,
} from "recharts";
import {
  useTasks, isDone, isOverdue, parseEffort, completedAtOf, minutesSpent, fmtMinutes, deriveQuadrant, toLocalInput,
  blockersOf, describeRule, RULE_TRIGGERS, PROJECT_COLORS,
  type AppTask, type TimeSession, type Timer, type Goal, type GoalKind, type Rule, type RuleAction, type RuleTrigger,
} from "./tarefas/context/TaskContext";
import { TaskDetailModal } from "./tarefas";
import { useTick } from "./tarefas/extras";
import { countLeaves, genId } from "./tarefas/utils/subtaskTree";
import { openBlob } from "./tarefas/utils/anexos";

const card = "rounded-xl p-3";
const cardStyle = { background: "var(--surface)", border: "1px solid var(--border)" };

// ── Helpers de período ────────────────────────────────────────────
const DAY = 864e5;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const startOfWeek = (d: Date) => { const s = startOfDay(d); s.setDate(s.getDate() - ((s.getDay() + 6) % 7)); return s; };
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const inRange = (iso: string | undefined, a: Date, b: Date) => {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return t >= a.getTime() && t < b.getTime();
};
const ddmm = (d: Date) => d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });

// Sessões fechadas + o cronômetro rodando agora
function liveSessions(sessions: TimeSession[], timer: Timer | null): TimeSession[] {
  return timer ? [...sessions, { id: "agora", taskId: timer.taskId, start: timer.start, end: new Date().toISOString() }] : sessions;
}
// Minutos registrados dentro de [a, b), opcionalmente só de algumas tarefas
function minutesIn(sessions: TimeSession[], a: Date, b: Date, only?: Set<string>) {
  let ms = 0;
  for (const s of sessions) {
    if (only && !only.has(s.taskId)) continue;
    const st = Math.max(new Date(s.start).getTime(), a.getTime());
    const en = Math.min(new Date(s.end).getTime(), b.getTime());
    if (en > st) ms += en - st;
  }
  return ms / 6e4;
}
const doneIn = (all: AppTask[], a: Date, b: Date) => all.filter(t => inRange(completedAtOf(t), a, b));

// Capacidade diária em horas (usada em Bem-estar e no Fechamento)
const CAP_KEY = "ordena-capacidade";
const loadCapacity = () => Number(localStorage.getItem(CAP_KEY)) || 8;

function Card({ title, sub, children, accent }: { title?: string; sub?: string; children: React.ReactNode; accent?: string }) {
  return (
    <div className={card} style={{ ...cardStyle, ...(accent ? { borderColor: accent } : {}) }}>
      {title && <p className="text-[13px] font-semibold" style={{ color: "var(--text)" }}>{title}</p>}
      {sub && <p className="text-[11px] mb-2" style={{ color: "var(--tertiary)" }}>{sub}</p>}
      {!sub && title && <div className="h-2" />}
      {children}
    </div>
  );
}
const chipStyle = (on: boolean) => on ? { background: "var(--accent)", color: "#fff" } : { border: "1px solid var(--border)", color: "var(--sub)" };
const inputCls = "text-[13px] px-2.5 py-2 rounded-lg outline-none";
const inputStyle = { background: "var(--sunken)", border: "1px solid var(--border)", color: "var(--text)" };
const useChartColors = (isDark: boolean) => ({
  grid: isDark ? "#273140" : "#DEE5ED",
  tick: { fontSize: 10, fill: isDark ? "#93A0B1" : "#566273" },
  tooltip: { backgroundColor: isDark ? "#151C27" : "#fff", border: `1px solid ${isDark ? "#273140" : "#DEE5ED"}`, borderRadius: 8, fontSize: 11 },
});

function Delta({ now, before }: { now: number; before: number }) {
  if (now === before) return <span className="text-[11px]" style={{ color: "var(--tertiary)" }}>igual</span>;
  const up = now > before;
  const pct = before ? Math.round(((now - before) / before) * 100) : null;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span className="text-[11px] inline-flex items-center gap-0.5" style={{ color: up ? "var(--success)" : "var(--critical)" }}>
      <Icon size={11} /> {pct === null ? `+${now - before}` : `${up ? "+" : ""}${pct}%`}
    </span>
  );
}

// ── Detalhe ao tocar/passar o mouse numa coluna ───────────────────
type DetailItem = { title: string; meta: string; color?: string };
type TipPayload = readonly { name?: string | number; value?: unknown; color?: string }[];
const fmtHour = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const fmtDayHour = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

// Balão do gráfico: valores da coluna e as primeiras tarefas dela
function ChartTip({ active, label, payload, items, style }: {
  active?: boolean; label?: string | number; payload?: TipPayload; items?: DetailItem[]; style: React.CSSProperties;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div style={{ ...style, padding: "6px 8px", maxWidth: 210, color: "var(--text)" }}>
      <p className="font-semibold mb-0.5">{label}</p>
      {payload.map(p => <p key={String(p.name)} style={{ color: p.color }}>{p.name}: {String(p.value)}</p>)}
      {items?.slice(0, 3).map((it, i) => <p key={i} className="truncate opacity-80">• {it.title}</p>)}
      {items && items.length > 3 && <p className="opacity-60">+{items.length - 3} · toque para ver</p>}
    </div>
  );
}

// Lista completa da coluna tocada, embaixo do gráfico
function DetailPanel({ label, items, onClose }: { label: string; items: DetailItem[]; onClose: () => void }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, 8);
  return (
    <div className="mt-2 rounded-lg p-2.5" style={{ background: "var(--sunken)" }}>
      <div className="flex items-center justify-between mb-1">
        <p className="text-[12px] font-semibold" style={{ color: "var(--text)" }}>{label} · {items.length} {items.length === 1 ? "item" : "itens"}</p>
        <button aria-label="Fechar detalhe" onClick={onClose} style={{ color: "var(--tertiary)" }}><X size={14} /></button>
      </div>
      {items.length === 0 && <p className="text-[11px]" style={{ color: "var(--sub)" }}>Nada neste período.</p>}
      {shown.map((it, i) => (
        <div key={i} className="flex items-center gap-2 py-1" style={{ borderTop: i ? "1px solid var(--border)" : undefined }}>
          <span className="w-1.5 h-1.5 rounded-full flex-none" style={{ background: it.color ?? "var(--accent)" }} />
          <span className="text-[12px] flex-1 truncate" style={{ color: "var(--text)" }}>{it.title}</span>
          <span className="text-[10px] font-mono flex-none" style={{ color: "var(--tertiary)" }}>{it.meta}</span>
        </div>
      ))}
      {items.length > 8 && (
        <button onClick={() => setAll(a => !a)} className="text-[11px] font-semibold mt-1" style={{ color: "var(--accent)" }}>
          {all ? "Mostrar menos" : `Ver todos (${items.length})`}
        </button>
      )}
    </div>
  );
}

// Toque/clique numa coluna: descobre qual pela posição dentro da área do gráfico (a grade).
// No celular o toque não ativa o estado do Recharts, então a conta é feita aqui.
// "point" = gráfico de linha/área (pontos nas bordas); senão barras (faixas iguais).
function TapArea({ labels, point, onPick, children }: { labels: string[]; point?: boolean; onPick: (l: string) => void; children: React.ReactNode }) {
  const pick = (e: React.MouseEvent<HTMLDivElement>) => {
    const g = e.currentTarget.querySelector(".recharts-cartesian-grid");
    if (!g || !labels.length) return;
    const r = g.getBoundingClientRect();
    const f = (e.clientX - r.left) / r.width;
    if (f < -0.05 || f > 1.05) return;
    const n = labels.length;
    const i = point ? Math.round(Math.min(1, Math.max(0, f)) * (n - 1)) : Math.min(n - 1, Math.max(0, Math.floor(f * n)));
    onPick(labels[i]);
  };
  return <div onClick={pick} className="cursor-pointer">{children}</div>;
}

// ── Painel de produtividade (US15) ────────────────────────────────
type Period = "7d" | "30d" | "3m" | "6m";
const PERIODS: [Period, string][] = [["7d", "7 dias"], ["30d", "30 dias"], ["3m", "3 meses"], ["6m", "6 meses"]];
function buckets(period: Period) {
  const now = new Date();
  if (period === "7d" || period === "30d") {
    const n = period === "7d" ? 7 : 30;
    const d0 = startOfDay(now);
    return Array.from({ length: n }, (_, i) => {
      const a = addDays(d0, i - n + 1);
      const label = i === n - 1 ? "Hoje" : n === 7 ? a.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "") : ddmm(a);
      return { label, a, b: addDays(a, 1) };
    });
  }
  if (period === "3m") {
    const w0 = startOfWeek(now);
    return Array.from({ length: 13 }, (_, i) => {
      const a = addDays(w0, (i - 12) * 7);
      return { label: ddmm(a), a, b: addDays(a, 7) };
    });
  }
  return Array.from({ length: 6 }, (_, i) => {
    const a = new Date(now.getFullYear(), now.getMonth() - 5 + i, 1);
    return { label: a.toLocaleDateString("pt-BR", { month: "short" }).replace(".", ""), a, b: new Date(a.getFullYear(), a.getMonth() + 1, 1) };
  });
}
const PERIOD_KEY = "ordena-painel-periodo";
const WEEKDAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

export function BiSection({ isDark }: { isDark: boolean }) {
  const { tasks, archivedTasks, sessions, timer } = useTasks();
  const all = [...tasks, ...archivedTasks];
  const [period, setPeriodRaw] = useState<Period>(() => (localStorage.getItem(PERIOD_KEY) as Period) || "30d");
  const [selBar, setSelBar] = useState<string | null>(null);
  const [selHours, setSelHours] = useState<string | null>(null);
  const setPeriod = (p: Period) => { setPeriodRaw(p); setSelBar(null); setSelHours(null); localStorage.setItem(PERIOD_KEY, p); };
  const c = useChartColors(isDark);
  const live = liveSessions(sessions, timer);
  const now = new Date();
  const titleOf = (id: string) => all.find(t => t.id === id);

  const pct = (n: number) => (tasks.length ? `${Math.round((n / tasks.length) * 100)}%` : "—");
  const avgEffort = tasks.length ? tasks.reduce((h, t) => h + parseEffort(t.effort), 0) / tasks.length : 0;
  const kpis = [
    { label: "Taxa de conclusão", value: pct(tasks.filter(isDone).length), color: "var(--accent)" },
    { label: "Esforço médio", value: `${avgEffort.toFixed(1)}h`, color: "var(--success)" },
    { label: "Índice de atraso", value: pct(tasks.filter(isOverdue).length), color: "var(--critical)" },
  ];

  const bs = buckets(period);
  // prazo caiu no período e foi concluída depois dele (ou ainda está aberta e já venceu)
  const lateIn = (a: Date, b: Date) => all.filter(t => {
    if (!inRange(t.dueDate, a, b)) return false;
    const due = new Date(t.dueDate).getTime();
    const cAt = completedAtOf(t);
    return cAt ? new Date(cAt).getTime() > due : due < Date.now();
  });
  const sessionsIn = (a: Date, b: Date) => live.filter(s => new Date(s.end) > a && new Date(s.start) < b);
  const data = bs.map(({ label, a, b }) => ({
    label,
    concluidas: doneIn(all, a, b).length,
    atrasadas: lateIn(a, b).length,
    horas: +(minutesIn(live, a, b) / 60).toFixed(1),
  }));
  const anyHours = data.some(d => d.horas > 0);

  // Detalhes de cada coluna: tarefas concluídas/atrasadas e sessões do cronômetro
  const barItems = (label: string): DetailItem[] => {
    const bk = bs.find(x => x.label === label);
    if (!bk) return [];
    const done = doneIn(all, bk.a, bk.b).sort((x, y) => completedAtOf(y)!.localeCompare(completedAtOf(x)!))
      .map(t => ({ title: t.title, meta: `✓ ${fmtDayHour(completedAtOf(t)!)}`, color: PROJECT_COLORS[t.project] }));
    const late = lateIn(bk.a, bk.b).map(t => ({ title: t.title, meta: `atrasou · prazo ${fmtDayHour(t.dueDate)}`, color: "#E4706A" }));
    return [...late, ...done];
  };
  const hourItems = (label: string): DetailItem[] => {
    const bk = bs.find(x => x.label === label);
    if (!bk) return [];
    return sessionsIn(bk.a, bk.b).sort((x, y) => y.start.localeCompare(x.start)).map(s => {
      const t = titleOf(s.taskId);
      const min = (new Date(s.end).getTime() - new Date(s.start).getTime()) / 6e4;
      return { title: t?.title ?? "Tarefa excluída", meta: `${fmtDayHour(s.start)}–${fmtHour(s.end)} · ${fmtMinutes(min)}`, color: t ? PROJECT_COLORS[t.project] : undefined };
    });
  };

  const w0 = startOfWeek(now);
  const m0 = new Date(now.getFullYear(), now.getMonth(), 1);
  const cmp = [
    { label: "Esta semana", now: doneIn(all, w0, addDays(w0, 7)).length, before: doneIn(all, addDays(w0, -7), w0).length, vs: "na semana passada" },
    { label: "Este mês", now: doneIn(all, m0, addDays(now, 1)).length, before: doneIn(all, new Date(m0.getFullYear(), m0.getMonth() - 1, 1), m0).length, vs: "no mês passado" },
  ];

  const range = { a: bs[0].a, b: bs[bs.length - 1].b };
  const byCat = Object.entries(doneIn(all, range.a, range.b).reduce<Record<string, number>>((acc, t) => {
    acc[t.project] = (acc[t.project] ?? 0) + 1; return acc;
  }, {})).sort((x, y) => y[1] - x[1]);
  const maxCat = Math.max(1, ...byCat.map(([, n]) => n));

  // Horário de pico: minutos de foco por hora do dia e conclusões por dia da semana, no período
  const byHour = Array(24).fill(0) as number[];
  for (const s of sessionsIn(range.a, range.b)) {
    for (let t = new Date(s.start).getTime(); t < new Date(s.end).getTime(); t += 5 * 6e4) byHour[new Date(t).getHours()] += 5;
  }
  let peak = -1, peakV = 0;
  for (let h = 0; h < 23; h++) if (byHour[h] + byHour[h + 1] > peakV) { peakV = byHour[h] + byHour[h + 1]; peak = h; }
  const byWeekday = Array(7).fill(0) as number[];
  doneIn(all, range.a, range.b).forEach(t => { byWeekday[new Date(completedAtOf(t)!).getDay()]++; });
  const bestDay = byWeekday.indexOf(Math.max(...byWeekday));
  const maxHour = Math.max(1, ...byHour);

  const tipStyle = c.tooltip;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        {kpis.map(k => (
          <div key={k.label} className="rounded-xl p-2.5" style={cardStyle}>
            <p className="text-base font-bold" style={{ color: k.color }}>{k.value}</p>
            <p className="text-[10px] leading-tight" style={{ color: "var(--sub)" }}>{k.label}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2">
        {cmp.map(x => (
          <div key={x.label} className="rounded-xl p-3" style={cardStyle}>
            <p className="text-[11px]" style={{ color: "var(--sub)" }}>{x.label}</p>
            <p className="text-xl font-bold" style={{ color: "var(--text)" }}>{x.now} <span className="text-[11px] font-normal" style={{ color: "var(--tertiary)" }}>concluídas</span></p>
            <p className="text-[11px]" style={{ color: "var(--tertiary)" }}><Delta now={x.now} before={x.before} /> vs {x.before} {x.vs}</p>
          </div>
        ))}
      </div>

      <div>
        <p className="text-[11px] mb-1 px-1" style={{ color: "var(--sub)" }}>Ver os últimos</p>
        <div className="grid grid-cols-4 gap-1.5">
          {PERIODS.map(([k, l]) => (
            <button key={k} onClick={() => setPeriod(k)} className="text-[12px] font-medium py-1.5 rounded-full" style={chipStyle(period === k)}>{l}</button>
          ))}
        </div>
      </div>

      <Card title="Concluídas e atrasadas" sub="Toque numa coluna para ver as tarefas e os horários.">
        <TapArea labels={data.map(d => d.label)} onPick={setSelBar}>
        <ResponsiveContainer width="100%" height={150}>
          <BarChart data={data} margin={{ top: 0, right: 0, left: -24, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={c.grid} />
            <XAxis dataKey="label" tick={c.tick} interval="preserveStartEnd" />
            <YAxis allowDecimals={false} tick={c.tick} />
            <Tooltip cursor={{ fill: isDark ? "#ffffff10" : "#00000008" }}
              content={p => <ChartTip active={p.active} label={p.label} payload={p.payload} items={p.label != null ? barItems(String(p.label)) : []} style={tipStyle} />} />
            <Bar dataKey="concluidas" fill="#4C77E8" radius={[4, 4, 0, 0]} name="Concluídas" />
            <Bar dataKey="atrasadas" fill="#E4706A" radius={[4, 4, 0, 0]} name="Atrasadas" />
          </BarChart>
        </ResponsiveContainer>
        </TapArea>
        {selBar && <DetailPanel key={selBar} label={selBar} items={barItems(selBar)} onClose={() => setSelBar(null)} />}
      </Card>

      <Card title="Horas registradas" sub={anyHours ? "Tempo marcado no cronômetro. Toque num ponto para ver as sessões." : "Use o cronômetro no detalhe da tarefa para ver suas horas aqui."}>
        {anyHours && (
          <>
            <TapArea labels={data.map(d => d.label)} point onPick={setSelHours}>
            <ResponsiveContainer width="100%" height={120}>
              <AreaChart data={data} margin={{ top: 0, right: 0, left: -24, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={c.grid} />
                <XAxis dataKey="label" tick={c.tick} interval="preserveStartEnd" />
                <YAxis tick={c.tick} />
                <Tooltip content={p => <ChartTip active={p.active} label={p.label} payload={p.payload} items={p.label != null ? hourItems(String(p.label)) : []} style={tipStyle} />} />
                <Area type="monotone" dataKey="horas" stroke="#4FAF83" fill="#4FAF8330" name="Horas" />
              </AreaChart>
            </ResponsiveContainer>
            </TapArea>
            {selHours && <DetailPanel key={selHours} label={selHours} items={hourItems(selHours)} onClose={() => setSelHours(null)} />}
          </>
        )}
      </Card>

      {peak >= 0 && (
        <Card title="Seu horário de pico" sub="Quando você mais registra tempo de foco no período.">
          <p className="text-[13px]" style={{ color: "var(--text)" }}>
            Você rende mais entre <b style={{ color: "var(--accent)" }}>{peak}h e {peak + 2}h</b>
            {byWeekday[bestDay] > 0 && <> e conclui mais tarefas às <b style={{ color: "var(--success)" }}>{WEEKDAYS[bestDay]}s</b></>}.
            Deixe as tarefas difíceis para esse horário.
          </p>
          <div className="flex items-end gap-[2px] h-12 mt-2">
            {byHour.map((v, h) => (
              <div key={h} className="flex-1 rounded-t-sm" title={`${h}h · ${fmtMinutes(v)}`}
                style={{ height: `${Math.max(4, (v / maxHour) * 100)}%`, background: h === peak || h === peak + 1 ? "var(--accent)" : "var(--border)" }} />
            ))}
          </div>
          <div className="flex justify-between text-[9px] font-mono mt-0.5" style={{ color: "var(--tertiary)" }}><span>0h</span><span>6h</span><span>12h</span><span>18h</span><span>23h</span></div>
        </Card>
      )}

      <Heatmap all={all} />

      <Card title="Concluídas por categoria" sub={`No período (${ddmm(range.a)} a ${ddmm(addDays(range.b, -1))}).`}>
        {byCat.length === 0 && <p className="text-[12px]" style={{ color: "var(--sub)" }}>Nada concluído no período.</p>}
        {byCat.map(([p, n]) => (
          <div key={p} className="flex items-center gap-2 py-1">
            <span className="text-[12px] w-24 truncate" style={{ color: "var(--text)" }}>{p}</span>
            <div className="flex-1 h-2 rounded-full overflow-hidden" style={{ background: "var(--sunken)" }}>
              <div className="h-full rounded-full" style={{ width: `${(n / maxCat) * 100}%`, background: PROJECT_COLORS[p] ?? "var(--accent)" }} />
            </div>
            <span className="text-[12px] font-mono w-6 text-right" style={{ color: "var(--sub)" }}>{n}</span>
          </div>
        ))}
      </Card>
    </div>
  );
}

// Mapa de calor: 26 semanas de tarefas concluídas, um quadradinho por dia (toque para ver o dia)
function Heatmap({ all }: { all: AppTask[] }) {
  const [sel, setSel] = useState<number | null>(null);
  const today = startOfDay(new Date());
  const start = addDays(startOfWeek(today), -25 * 7);
  const days = Math.round((addDays(today, 1).getTime() - start.getTime()) / DAY);
  const counts = Array(days).fill(0) as number[];
  for (const t of all) {
    const c = completedAtOf(t);
    if (!c) continue;
    const i = Math.floor((startOfDay(new Date(c)).getTime() - start.getTime()) / DAY);
    if (i >= 0 && i < days) counts[i]++;
  }
  const max = Math.max(1, ...counts);
  const total = counts.reduce((s, n) => s + n, 0);
  let streak = 0;
  for (let i = days - 1; i >= 0; i--) { if (counts[i]) streak++; else if (i === days - 1) continue; else break; }
  const selDay = sel !== null ? addDays(start, sel) : null;
  const selTasks = selDay ? doneIn(all, selDay, addDays(selDay, 1)) : [];

  return (
    <Card title="Seus 6 meses" sub={`${total} tarefas concluídas · sequência atual de ${streak} dia${streak === 1 ? "" : "s"}. Toque num dia.`}>
      <div className="grid grid-rows-7 grid-flow-col gap-[2px]" style={{ gridAutoColumns: "1fr" }}>
        {counts.map((n, i) => (
          <button key={i} aria-label={`${addDays(start, i).toLocaleDateString("pt-BR")}: ${n} concluída(s)`} onClick={() => setSel(sel === i ? null : i)}
            className="aspect-square rounded-[2px]"
            style={{ background: n ? "var(--success)" : "var(--sunken)", opacity: n ? 0.3 + 0.7 * (n / max) : 1, outline: sel === i ? "1.5px solid var(--text)" : undefined }} />
        ))}
      </div>
      <div className="flex items-center justify-end gap-1 mt-1.5 text-[9px]" style={{ color: "var(--tertiary)" }}>
        menos {[0, 0.35, 0.6, 1].map(o => <span key={o} className="w-2 h-2 rounded-[2px]" style={{ background: o ? "var(--success)" : "var(--sunken)", opacity: o || 1 }} />)} mais
      </div>
      {selDay && (
        <DetailPanel key={sel} label={selDay.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" })}
          items={selTasks.map(t => ({ title: t.title, meta: fmtHour(completedAtOf(t)!), color: PROJECT_COLORS[t.project] }))} onClose={() => setSel(null)} />
      )}
    </Card>
  );
}

// ── Cronograma Gantt (US17) ───────────────────────────────────────
// Cada tarefa aberta vira uma barra que começa quando ela pode começar (hoje, ou no prazo da dependência
// que termina por último) e vai até o prazo. Tocar na barra abre a tarefa.
const DAY_W = 34;
export function GanttSection({ isDark }: { isDark: boolean }) {
  const { tasks } = useTasks();
  const [openId, setOpenId] = useState<string | null>(null);
  const [project, setProject] = useState<string | null>(null);
  const today = new Date(new Date().toDateString());
  const dayIdx = (iso: string) => Math.floor((new Date(new Date(iso).toDateString()).getTime() - today.getTime()) / 864e5);

  const open = tasks.filter(t => !isDone(t) && (!project || t.project === project));
  const rows = open.map(t => {
    const deps = tasks.filter(d => t.dependsOn?.includes(d.id) && !isDone(d));
    const startDay = Math.max(0, ...deps.map(d => dayIdx(d.dueDate)));
    const endDay = dayIdx(t.dueDate);
    return { t, deps, start: Math.min(startDay, Math.max(endDay, 0)), end: endDay };
  }).sort((a, b) => a.start - b.start || a.end - b.end);
  const days = Math.min(60, Math.max(14, ...rows.map(r => r.end + 2)));
  const projects = [...new Set(tasks.filter(t => !isDone(t)).map(t => t.project))];
  const openTask = tasks.find(t => t.id === openId);
  const chipStyle = (on: boolean) => on ? { background: "var(--accent)", color: "#fff" } : { border: "1px solid var(--border)", color: "var(--sub)" };

  return (
    <div className="space-y-3">
      <div className="flex gap-1.5 overflow-x-auto scrollbar-hide">
        {[null, ...projects].map(p => (
          <button key={p ?? "todos"} onClick={() => setProject(p)} className="flex-none text-[11px] font-medium px-2.5 py-1 rounded-full" style={chipStyle(project === p)}>
            {p ?? "Todas"}
          </button>
        ))}
      </div>
      <div className={card} style={cardStyle}>
        {rows.length === 0 && <p className="text-[12px] py-2" style={{ color: "var(--sub)" }}>Nenhuma tarefa em aberto.</p>}
        {rows.length > 0 && (
          <div className="flex">
            <div className="w-28 flex-none pt-6">
              {rows.map(({ t }) => (
                <button key={t.id} onClick={() => setOpenId(t.id)} className="h-9 w-full text-left pr-2 flex items-center">
                  <span className="text-[11px] font-medium truncate" style={{ color: "var(--text)" }}>{t.title}</span>
                </button>
              ))}
            </div>
            <div className="flex-1 overflow-x-auto scrollbar-hide">
              <div style={{ width: days * DAY_W }} className="relative">
                <div className="flex h-6">
                  {Array.from({ length: days }, (_, i) => {
                    const d = new Date(today.getTime() + i * 864e5);
                    return (
                      <div key={i} style={{ width: DAY_W, color: i === 0 ? "var(--accent)" : "var(--tertiary)" }} className="flex-none text-center text-[9px] font-mono leading-tight">
                        {i === 0 ? "Hoje" : d.toLocaleDateString("pt-BR", { weekday: "narrow" })}<br />{d.getDate()}
                      </div>
                    );
                  })}
                </div>
                {rows.map(({ t, deps, start, end }) => {
                  const late = end < 0;
                  const left = start * DAY_W;
                  const width = Math.max(1, (late ? 1 : end - start + 1)) * DAY_W - 4;
                  return (
                    <div key={t.id} className="h-9 relative" style={{ borderTop: "1px solid var(--border)" }}>
                      <button onClick={() => setOpenId(t.id)} aria-label={`${t.title}: prazo ${new Date(t.dueDate).toLocaleDateString("pt-BR")}`}
                        className="absolute top-1.5 bottom-1.5 rounded-md flex items-center gap-1 px-1.5 text-white text-[10px] font-semibold overflow-hidden"
                        style={{ left: left + 2, width, background: PROJECT_COLORS[t.project] ?? "var(--accent)", opacity: deps.length ? 0.6 : 0.9, outline: late ? "2px solid var(--critical)" : undefined }}>
                        {deps.length > 0 && <Lock size={10} className="flex-none" />}
                        <span className="truncate">{late ? "Atrasada" : t.effort || ""}</span>
                      </button>
                    </div>
                  );
                })}
                <div className="absolute top-6 bottom-0 w-px" style={{ left: DAY_W / 2, background: "var(--accent)", opacity: 0.4 }} />
              </div>
            </div>
          </div>
        )}
      </div>
      {rows.some(r => r.deps.length) && (
        <div className={card} style={cardStyle}>
          <p className="text-[13px] font-semibold mb-1" style={{ color: "var(--text)" }}>Dependências</p>
          {rows.filter(r => r.deps.length).map(({ t, deps }) => (
            <p key={t.id} className="text-[12px] py-1" style={{ color: "var(--sub)" }}>
              {deps.map(d => d.title).join(", ")} <span style={{ color: "var(--accent)" }}>→</span> <span style={{ color: "var(--text)" }}>{t.title}</span>
            </p>
          ))}
        </div>
      )}
      <p className="text-[11px] px-1" style={{ color: "var(--tertiary)" }}>
        A barra vai de quando a tarefa pode começar até o prazo. Barras com cadeado esperam outra tarefa terminar; as com contorno vermelho estão atrasadas. Arraste para o lado para ver mais dias.
      </p>
      {openTask && <TaskDetailModal task={openTask} isDark={isDark} onClose={() => setOpenId(null)} />}
    </div>
  );
}

// ── Tempo e estimativas (US16) ────────────────────────────────────
const clock = (min: number) => {
  const s = Math.floor(min * 60);
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

// Quanto o tempo real costuma passar do estimado, a partir das tarefas concluídas com tempo registrado
function calibration(all: AppTask[], sessions: TimeSession[]) {
  const samples = all.filter(t => isDone(t) && parseEffort(t.effort) > 0)
    .map(t => ({ t, real: minutesSpent(t.id, sessions, null), est: parseEffort(t.effort) * 60 }))
    .filter(x => x.real > 0);
  const factorOf = (xs: typeof samples) => xs.length ? xs.reduce((s, x) => s + x.real, 0) / xs.reduce((s, x) => s + x.est, 0) : null;
  const accuracy = samples.length ? Math.round(100 * samples.reduce((s, x) => s + Math.min(x.real, x.est) / Math.max(x.real, x.est), 0) / samples.length) : null;
  const byCat: Record<string, number> = {};
  for (const p of new Set(samples.map(x => x.t.project))) byCat[p] = factorOf(samples.filter(x => x.t.project === p))!;
  return { samples, factor: factorOf(samples), accuracy, byCat };
}

export function TelemetrySection({ isDark: _ }: { isDark: boolean }) {
  const { tasks, archivedTasks, sessions, timer, startTimer, stopTimer, updateTask, removeSession } = useTasks();
  const all = [...tasks, ...archivedTasks];
  const open = tasks.filter(t => !isDone(t));
  const [sel, setSel] = useState(() => timer?.taskId ?? open[0]?.id ?? "");
  useTick(!!timer);
  const task = tasks.find(t => t.id === sel);
  const running = !!task && timer?.taskId === task.id;
  const spent = task ? minutesSpent(task.id, sessions, timer) : 0;
  const est = task ? parseEffort(task.effort) * 60 : 0;
  const cal = calibration(all, sessions);
  const factor = task ? cal.byCat[task.project] ?? cal.factor : null;
  const suggested = est && factor ? Math.max(5, Math.round((est * factor) / 5) * 5) : null;
  const complexity = task ? [
    { label: "Subtarefas × 1,5", v: countLeaves(task.subtasks).total * 1.5 },
    { label: "Dependências × 2", v: (task.dependsOn?.length ?? 0) * 2 },
    { label: "Anexos × 0,5", v: (task.attachments?.length ?? 0) * 0.5 },
    { label: "Anotações × 0,3", v: (task.notes?.length ?? 0) * 0.3 },
  ] : [];
  const ci = complexity.reduce((s, x) => s + x.v, 0);
  const titleOf = (id: string) => all.find(t => t.id === id)?.title ?? "Tarefa excluída";
  const recent = [...sessions].reverse().slice(0, 8);
  // Edição do esforço estimado direto no cronômetro (é o mesmo campo "Esforço" da tarefa)
  const [estDraft, setEstDraft] = useState<string | null>(null);
  const estValid = estDraft !== null && parseEffort(estDraft) > 0;
  const saveEst = () => { if (task && estValid) { updateTask(task.id, { effort: estDraft!.trim().replace(/\s+/g, "") }); setEstDraft(null); } };
  const left = est - spent;

  return (
    <div className="space-y-3">
      <Card title="Cronômetro">
        <select value={sel} onChange={e => { setSel(e.target.value); setEstDraft(null); }} className={`${inputCls} w-full mb-3`} style={inputStyle}>
          {open.length === 0 && <option value="">Nenhuma tarefa em aberto</option>}
          {open.map(t => <option key={t.id} value={t.id}>{timer?.taskId === t.id ? "▶ " : ""}{t.title}</option>)}
        </select>
        {task && (
          <>
            <div className="flex items-center justify-center gap-4 mb-3">
              <div className="text-center">
                <p className="text-2xl font-mono font-bold" style={{ color: est && spent > est ? "var(--critical)" : "var(--accent)" }}>{clock(spent)}</p>
                <p className="text-[10px]" style={{ color: "var(--sub)" }}>Tempo gasto</p>
              </div>
              <div className="w-px h-10" style={{ background: "var(--border)" }} />
              <button className="text-center" onClick={() => setEstDraft(task.effort || "")} aria-label="Editar esforço estimado">
                <p className="text-2xl font-mono font-bold inline-flex items-center gap-1" style={{ color: "var(--warning)" }}>{est ? fmtMinutes(est) : "—"}<Pencil size={11} /></p>
                <p className="text-[10px]" style={{ color: "var(--sub)" }}>Estimado</p>
              </button>
            </div>
            {estDraft !== null && (
              <div className="mb-3">
                <div className="flex gap-2">
                  <input autoFocus value={estDraft} onChange={e => setEstDraft(e.target.value)} onKeyDown={e => e.key === "Enter" && saveEst()}
                    placeholder="ex: 1h30, 45m, 2h" className={`${inputCls} flex-1`} style={inputStyle} />
                  <button onClick={() => setEstDraft(null)} className="px-3 rounded-lg text-[12px]" style={{ border: "1px solid var(--border)", color: "var(--sub)" }}>Cancelar</button>
                  <button onClick={saveEst} disabled={!estValid} className="px-3 rounded-lg text-[12px] font-semibold text-white disabled:opacity-40" style={{ background: "var(--accent)" }}>Salvar</button>
                </div>
                <div className="flex gap-1.5 mt-1.5">
                  {["15m", "30m", "45m", "1h", "1h30", "2h"].map(v => (
                    <button key={v} onClick={() => setEstDraft(v)} className="flex-1 text-[11px] py-1 rounded-lg" style={chipStyle(estDraft === v)}>{v}</button>
                  ))}
                </div>
              </div>
            )}
            {est > 0 && (
              <div className="mb-3">
                <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "var(--sunken)" }}>
                  <div className="h-full rounded-full transition-all" style={{ width: `${Math.min(100, (spent / est) * 100)}%`, background: left < 0 ? "var(--critical)" : "var(--success)" }} />
                </div>
                <p className="text-[11px] mt-1" style={{ color: left < 0 ? "var(--critical)" : "var(--tertiary)" }}>
                  {left < 0 ? `Passou ${fmtMinutes(-left)} do estimado.` : `Faltam ${fmtMinutes(left)}.`} {running && left > 0 ? "Você recebe uma notificação quando o tempo acabar." : ""}
                </p>
              </div>
            )}
            {!est && estDraft === null && (
              <p className="text-[11px] mb-3 text-center" style={{ color: "var(--tertiary)" }}>
                Esta tarefa não tem esforço estimado. <button onClick={() => setEstDraft("")} className="font-semibold" style={{ color: "var(--accent)" }}>Definir agora</button> para ser avisado quando o tempo acabar.
              </p>
            )}
            <button onClick={() => running ? stopTimer() : startTimer(task.id)}
              className="w-full py-2.5 rounded-xl flex items-center justify-center gap-2 text-sm font-semibold text-white"
              style={{ background: running ? "var(--critical)" : "var(--success)" }}>
              {running ? <><Pause size={14} /> Pausar</> : <><Play size={14} /> {timer ? "Trocar para esta tarefa" : "Iniciar"}</>}
            </button>
            {timer && !running && <p className="text-[11px] mt-1.5 text-center" style={{ color: "var(--tertiary)" }}>Rodando agora: {titleOf(timer.taskId)}</p>}
            {suggested !== null && est > 0 && Math.abs(suggested - est) >= 5 && (
              <div className="mt-3 p-2.5 rounded-lg text-[12px]" style={{ background: "var(--sunken)", color: "var(--text)" }}>
                Pelo seu histórico{cal.byCat[task.project] ? ` em ${task.project}` : ""}, esta tarefa deve levar <b>{fmtMinutes(suggested)}</b> (estimado {fmtMinutes(est)}).
                <button onClick={() => updateTask(task.id, { effort: fmtMinutes(suggested) })} className="block mt-1.5 font-semibold" style={{ color: "var(--accent)" }}>
                  Usar {fmtMinutes(suggested)} como estimativa
                </button>
              </div>
            )}
          </>
        )}
      </Card>

      <Card title="Precisão das suas estimativas" sub={cal.samples.length ? `Baseado em ${cal.samples.length} tarefa${cal.samples.length > 1 ? "s" : ""} concluída${cal.samples.length > 1 ? "s" : ""} com tempo registrado.` : "Conclua tarefas com o cronômetro para calibrar."}>
        {cal.accuracy !== null && cal.factor !== null && (
          <>
            <div className="flex items-center gap-3">
              <div className="relative w-16 h-16 flex-none">
                <svg viewBox="0 0 36 36" className="w-16 h-16 -rotate-90">
                  <circle cx="18" cy="18" r="15" fill="none" stroke="var(--sunken)" strokeWidth="3" />
                  <circle cx="18" cy="18" r="15" fill="none" stroke="var(--accent)" strokeWidth="3" strokeDasharray={`${cal.accuracy * 0.942} 94.2`} strokeLinecap="round" />
                </svg>
                <span className="absolute inset-0 flex items-center justify-center text-xs font-bold" style={{ color: "var(--accent)" }}>{cal.accuracy}%</span>
              </div>
              <p className="text-[12px]" style={{ color: "var(--text)" }}>
                {Math.abs(cal.factor - 1) < 0.1 ? "Suas estimativas estão certeiras." :
                  cal.factor > 1 ? `Você costuma levar ${cal.factor.toFixed(1).replace(".", ",")}× o tempo estimado.` :
                  `Você costuma terminar em ${Math.round(cal.factor * 100)}% do tempo estimado.`}
              </p>
            </div>
            {Object.keys(cal.byCat).length > 1 && (
              <div className="mt-2 space-y-0.5">
                {Object.entries(cal.byCat).map(([p, f]) => (
                  <p key={p} className="text-[11px] flex justify-between" style={{ color: "var(--sub)" }}><span>{p}</span><span className="font-mono">{f.toFixed(2).replace(".", ",")}×</span></p>
                ))}
              </div>
            )}
          </>
        )}
      </Card>

      {task && (
        <Card title="Índice de complexidade" sub={task.title}>
          <div className="flex items-center justify-between mb-2">
            <span className="text-2xl font-bold" style={{ color: "var(--warning)" }}>{ci.toFixed(1).replace(".", ",")}</span>
            <span className="text-[11px] px-2 py-1 rounded-lg" style={{ background: "var(--sunken)", color: ci > 10 ? "var(--critical)" : ci > 5 ? "var(--warning)" : "var(--success)" }}>
              {ci > 10 ? "Alta" : ci > 5 ? "Média" : "Baixa"}
            </span>
          </div>
          {complexity.map(x => (
            <p key={x.label} className="text-[11px] font-mono flex justify-between" style={{ color: "var(--sub)" }}><span>{x.label}</span><span>{x.v.toFixed(1)}</span></p>
          ))}
        </Card>
      )}

      {recent.length > 0 && (
        <Card title="Últimos registros">
          {recent.map(s => (
            <div key={s.id} className="flex items-center gap-2 py-1.5" style={{ borderTop: "1px solid var(--border)" }}>
              <div className="flex-1 min-w-0">
                <p className="text-[12px] truncate" style={{ color: "var(--text)" }}>{titleOf(s.taskId)}</p>
                <p className="text-[10px]" style={{ color: "var(--tertiary)" }}>{new Date(s.start).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</p>
              </div>
              <span className="text-[12px] font-mono" style={{ color: "var(--sub)" }}>{fmtMinutes((new Date(s.end).getTime() - new Date(s.start).getTime()) / 6e4)}</span>
              <button aria-label="Apagar registro" onClick={() => removeSession(s.id)} style={{ color: "var(--tertiary)" }}><X size={14} /></button>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}

// ── Projeções (US18) ──────────────────────────────────────────────
// Ritmo = tarefas concluídas nos últimos 14 dias ÷ 14. A data prevista é quando, nesse ritmo, as abertas acabam.
const WINDOW = 14;
export function PredictSection({ isDark }: { isDark: boolean }) {
  const { tasks, archivedTasks, categories, sessions, timer } = useTasks();
  const all = [...tasks, ...archivedTasks];
  const c = useChartColors(isDark);
  const today = startOfDay(new Date());
  const from = addDays(today, -WINDOW + 1);
  const tomorrow = addDays(today, 1);
  const open = tasks.filter(t => !isDone(t));
  const velocity = doneIn(all, from, tomorrow).length / WINDOW;
  const etaDays = velocity ? Math.ceil(open.length / velocity) : null;
  const eta = etaDays !== null ? addDays(today, etaDays) : null;
  const remainingH = open.reduce((s, t) => s + parseEffort(t.effort), 0);
  const hoursPerDay = minutesIn(liveSessions(sessions, timer), from, tomorrow) / 60 / WINDOW;
  const donePct = tasks.length ? Math.round((tasks.filter(isDone).length / tasks.length) * 100) : 0;

  // Burndown: abertas ao fim de cada um dos últimos 14 dias (real) e a queda prevista a partir de hoje
  const openAt = (end: Date) => all.filter(t => {
    if (t.createdAt && new Date(t.createdAt) >= end) return false;
    const cAt = completedAtOf(t);
    return !cAt || new Date(cAt) >= end;
  }).length;
  const chart: { label: string; real?: number; previsto?: number }[] = [];
  for (let i = -WINDOW + 1; i <= 0; i++) {
    const d = addDays(today, i);
    chart.push({ label: ddmm(d), real: i === 0 ? open.length : openAt(addDays(d, 1)) });
  }
  chart[chart.length - 1].previsto = open.length;
  if (velocity) {
    for (let i = 1; i <= Math.min(etaDays!, 30); i++)
      chart.push({ label: ddmm(addDays(today, i)), previsto: Math.max(0, +(open.length - velocity * i).toFixed(1)) });
  }

  const cats = categories.map(cat => {
    const left = open.filter(t => t.project === cat.name);
    if (!left.length) return null;
    const v = doneIn(all.filter(t => t.project === cat.name), from, tomorrow).length / WINDOW;
    const end = v ? addDays(today, Math.ceil(left.length / v)) : null;
    const limitIso = cat.end || left.map(t => t.dueDate).sort().pop()!;
    const limit = new Date(limitIso.length <= 10 ? `${limitIso}T23:59` : limitIso);
    const late = end ? Math.ceil((end.getTime() - startOfDay(limit).getTime()) / DAY) : null;
    return { cat, left: left.length, end, limit, late, usesEnd: !!cat.end };
  }).filter(Boolean) as { cat: { name: string; color: string }; left: number; end: Date | null; limit: Date; late: number | null; usesEnd: boolean }[];

  return (
    <div className="space-y-3">
      <Card title="Previsão de conclusão" sub={`Ritmo dos últimos ${WINDOW} dias.`}>
        <div className="grid grid-cols-3 gap-2 mb-3">
          <div><p className="text-[10px]" style={{ color: "var(--sub)" }}>Ritmo</p><p className="text-lg font-bold" style={{ color: "var(--accent)" }}>{velocity.toFixed(1).replace(".", ",")}<span className="text-[10px] font-normal">/dia</span></p></div>
          <div><p className="text-[10px]" style={{ color: "var(--sub)" }}>Em aberto</p><p className="text-lg font-bold" style={{ color: "var(--warning)" }}>{open.length}</p></div>
          <div><p className="text-[10px]" style={{ color: "var(--sub)" }}>Data prevista</p><p className="text-sm font-bold mt-1" style={{ color: "var(--success)" }}>{eta ? eta.toLocaleDateString("pt-BR") : "—"}</p></div>
        </div>
        {!velocity && <p className="text-[12px] mb-2" style={{ color: "var(--sub)" }}>Nenhuma tarefa concluída nos últimos {WINDOW} dias; conclua algumas para o app calcular seu ritmo.</p>}
        <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "var(--sunken)" }}>
          <div style={{ width: `${donePct}%`, background: "var(--success)" }} className="h-full rounded-full" />
        </div>
        <p className="text-[10px] mt-1" style={{ color: "var(--sub)" }}>{donePct}% das tarefas concluídas</p>
        {remainingH > 0 && (
          <p className="text-[12px] mt-2" style={{ color: "var(--text)" }}>
            Faltam <b>{fmtMinutes(remainingH * 60)}</b> de esforço estimado.
            {hoursPerDay > 0 ? ` No seu ritmo de ${fmtMinutes(hoursPerDay * 60)} registradas por dia, são cerca de ${Math.ceil(remainingH / hoursPerDay)} dia(s).` : ""}
          </p>
        )}
      </Card>

      <Card title="Burndown" sub="Tarefas em aberto ao fim de cada dia e a queda prevista no ritmo atual.">
        <ResponsiveContainer width="100%" height={140}>
          <LineChart data={chart} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={c.grid} />
            <XAxis dataKey="label" tick={c.tick} interval="preserveStartEnd" />
            <YAxis allowDecimals={false} tick={c.tick} />
            <Tooltip contentStyle={c.tooltip} />
            <Line type="monotone" dataKey="real" stroke="#4C77E8" strokeWidth={2} dot={false} name="Em aberto" connectNulls={false} />
            <Line type="monotone" dataKey="previsto" stroke="#4FAF83" strokeDasharray="4 3" strokeWidth={2} dot={false} name="Previsto" />
          </LineChart>
        </ResponsiveContainer>
      </Card>

      {cats.length > 0 && (
        <Card title="Por categoria" sub="Compara a previsão com a data de fim da categoria (ou o último prazo dela).">
          {cats.map(({ cat, left, end, limit, late, usesEnd }) => (
            <div key={cat.name} className="flex items-center gap-2 py-1.5" style={{ borderTop: "1px solid var(--border)" }}>
              <span className="w-2 h-2 rounded-full flex-none" style={{ background: cat.color }} />
              <div className="flex-1 min-w-0">
                <p className="text-[12px] font-medium" style={{ color: "var(--text)" }}>{cat.name} <span style={{ color: "var(--tertiary)" }}>· {left} em aberto</span></p>
                <p className="text-[10px]" style={{ color: "var(--tertiary)" }}>{usesEnd ? "Fim" : "Último prazo"}: {limit.toLocaleDateString("pt-BR")}{end ? ` · previsto ${end.toLocaleDateString("pt-BR")}` : ""}</p>
              </div>
              <span className="text-[11px] font-semibold" style={{ color: late === null ? "var(--tertiary)" : late > 0 ? "var(--critical)" : "var(--success)" }}>
                {late === null ? "sem ritmo" : late > 0 ? `${late}d de atraso` : "no prazo"}
              </span>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}

// ── Backup e relatório PDF (US23) ─────────────────────────────────
// O backup é um arquivo .json com tudo que o app guarda; o Android oferece onde salvar
// (Google Drive, Downloads, WhatsApp...), e restaurar lê esse arquivo de volta.
const BACKUP_KEYS = [
  "ordena-tasks", "ordena-categorias", "ordena-status", "ordena-modelos", "ordena-historico",
  "ordena-tempo", "ordena-metas", "ordena-automacoes", "ordena-capacidade",
];
const LAST_KEY = "ordena-ultimo-backup";
const stamp = () => new Date().toISOString().slice(0, 10);

function buildReport(tasks: AppTask[], archived: AppTask[], sessions: TimeSession[]) {
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  let y = 20;
  const line = (txt: string, size = 10, bold = false, gap = 6) => {
    if (y > 280) { pdf.addPage(); y = 20; }
    pdf.setFont("helvetica", bold ? "bold" : "normal").setFontSize(size);
    const parts = pdf.splitTextToSize(txt, 180) as string[];
    pdf.text(parts, 15, y);
    y += gap * parts.length;
  };
  const fmt = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const open = tasks.filter(t => !isDone(t)).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const done = tasks.filter(isDone);
  const week = done.filter(t => Date.now() - new Date(completedAtOf(t)!).getTime() < 7 * 864e5);
  const late = tasks.filter(isOverdue);

  line("Ordena — Relatório de tarefas", 18, true, 9);
  line(`Gerado em ${new Date().toLocaleString("pt-BR")}`, 10, false, 10);
  line("Resumo", 13, true, 7);
  line(`Em aberto: ${open.length}   Concluídas: ${done.length}   Atrasadas: ${late.length}   Concluídas nos últimos 7 dias: ${week.length}`, 10, false, 10);
  // Produtividade (US15): comparativos por período e horas registradas
  const all = [...tasks, ...archived];
  const now = new Date();
  const w0 = startOfWeek(now);
  const m0 = new Date(now.getFullYear(), now.getMonth(), 1);
  const tomorrow = addDays(startOfDay(now), 1);
  line("Produtividade", 13, true, 7);
  line(`Concluídas nesta semana: ${doneIn(all, w0, tomorrow).length} (semana passada: ${doneIn(all, addDays(w0, -7), w0).length})`);
  line(`Concluídas neste mês: ${doneIn(all, m0, tomorrow).length} (mês passado: ${doneIn(all, new Date(m0.getFullYear(), m0.getMonth() - 1, 1), m0).length})`);
  line(`Horas registradas nesta semana: ${fmtMinutes(minutesIn(sessions, w0, tomorrow))} (semana passada: ${fmtMinutes(minutesIn(sessions, addDays(w0, -7), w0))})`, 10, false, 10);
  if (late.length) {
    line("Atrasadas", 13, true, 7);
    late.forEach(t => line(`• ${t.title} — prazo ${fmt(t.dueDate)} (${t.project}, prioridade ${t.priority})`));
    y += 4;
  }
  line("Em aberto por categoria", 13, true, 7);
  for (const p of [...new Set(open.map(t => t.project))]) {
    line(p, 11, true, 6);
    open.filter(t => t.project === p).forEach(t => line(`• ${t.title} — prazo ${fmt(t.dueDate)}, ${t.priority}${t.effort ? `, ${t.effort}` : ""}`));
    y += 2;
  }
  if (week.length) {
    y += 2;
    line("Concluídas nos últimos 7 dias", 13, true, 7);
    week.forEach(t => line(`• ${t.title} (${t.project})`));
  }
  return pdf.output("blob");
}

export function BackupSection(_: { isDark: boolean }) {
  const { tasks, archivedTasks, sessions, notify } = useTasks();
  const [last, setLast] = useState(() => localStorage.getItem(LAST_KEY));
  const [msg, setMsg] = useState("");
  const [pending, setPending] = useState<Record<string, unknown> | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const btn = "w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-[13px] font-semibold";

  const exportBackup = async () => {
    const data: Record<string, unknown> = { app: "ordena", versao: 1, criadoEm: new Date().toISOString() };
    BACKUP_KEYS.forEach(k => { data[k] = JSON.parse(localStorage.getItem(k) ?? "null"); });
    try {
      await openBlob(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }), `ordena-backup-${stamp()}.json`);
      const now = new Date().toISOString();
      localStorage.setItem(LAST_KEY, now);
      setLast(now);
    } catch { notify("Não foi possível gerar o backup."); }
  };

  const readFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (data?.app !== "ordena" || !Array.isArray(data["ordena-tasks"])) throw new Error();
      setPending(data);
      setMsg("");
    } catch { setMsg("Esse arquivo não é um backup do Ordena."); }
    if (fileRef.current) fileRef.current.value = "";
  };

  const restore = () => {
    if (!pending) return;
    BACKUP_KEYS.forEach(k => { if (pending[k] != null) localStorage.setItem(k, JSON.stringify(pending[k])); });
    location.reload();
  };

  const exportPdf = () => openBlob(buildReport(tasks, archivedTasks, sessions), `ordena-relatorio-${stamp()}.pdf`).catch(() => notify("Não foi possível gerar o PDF."));

  return (
    <div className="space-y-3">
      <div className={card} style={cardStyle}>
        <p className="text-[13px] font-semibold mb-0.5" style={{ color: "var(--text)" }}>Backup</p>
        <p className="text-[12px] mb-3" style={{ color: "var(--tertiary)" }}>
          Gera um arquivo com suas tarefas, categorias, status, modelos, histórico, tempo registrado, metas e automações. Salve no Google Drive para ter uma cópia na nuvem.
          {last && <><br />Último backup: {new Date(last).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</>}
        </p>
        <button onClick={exportBackup} className={btn} style={{ background: "var(--accent)", color: "#fff" }}>
          <Upload size={14} /> Fazer backup agora
        </button>
        <button onClick={() => fileRef.current?.click()} className={`${btn} mt-2`} style={{ background: "var(--sunken)", color: "var(--accent)", border: "1px solid var(--border)" }}>
          <RefreshCw size={14} /> Restaurar de um backup
        </button>
        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={e => readFile(e.target.files?.[0])} />
        {pending && (
          <div className="mt-3 p-3 rounded-xl text-[12px]" style={{ background: "var(--sunken)", border: "1px solid var(--border)", color: "var(--text)" }}>
            Backup de {new Date(String(pending.criadoEm)).toLocaleString("pt-BR")} com {(pending["ordena-tasks"] as unknown[]).length} tarefas.
            Restaurar substitui o que está no app agora.
            <div className="flex gap-2 mt-2">
              <button onClick={() => setPending(null)} className="px-3 py-1.5 rounded-lg" style={{ border: "1px solid var(--border)", color: "var(--sub)" }}>Cancelar</button>
              <button onClick={restore} className="flex-1 py-1.5 rounded-lg font-semibold text-white" style={{ background: "var(--critical)" }}>Restaurar</button>
            </div>
          </div>
        )}
        {msg && <p className="text-[12px] mt-2" style={{ color: "var(--critical)" }}>{msg}</p>}
        <p className="text-[11px] mt-2" style={{ color: "var(--tertiary)" }}>Os arquivos anexados (fotos, áudios) não vão no backup.</p>
      </div>

      <div className={card} style={cardStyle}>
        <p className="text-[13px] font-semibold mb-0.5" style={{ color: "var(--text)" }}>Relatório em PDF</p>
        <p className="text-[12px] mb-3" style={{ color: "var(--tertiary)" }}>Resumo, comparativo da semana e do mês, horas registradas, atrasadas, tarefas em aberto por categoria e o que você concluiu na semana.</p>
        <button onClick={exportPdf} className={btn} style={{ background: "var(--accent)", color: "#fff" }}>
          <Download size={14} /> Exportar relatório PDF
        </button>
      </div>
    </div>
  );
}

// ── Bem-estar e carga diária (US22) ───────────────────────────────
type HistPeriod = "1m" | "3m" | "6m";
const HIST_KEY = "ordena-bemestar-periodo";
const HIST_PERIODS: [HistPeriod, string, string][] = [["1m", "1 mês", "Último mês"], ["3m", "3 meses", "Últimos 3 meses"], ["6m", "6 meses", "Últimos 6 meses"]];
const PAUSE_KEY = "ordena-pausa";
const PAUSE_NOTIF = 909090;
const CONTINUOUS_LIMIT = 50; // minutos seguidos antes de sugerir pausa

// Minutos seguidos de trabalho até agora (sessões com intervalos de menos de 10 min contam como uma só)
function continuousMinutes(sessions: TimeSession[], timer: Timer | null) {
  if (!timer) return 0;
  let start = new Date(timer.start).getTime();
  const sorted = [...sessions].sort((a, b) => b.end.localeCompare(a.end));
  for (const s of sorted) {
    if (start - new Date(s.end).getTime() > 10 * 6e4) break;
    start = Math.min(start, new Date(s.start).getTime());
  }
  return (Date.now() - start) / 6e4;
}

// Novo prazo um dia depois (mesmo horário), nunca no passado
function postpone(t: AppTask) {
  const d = new Date(t.dueDate);
  const tgt = addDays(startOfDay(new Date()), 1);
  tgt.setHours(d.getHours(), d.getMinutes());
  return toLocalInput(tgt);
}

export function BurnoutSection({ isDark }: { isDark: boolean }) {
  const { tasks, archivedTasks, sessions, timer, stopTimer, updateTask, notify } = useTasks();
  const [capacity, setCapacity] = useState(loadCapacity);
  const [capDraft, setCapDraft] = useState(() => String(loadCapacity()));
  const [pauseUntil, setPauseUntil] = useState(() => Number(localStorage.getItem(PAUSE_KEY)) || 0);
  useEffect(() => { localStorage.setItem(CAP_KEY, String(capacity)); }, [capacity]);
  useTick(!!timer || pauseUntil > Date.now());
  const c = useChartColors(isDark);
  const today = startOfDay(new Date());
  const tomorrow = addDays(today, 1);

  const open = tasks.filter(t => !isDone(t));
  const todayTasks = open.filter(t => new Date(t.dueDate) < tomorrow); // vence hoje ou já atrasada
  const loadH = todayTasks.reduce((s, t) => s + parseEffort(t.effort), 0);
  const workedH = minutesIn(liveSessions(sessions, timer), today, tomorrow) / 60;
  const pct = Math.round((loadH / capacity) * 100);
  const level = pct > 100 ? { label: "Sobrecarga", color: "var(--critical)" } : pct > 75 ? { label: "Dia cheio", color: "var(--warning)" } : { label: "Tranquilo", color: "var(--success)" };
  const cont = continuousMinutes(sessions, timer);
  const pausing = pauseUntil > Date.now();

  // O que adiar para caber na capacidade: menor prioridade primeiro, depois as maiores
  const rank = { Baixa: 0, Média: 1, Alta: 2 } as const;
  const toMove: AppTask[] = [];
  let excess = loadH - capacity;
  for (const t of [...todayTasks].sort((a, b) => rank[a.priority] - rank[b.priority] || parseEffort(b.effort) - parseEffort(a.effort))) {
    if (excess <= 0) break;
    if (t.priority === "Alta" && toMove.length) break;
    toMove.push(t);
    excess -= parseEffort(t.effort);
  }

  const week = Array.from({ length: 7 }, (_, i) => {
    const a = addDays(today, i);
    const b = addDays(a, 1);
    const list = open.filter(t => (i === 0 ? new Date(t.dueDate) < b : inRange(t.dueDate, a, b)));
    return {
      label: i === 0 ? "Hoje" : a.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", ""),
      horas: +list.reduce((s, t) => s + parseEffort(t.effort), 0).toFixed(1),
      items: list.sort((x, y) => x.dueDate.localeCompare(y.dueDate)).map(t => ({
        title: t.title, meta: `${isOverdue(t) ? "atrasada · " : ""}${fmtHour(t.dueDate)}${t.effort ? ` · ${t.effort}` : ""}`, color: PROJECT_COLORS[t.project],
      })),
    };
  });
  const [selDay, setSelDay] = useState<string | null>(null);
  const itemsOf = (l: string) => week.find(w => w.label === l)?.items ?? [];

  // Últimos 6 meses: horas registradas e tarefas concluídas por semana, comparadas com a capacidade da semana (5 dias úteis)
  const all = [...tasks, ...archivedTasks];
  const live = liveSessions(sessions, timer);
  // Período escolhido: 1 mês dia a dia; 3 e 6 meses semana a semana
  const [histPeriod, setHistPeriodRaw] = useState<HistPeriod>(() => (localStorage.getItem(HIST_KEY) as HistPeriod) || "6m");
  const setHistPeriod = (p: HistPeriod) => { setHistPeriodRaw(p); setSelWeek(null); localStorage.setItem(HIST_KEY, p); };
  const daily = histPeriod === "1m";
  const n = daily ? 30 : histPeriod === "3m" ? 13 : 26;
  const w0 = startOfWeek(today);
  const hist = Array.from({ length: n }, (_, i) => {
    const a = daily ? addDays(today, i - n + 1) : addDays(w0, (i - n + 1) * 7);
    const b = addDays(a, daily ? 1 : 7);
    const done = doneIn(all, a, b);
    return { label: daily && i === n - 1 ? "Hoje" : ddmm(a), a, b, horas: +(minutesIn(live, a, b) / 60).toFixed(1), tarefas: done.length, done };
  });
  const weekCap = daily ? capacity : capacity * 5;
  const heavy = hist.filter(h => h.horas > weekCap).length;
  const workDays = daily ? hist.filter(h => h.a.getDay() % 6 !== 0).length : n * 5;
  const avgDay = hist.reduce((s, h) => s + h.horas, 0) / Math.max(1, workDays);
  const dayLoad = Array(7).fill(0) as number[];
  live.filter(x => new Date(x.start) >= hist[0].a).forEach(x => { dayLoad[new Date(x.start).getDay()] += (new Date(x.end).getTime() - new Date(x.start).getTime()) / 36e5; });
  const heaviestDay = dayLoad.indexOf(Math.max(...dayLoad));
  const [selWeek, setSelWeek] = useState<string | null>(null);
  const histTitle = HIST_PERIODS.find(([k]) => k === histPeriod)![2];
  const weekItems = (l: string): DetailItem[] => {
    const h = hist.find(x => x.label === l);
    if (!h) return [];
    return h.done.sort((x, y) => completedAtOf(y)!.localeCompare(completedAtOf(x)!)).map(t => ({
      title: t.title, meta: `${fmtDayHour(completedAtOf(t)!)}${t.effort ? ` · ${t.effort}` : ""}`, color: PROJECT_COLORS[t.project],
    }));
  };

  const startPause = async (min: number) => {
    stopTimer();
    const until = Date.now() + min * 6e4;
    localStorage.setItem(PAUSE_KEY, String(until));
    setPauseUntil(until);
    if (Capacitor.isNativePlatform()) {
      try {
        await LocalNotifications.requestPermissions();
        await LocalNotifications.schedule({ notifications: [{ id: PAUSE_NOTIF, title: "Fim da pausa", body: "Hora de voltar. Bom trabalho!", schedule: { at: new Date(until), allowWhileIdle: true } }] });
      } catch { /* sem permissão: a contagem na tela continua */ }
    }
  };
  const endPause = () => {
    localStorage.removeItem(PAUSE_KEY);
    setPauseUntil(0);
    if (Capacitor.isNativePlatform()) LocalNotifications.cancel({ notifications: [{ id: PAUSE_NOTIF }] }).catch(() => {});
  };
  const left = Math.max(0, pauseUntil - Date.now()) / 1000;

  return (
    <div className="space-y-3">
      {pausing ? (
        <Card title="Pausa em andamento" accent="var(--success)">
          <p className="text-3xl font-mono font-bold text-center" style={{ color: "var(--success)" }}>
            {Math.floor(left / 60)}:{String(Math.floor(left % 60)).padStart(2, "0")}
          </p>
          <p className="text-[12px] text-center mt-1" style={{ color: "var(--sub)" }}>Levante, beba água, olhe para longe da tela.</p>
          <button onClick={endPause} className="w-full mt-3 py-2 rounded-xl text-[13px] font-semibold" style={{ border: "1px solid var(--border)", color: "var(--sub)" }}>Encerrar pausa</button>
        </Card>
      ) : (cont >= CONTINUOUS_LIMIT || workedH >= capacity) && (
        <Card accent="var(--warning)">
          <div className="flex items-start gap-2">
            <Coffee size={16} className="flex-none mt-0.5" style={{ color: "var(--warning)" }} />
            <div className="flex-1">
              <p className="text-[13px] font-semibold" style={{ color: "var(--warning)" }}>Hora de uma pausa</p>
              <p className="text-[12px]" style={{ color: "var(--text)" }}>
                {cont >= CONTINUOUS_LIMIT ? `Você está há ${fmtMinutes(cont)} sem parar.` : `Você já registrou ${fmtMinutes(workedH * 60)} hoje, sua capacidade é ${capacity}h.`}
              </p>
            </div>
          </div>
          <div className="flex gap-2 mt-2">
            {[5, 10, 15].map(m => (
              <button key={m} onClick={() => startPause(m)} className="flex-1 py-1.5 rounded-lg text-[12px] font-semibold" style={{ background: "var(--sunken)", color: "var(--warning)" }}>Pausa {m} min</button>
            ))}
          </div>
        </Card>
      )}

      <Card title="Carga de hoje" sub="Esforço das tarefas que vencem hoje ou estão atrasadas, comparado com quanto você consegue fazer num dia.">
        <div className="flex items-center gap-3">
          <div className="relative w-16 h-16 flex-none">
            <svg viewBox="0 0 36 36" className="w-16 h-16 -rotate-90">
              <circle cx="18" cy="18" r="15" fill="none" stroke="var(--sunken)" strokeWidth="3" />
              <circle cx="18" cy="18" r="15" fill="none" stroke={level.color} strokeWidth="3" strokeDasharray={`${Math.min(100, pct) * 0.942} 94.2`} strokeLinecap="round" />
            </svg>
            <span className="absolute inset-0 flex items-center justify-center text-xs font-bold" style={{ color: level.color }}>{pct}%</span>
          </div>
          <div className="flex-1">
            <p className="text-sm font-bold" style={{ color: level.color }}>{level.label}</p>
            <p className="text-[11px]" style={{ color: "var(--sub)" }}>{fmtMinutes(loadH * 60)} de tarefas · {todayTasks.length} tarefa(s)</p>
            <p className="text-[11px]" style={{ color: "var(--sub)" }}>{fmtMinutes(workedH * 60)} registradas hoje</p>
          </div>
        </div>
        <label className="flex items-center gap-2 text-[12px] mt-3" style={{ color: "var(--sub)" }}>
          Capacidade por dia
          <input type="number" min={1} max={16} inputMode="numeric" value={capDraft}
            onChange={e => {
              // deixa o campo ficar vazio enquanto digita; só aplica números válidos
              setCapDraft(e.target.value);
              const n = Number(e.target.value);
              if (e.target.value !== "" && n >= 1 && n <= 16) setCapacity(n);
            }}
            onBlur={() => setCapDraft(String(capacity))}
            className={`${inputCls} w-16`} style={inputStyle} /> horas
        </label>
      </Card>

      {toMove.length > 0 && (
        <Card title="Sugestão para aliviar o dia" sub={`Passa ${fmtMinutes((loadH - capacity) * 60)} da sua capacidade. Adiar estas para amanhã:`} accent="var(--critical)">
          {toMove.map(t => (
            <div key={t.id} className="flex items-center gap-2 py-1.5" style={{ borderTop: "1px solid var(--border)" }}>
              <div className="flex-1 min-w-0">
                <p className="text-[12px] truncate" style={{ color: "var(--text)" }}>{t.title}</p>
                <p className="text-[10px]" style={{ color: "var(--tertiary)" }}>{t.priority} · {t.effort}</p>
              </div>
              <button onClick={() => { const d = postpone(t); updateTask(t.id, { dueDate: d, quadrant: deriveQuadrant(t.priority, d) }); notify(`✓ "${t.title}" foi para amanhã`); }}
                className="text-[11px] font-semibold px-2.5 py-1 rounded-lg" style={{ background: "var(--sunken)", color: "var(--accent)" }}>
                Adiar
              </button>
            </div>
          ))}
        </Card>
      )}

      <Card title="Próximos 7 dias" sub="Horas de tarefas por dia; a linha é a sua capacidade. Toque numa coluna para ver as tarefas.">
        <TapArea labels={week.map(w => w.label)} onPick={setSelDay}>
        <ResponsiveContainer width="100%" height={120}>
          <BarChart data={week} margin={{ top: 4, right: 0, left: -24, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={c.grid} />
            <XAxis dataKey="label" tick={c.tick} />
            <YAxis tick={c.tick} />
            <Tooltip cursor={{ fill: isDark ? "#ffffff10" : "#00000008" }}
              content={p => <ChartTip active={p.active} label={p.label} payload={p.payload} items={p.label != null ? itemsOf(String(p.label)) : []} style={c.tooltip} />} />
            <ReferenceLine y={capacity} stroke="#E4706A" strokeDasharray="4 3" />
            <Bar dataKey="horas" fill="#4C77E8" radius={[4, 4, 0, 0]} name="Horas" />
          </BarChart>
        </ResponsiveContainer>
        </TapArea>
        {selDay && <DetailPanel key={selDay} label={selDay} items={itemsOf(selDay)} onClose={() => setSelDay(null)} />}
      </Card>

      <Card title={histTitle} sub={daily
        ? `Horas registradas por dia; a linha é a sua capacidade (${weekCap}h). Toque num dia para ver as tarefas.`
        : `Horas registradas por semana; a linha é a sua capacidade semanal (${weekCap}h em 5 dias). Toque numa semana para ver as tarefas.`}>
        <div className="grid grid-cols-3 gap-1.5 mb-3">
          {HIST_PERIODS.map(([k, l]) => (
            <button key={k} onClick={() => setHistPeriod(k)} className="text-[12px] font-medium py-1.5 rounded-full" style={chipStyle(histPeriod === k)}>{l}</button>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-2 mb-2">
          <div><p className="text-[10px]" style={{ color: "var(--sub)" }}>Média por dia útil</p><p className="text-base font-bold" style={{ color: "var(--accent)" }}>{fmtMinutes(avgDay * 60)}</p></div>
          <div><p className="text-[10px]" style={{ color: "var(--sub)" }}>{daily ? "Dias acima" : "Semanas acima"}</p><p className="text-base font-bold" style={{ color: heavy ? "var(--critical)" : "var(--success)" }}>{heavy} de {n}</p></div>
          <div><p className="text-[10px]" style={{ color: "var(--sub)" }}>Dia mais pesado</p><p className="text-base font-bold" style={{ color: "var(--warning)" }}>{dayLoad[heaviestDay] ? WEEKDAYS[heaviestDay] : "—"}</p></div>
        </div>
        <TapArea labels={hist.map(h => h.label)} onPick={setSelWeek}>
          <ResponsiveContainer width="100%" height={140}>
            <BarChart data={hist} margin={{ top: 4, right: 0, left: -24, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={c.grid} />
              <XAxis dataKey="label" tick={c.tick} interval="preserveStartEnd" />
              <YAxis tick={c.tick} />
              <Tooltip cursor={{ fill: isDark ? "#ffffff10" : "#00000008" }}
                content={p => <ChartTip active={p.active} label={p.label} payload={p.payload} items={p.label != null ? weekItems(String(p.label)) : []} style={c.tooltip} />} />
              <ReferenceLine y={weekCap} stroke="#E4706A" strokeDasharray="4 3" ifOverflow="extendDomain" />
              <Bar dataKey="horas" fill="#4FAF83" radius={[3, 3, 0, 0]} name="Horas" />
              <Bar dataKey="tarefas" fill="#4C77E8" radius={[3, 3, 0, 0]} name="Concluídas" />
            </BarChart>
          </ResponsiveContainer>
        </TapArea>
        {selWeek && <DetailPanel key={selWeek} label={daily ? selWeek : `Semana de ${selWeek}`} items={weekItems(selWeek)} onClose={() => setSelWeek(null)} />}
      </Card>
    </div>
  );
}

// ── Metas pessoais (US24) ─────────────────────────────────────────
function goalValue(g: Goal, all: AppTask[], sessions: TimeSession[], a: Date, b: Date) {
  const pool = g.project ? all.filter(t => t.project === g.project) : all;
  if (g.metric === "tarefas") return doneIn(pool, a, b).length;
  return minutesIn(sessions, a, b, g.project ? new Set(pool.map(t => t.id)) : undefined) / 60;
}
const goalLabel = (g: Goal) =>
  `${g.metric === "tarefas" ? `${g.target} tarefa${g.target > 1 ? "s" : ""}` : `${g.target}h de foco`} por ${g.period}${g.project ? ` em ${g.project}` : ""}`;

// Tipos de meta: ícone e cor; a categoria sugerida é preenchida ao escolher o tipo (se existir)
const GOAL_KINDS: Record<GoalKind, { label: string; Icon: typeof Target; color: string; cat?: string }> = {
  saude:    { label: "Saúde",      Icon: Heart,         color: "#F43F5E", cat: "Saúde" },
  esporte:  { label: "Esporte",    Icon: Dumbbell,      color: "#F97316", cat: "Saúde" },
  foco:     { label: "Foco",       Icon: Brain,         color: "#8B5CF6" },
  leitura:  { label: "Leitura",    Icon: BookOpen,      color: "#0EA5E9", cat: "Pessoal" },
  estudo:   { label: "Estudo",     Icon: GraduationCap, color: "#6366F1", cat: "Faculdade" },
  financas: { label: "Finanças",   Icon: Wallet,        color: "#10B981", cat: "Finanças" },
  sono:     { label: "Sono",       Icon: BedDouble,     color: "#64748B" },
  agua:     { label: "Hidratação", Icon: Droplets,      color: "#06B6D4" },
  outros:   { label: "Outros",     Icon: Target,        color: "#4C77E8" },
};
// Metas antigas (sem tipo): deduz pelo que medem
const kindOf = (g: Goal): GoalKind => g.kind ?? (g.project === "Saúde" ? "saude" : g.project === "Faculdade" ? "estudo" : g.metric === "horas" ? "foco" : "outros");

export function OkrSection({ isDark: _ }: { isDark: boolean }) {
  const { tasks, archivedTasks, sessions, timer, goals, setGoals, categories } = useTasks();
  const all = [...tasks, ...archivedTasks];
  const live = liveSessions(sessions, timer);
  const today = startOfDay(new Date());
  const [form, setForm] = useState<Omit<Goal, "id"> | null>(null);

  const rows = goals.map(g => {
    const a = g.period === "dia" ? today : startOfWeek(today);
    const b = addDays(a, g.period === "dia" ? 1 : 7);
    const value = goalValue(g, all, live, a, b);
    // Sequência: dias (ou semanas) seguidos batendo a meta; o período atual só conta se já bateu
    const step = g.period === "dia" ? 1 : 7;
    const hits = Array.from({ length: 7 }, (_, i) => {
      const s = addDays(a, -step * (6 - i));
      return goalValue(g, all, live, s, addDays(s, step)) >= g.target;
    });
    let streak = 0;
    for (let i = hits.length - 1; i >= 0; i--) {
      if (hits[i]) streak++;
      else if (i === hits.length - 1) continue;
      else break;
    }
    return { g, value, pct: Math.min(100, Math.round((value / g.target) * 100)), hits, streak };
  });

  const add = () => {
    if (!form || form.target <= 0) return;
    setGoals([...goals, { ...form, name: form.name?.trim() || undefined, id: genId() }]);
    setForm(null);
  };

  return (
    <div className="space-y-3">
      {rows.length === 0 && <Card><p className="text-[12px]" style={{ color: "var(--sub)" }}>Nenhuma meta ainda. Crie uma abaixo.</p></Card>}
      {rows.map(({ g, value, pct, hits, streak }) => {
        const k = GOAL_KINDS[kindOf(g)];
        return (
        <Card key={g.id}>
          <div className="flex items-center gap-2.5 mb-2">
            <span className="w-8 h-8 rounded-full flex items-center justify-center flex-none" style={{ background: `${k.color}22`, color: k.color }}>
              <k.Icon size={16} />
            </span>
            <div className="flex-1 min-w-0">
              <p className="text-[13px] font-medium" style={{ color: "var(--text)" }}>{g.name || goalLabel(g)}</p>
              <p className="text-[10px]" style={{ color: "var(--tertiary)" }}>{k.label}{g.name ? ` · ${goalLabel(g)}` : ""}</p>
            </div>
            <button aria-label="Excluir meta" onClick={() => setGoals(goals.filter(x => x.id !== g.id))} style={{ color: "var(--tertiary)" }}><Trash2 size={13} /></button>
          </div>
          <div className="h-2 rounded-full overflow-hidden mb-1" style={{ background: "var(--sunken)" }}>
            <div className="h-full rounded-full" style={{ width: `${pct}%`, background: pct >= 100 ? "var(--success)" : pct >= 50 ? "var(--warning)" : "var(--critical)" }} />
          </div>
          <div className="flex items-center justify-between">
            <p className="text-[11px]" style={{ color: "var(--sub)" }}>
              {g.metric === "horas" ? fmtMinutes(value * 60) : value} de {g.metric === "horas" ? `${g.target}h` : g.target} {g.period === "dia" ? "hoje" : "nesta semana"}{pct >= 100 ? " · batida! 🎉" : ""}
            </p>
            <div className="flex items-center gap-1">
              {hits.map((h, i) => <span key={i} className="w-2 h-2 rounded-full" style={{ background: h ? "var(--success)" : "var(--sunken)" }} />)}
              {streak > 1 && <span className="text-[11px] ml-1 inline-flex items-center gap-0.5" style={{ color: "var(--warning)" }}><Flame size={11} />{streak}</span>}
            </div>
          </div>
        </Card>
        );
      })}

      {form ? (
        <Card title="Nova meta">
          <p className="text-[11px] mb-1.5" style={{ color: "var(--sub)" }}>Tipo</p>
          <div className="grid grid-cols-3 gap-1.5 mb-3">
            {(Object.entries(GOAL_KINDS) as [GoalKind, (typeof GOAL_KINDS)[GoalKind]][]).map(([key, k]) => {
              const on = (form.kind ?? "outros") === key;
              return (
                <button key={key} onClick={() => setForm({
                  ...form, kind: key,
                  // sugere a categoria do tipo, sem sobrescrever uma escolhida
                  project: form.project ?? (k.cat && categories.some(c => c.name === k.cat) ? k.cat : undefined),
                  metric: key === "foco" ? "horas" : form.metric,
                })}
                  className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-medium"
                  style={on ? { background: `${k.color}26`, color: k.color, border: `1px solid ${k.color}` } : { border: "1px solid var(--border)", color: "var(--sub)" }}>
                  <k.Icon size={13} /> {k.label}
                </button>
              );
            })}
          </div>
          <input placeholder="Nome (opcional), ex: Ler antes de dormir" value={form.name ?? ""} onChange={e => setForm({ ...form, name: e.target.value || undefined })}
            className={`${inputCls} w-full mb-2`} style={inputStyle} />
          <div className="grid grid-cols-2 gap-2">
            <select value={form.metric} onChange={e => setForm({ ...form, metric: e.target.value as Goal["metric"] })} className={inputCls} style={inputStyle}>
              <option value="tarefas">Tarefas concluídas</option>
              <option value="horas">Horas de foco</option>
            </select>
            <select value={form.period} onChange={e => setForm({ ...form, period: e.target.value as Goal["period"] })} className={inputCls} style={inputStyle}>
              <option value="dia">Por dia</option>
              <option value="semana">Por semana</option>
            </select>
            <input type="number" min={1} inputMode="numeric" value={form.target} onChange={e => setForm({ ...form, target: Number(e.target.value) })} className={inputCls} style={inputStyle} />
            <select value={form.project ?? ""} onChange={e => setForm({ ...form, project: e.target.value || undefined })} className={inputCls} style={inputStyle}>
              <option value="">Todas as categorias</option>
              {categories.map(c => <option key={c.name} value={c.name}>{c.name}</option>)}
            </select>
          </div>
          <div className="flex gap-2 mt-3">
            <button onClick={() => setForm(null)} className="px-3 py-2 rounded-lg text-[12px]" style={{ border: "1px solid var(--border)", color: "var(--sub)" }}>Cancelar</button>
            <button onClick={add} disabled={form.target <= 0} className="flex-1 py-2 rounded-lg text-[12px] font-semibold text-white disabled:opacity-40" style={{ background: "var(--accent)" }}>Criar meta</button>
          </div>
        </Card>
      ) : (
        <button onClick={() => setForm({ metric: "tarefas", period: "dia", target: 3, kind: "outros" })}
          className="w-full py-2.5 rounded-xl text-[13px] font-semibold flex items-center justify-center gap-1.5" style={{ border: "1px dashed var(--accent)", color: "var(--accent)" }}>
          <Plus size={14} /> Nova meta
        </button>
      )}
      <p className="text-[11px] px-1" style={{ color: "var(--tertiary)" }}>
        As metas usam as tarefas que você conclui e o tempo do cronômetro. As bolinhas mostram os últimos 7 {""}dias (ou semanas); a chama é a sequência atual.
      </p>
    </div>
  );
}

// ── Automações (US26) ─────────────────────────────────────────────
export function RulesSection({ isDark: _ }: { isDark: boolean }) {
  const { rules, setRules, categories, statuses, history } = useTasks();
  const blank: Omit<Rule, "id" | "active"> = { trigger: "criar", action: { kind: "prioridade", value: "Alta" } };
  const [form, setForm] = useState<Omit<Rule, "id" | "active"> | null>(null);
  const runs = history.filter(h => h.action === "Automação").slice(0, 5);
  const defaultValue = (kind: RuleAction["kind"]) =>
    kind === "prioridade" ? "Alta" : kind === "status" ? statuses[1]?.name ?? "Pendente" : kind === "categoria" ? categories[0]?.name ?? "Pessoal" : "";

  const add = () => {
    if (!form || !form.action.value.trim()) return;
    const tag = form.tag?.trim().toLowerCase().replace(/^#/, "") || undefined;
    const value = form.action.kind === "tag" ? form.action.value.trim().toLowerCase().replace(/^#/, "") : form.action.value;
    setRules([...rules, { ...form, tag, action: { ...form.action, value }, id: genId(), active: true }]);
    setForm(null);
  };

  return (
    <div className="space-y-3">
      {rules.length === 0 && <Card><p className="text-[12px]" style={{ color: "var(--sub)" }}>Nenhuma regra. Crie uma abaixo.</p></Card>}
      {rules.map(r => {
        const d = describeRule(r);
        return (
          <div key={r.id} className={`${card} transition-opacity`} style={{ ...cardStyle, opacity: r.active ? 1 : 0.55 }}>
            <div className="flex items-start gap-2">
              <div className="flex-1 font-mono text-[11px] space-y-0.5">
                <p><span style={{ color: "var(--warning)" }}>SE</span> <span style={{ color: "var(--text)" }}>{d.when}</span></p>
                <p><span style={{ color: "var(--success)" }}>ENTÃO</span> <span style={{ color: "var(--text)" }}>{d.then}</span></p>
              </div>
              <button aria-label={r.active ? "Desligar regra" : "Ligar regra"} onClick={() => setRules(rules.map(x => x.id === r.id ? { ...x, active: !x.active } : x))}
                className="w-9 h-5 rounded-full relative flex-none" style={{ background: r.active ? "var(--accent)" : "var(--sunken)" }}>
                <span className="absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform" style={{ transform: `translateX(${r.active ? 18 : 2}px)` }} />
              </button>
              <button aria-label="Excluir regra" onClick={() => setRules(rules.filter(x => x.id !== r.id))} style={{ color: "var(--tertiary)" }}><Trash2 size={13} /></button>
            </div>
          </div>
        );
      })}

      {form ? (
        <Card title="Nova regra">
          <p className="text-[11px] font-semibold mb-1" style={{ color: "var(--warning)" }}>SE</p>
          <div className="grid grid-cols-2 gap-2">
            <select value={form.trigger} onChange={e => setForm({ ...form, trigger: e.target.value as RuleTrigger })} className={`${inputCls} col-span-2`} style={inputStyle}>
              {Object.entries(RULE_TRIGGERS).map(([k, l]) => <option key={k} value={k}>{l} uma tarefa</option>)}
            </select>
            <select value={form.project ?? ""} onChange={e => setForm({ ...form, project: e.target.value || undefined })} className={inputCls} style={inputStyle}>
              <option value="">Qualquer categoria</option>
              {categories.map(c => <option key={c.name} value={c.name}>{c.name}</option>)}
            </select>
            <input placeholder="com a tag (opcional)" value={form.tag ?? ""} onChange={e => setForm({ ...form, tag: e.target.value })} className={inputCls} style={inputStyle} />
          </div>
          <p className="text-[11px] font-semibold mt-3 mb-1" style={{ color: "var(--success)" }}>ENTÃO</p>
          <div className="grid grid-cols-2 gap-2">
            <select value={form.action.kind} onChange={e => { const kind = e.target.value as RuleAction["kind"]; setForm({ ...form, action: { kind, value: defaultValue(kind) } }); }} className={inputCls} style={inputStyle}>
              <option value="prioridade">Mudar prioridade</option>
              <option value="status">Mudar status</option>
              <option value="categoria">Mover para categoria</option>
              <option value="tag">Adicionar tag</option>
            </select>
            {form.action.kind === "tag" ? (
              <input placeholder="tag" value={form.action.value} onChange={e => setForm({ ...form, action: { ...form.action, value: e.target.value } })} className={inputCls} style={inputStyle} />
            ) : (
              <select value={form.action.value} onChange={e => setForm({ ...form, action: { ...form.action, value: e.target.value } })} className={inputCls} style={inputStyle}>
                {(form.action.kind === "prioridade" ? ["Alta", "Média", "Baixa"] : form.action.kind === "status" ? statuses.map(s => s.name) : categories.map(c => c.name))
                  .map(v => <option key={v} value={v}>{v}</option>)}
              </select>
            )}
          </div>
          <div className="flex gap-2 mt-3">
            <button onClick={() => setForm(null)} className="px-3 py-2 rounded-lg text-[12px]" style={{ border: "1px solid var(--border)", color: "var(--sub)" }}>Cancelar</button>
            <button onClick={add} disabled={!form.action.value.trim()} className="flex-1 py-2 rounded-lg text-[12px] font-semibold text-white disabled:opacity-40" style={{ background: "var(--accent)" }}>Criar regra</button>
          </div>
        </Card>
      ) : (
        <button onClick={() => setForm(blank)}
          className="w-full py-2.5 rounded-xl text-[13px] font-semibold flex items-center justify-center gap-1.5" style={{ border: "1px dashed var(--accent)", color: "var(--accent)" }}>
          <Code2 size={14} /> Nova regra
        </button>
      )}

      {runs.length > 0 && (
        <Card title="Últimas execuções">
          {runs.map(h => (
            <p key={h.id} className="text-[12px] py-0.5 flex justify-between gap-2" style={{ color: "var(--text)" }}>
              <span className="truncate">{h.title}</span>
              <span className="flex-none text-[10px]" style={{ color: "var(--tertiary)" }}>{new Date(h.at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>
            </p>
          ))}
        </Card>
      )}
      <p className="text-[11px] px-1" style={{ color: "var(--tertiary)" }}>
        As regras rodam na hora ao criar e ao concluir. "Quando atrasar" é conferido ao abrir o app e a cada minuto com ele aberto, uma vez por tarefa.
      </p>
    </div>
  );
}

// ── Fechamento diário, plano D+1 e checkpoints (US27) ─────────────
const CHECKPOINTS = [25, 50, 75, 100];

export function DailySection({ isDark }: { isDark: boolean }) {
  const { tasks, sessions, timer, startTimer, updateTask, notify } = useTasks();
  const [openId, setOpenId] = useState<string | null>(null);
  const now = new Date();
  const today = startOfDay(now);
  const tomorrow = addDays(today, 1);
  const capacity = loadCapacity();
  const open = tasks.filter(t => !isDone(t));
  const doneToday = doneIn(tasks, today, tomorrow);
  const workedH = minutesIn(liveSessions(sessions, timer), today, tomorrow) / 60;
  const tomorrowTasks = open.filter(t => inRange(t.dueDate, tomorrow, addDays(tomorrow, 1)));
  const tomorrowH = tomorrowTasks.reduce((s, t) => s + parseEffort(t.effort), 0);
  const late = open.filter(isOverdue);
  const quickest = open.filter(t => parseEffort(t.effort) > 0 && !blockersOf(t, tasks).length)
    .sort((a, b) => parseEffort(a.effort) - parseEffort(b.effort))[0];

  // Checkpoints: marcos de 25/50/75/100% das subtarefas distribuídos entre a criação e o prazo
  const withSubs = open.filter(t => countLeaves(t.subtasks).total > 0);
  const [cpId, setCpId] = useState(() => withSubs[0]?.id ?? "");
  const cpTask = withSubs.find(t => t.id === cpId) ?? withSubs[0];
  let cps: { cp: number; at: Date; state: "ok" | "late" | "next" }[] = [];
  let expected = 0, progress = 0;
  if (cpTask) {
    const { completed, total } = countLeaves(cpTask.subtasks);
    progress = Math.round((completed / total) * 100);
    const start = new Date(cpTask.createdAt ?? cpTask.updatedAt).getTime();
    const end = Math.max(new Date(cpTask.dueDate).getTime(), start + 36e5);
    expected = Math.min(100, Math.max(0, Math.round(((Date.now() - start) / (end - start)) * 100)));
    cps = CHECKPOINTS.map(cp => {
      const at = new Date(start + ((end - start) * cp) / 100);
      return { cp, at, state: progress >= cp ? "ok" : at.getTime() < Date.now() ? "late" : "next" };
    });
  }
  const moveToTomorrow = (t: AppTask) => {
    const d = postpone(t);
    updateTask(t.id, { dueDate: d, quadrant: deriveQuadrant(t.priority, d) });
  };
  const openTask = tasks.find(t => t.id === openId);

  return (
    <div className="space-y-3">
      <Card title="Fechamento de hoje" sub={`${doneToday.length} concluída${doneToday.length === 1 ? "" : "s"} · ${fmtMinutes(workedH * 60)} registradas`}>
        {doneToday.length === 0 && <p className="text-[12px]" style={{ color: "var(--sub)" }}>Nada concluído hoje ainda.</p>}
        {doneToday.map(t => (
          <p key={t.id} className="text-[12px] py-0.5 flex items-center gap-1.5" style={{ color: "var(--success)" }}><CheckCircle2 size={12} /> {t.title}</p>
        ))}
      </Card>

      <Card title="Plano de amanhã" sub={`${tomorrowTasks.length} tarefa(s) · ${fmtMinutes(tomorrowH * 60)} de ${capacity}h de capacidade`}
        accent={tomorrowH > capacity ? "var(--critical)" : undefined}>
        {tomorrowTasks.length === 0 && <p className="text-[12px]" style={{ color: "var(--sub)" }}>Nenhuma tarefa com prazo amanhã.</p>}
        {tomorrowTasks.map(t => (
          <button key={t.id} onClick={() => setOpenId(t.id)} className="w-full flex items-center gap-2 py-1.5 text-left" style={{ borderTop: "1px solid var(--border)" }}>
            <span className="w-2 h-2 rounded-full flex-none" style={{ background: PROJECT_COLORS[t.project] ?? "var(--accent)" }} />
            <span className="text-[12px] flex-1 truncate" style={{ color: "var(--text)" }}>{t.title}</span>
            <span className="text-[10px] font-mono" style={{ color: "var(--tertiary)" }}>{new Date(t.dueDate).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })} · {t.effort}</span>
          </button>
        ))}
        {tomorrowH > capacity && <p className="text-[11px] mt-1" style={{ color: "var(--critical)" }}>Amanhã já passa da sua capacidade. Veja Bem-estar e Carga Diária.</p>}
        {late.length > 0 && (
          <>
            <p className="text-[11px] font-semibold mt-3 mb-1" style={{ color: "var(--critical)" }}>Atrasadas: replanejar para amanhã?</p>
            {late.map(t => (
              <div key={t.id} className="flex items-center gap-2 py-1">
                <span className="text-[12px] flex-1 truncate" style={{ color: "var(--text)" }}>{t.title}</span>
                <button onClick={() => moveToTomorrow(t)} className="text-[11px] font-semibold px-2 py-1 rounded-lg" style={{ background: "var(--sunken)", color: "var(--accent)" }}>Para amanhã</button>
              </div>
            ))}
          </>
        )}
      </Card>

      <Card title="Comece pela mais rápida" accent="var(--warning)">
        {quickest ? (
          <>
            <p className="text-[13px] font-semibold" style={{ color: "var(--text)" }}>{quickest.title}</p>
            <p className="text-[11px]" style={{ color: "var(--sub)" }}>{quickest.effort} · {quickest.project}</p>
            <button disabled={timer?.taskId === quickest.id}
              onClick={() => { startTimer(quickest.id); notify(`▶ Cronômetro iniciado: ${quickest.title}`); }}
              className="mt-2 w-full py-2 rounded-lg text-[12px] font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50" style={{ background: "var(--sunken)", color: "var(--warning)" }}>
              <Play size={12} /> {timer?.taskId === quickest.id ? "Cronômetro rodando" : "Iniciar agora"}
            </button>
          </>
        ) : <p className="text-[12px]" style={{ color: "var(--sub)" }}>Nenhuma tarefa pendente com esforço estimado.</p>}
      </Card>

      <Card title="Checkpoints" sub="Marcos de progresso das subtarefas, distribuídos entre a criação da tarefa e o prazo.">
        {!cpTask && <p className="text-[12px]" style={{ color: "var(--sub)" }}>Crie subtarefas numa tarefa para acompanhar checkpoints.</p>}
        {cpTask && (
          <>
            <select value={cpTask.id} onChange={e => setCpId(e.target.value)} className={`${inputCls} w-full mb-3`} style={inputStyle}>
              {withSubs.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}
            </select>
            <div className="flex gap-2">
              {cps.map(({ cp, at, state }) => (
                <div key={cp} className="flex-1 text-center">
                  <div className="h-8 rounded-lg flex items-center justify-center text-xs font-bold mb-1"
                    style={state === "ok" ? { background: "var(--success)", color: "#fff" } : state === "late" ? { background: "var(--critical)", color: "#fff" } : { background: "var(--sunken)", color: "var(--sub)" }}>
                    {state === "ok" ? <CheckCircle2 size={14} /> : `${cp}%`}
                  </div>
                  <p className="text-[9px]" style={{ color: state === "late" ? "var(--critical)" : "var(--tertiary)" }}>
                    {at.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} {at.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                  </p>
                </div>
              ))}
            </div>
            <p className="text-[12px] mt-2" style={{ color: progress >= expected ? "var(--success)" : "var(--critical)" }}>
              {progress}% feito · o esperado agora era {expected}%{progress >= expected ? ". Em dia!" : ". Um pouco atrás."}
            </p>
            <button onClick={() => setOpenId(cpTask.id)} className="text-[12px] font-semibold mt-1" style={{ color: "var(--accent)" }}>Abrir tarefa</button>
          </>
        )}
      </Card>
      {openTask && <TaskDetailModal task={openTask} isDark={isDark} onClose={() => setOpenId(null)} />}
    </div>
  );
}
