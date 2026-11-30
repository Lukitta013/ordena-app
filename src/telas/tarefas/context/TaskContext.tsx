import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  type AppSubtask,
  addSubtask as treeAdd,
  updateSubtask as treeUpdate,
  removeSubtask as treeRemove,
  toggleSubtask as treeToggle,
  genId,
} from "../utils/subtaskTree";
import { buildMock, isMock } from "../utils/mock";

// ── Types ─────────────────────────────────────────────────────────

export type Project = string;

export type Priority = "Alta" | "Média" | "Baixa";
export type Status = string;
export type Quadrant = "Q1" | "Q2" | "Q3" | "Q4";

export type AppTask = {
  id: string;
  title: string;
  description: string;
  project: Project;
  priority: Priority;
  status: Status;
  dueDate: string;
  effort: string;
  quadrant: Quadrant;
  subtasks: AppSubtask[];
  tags?: string[];
  dependsOn?: string[];
  notes?: TaskNote[];
  attachments?: Attachment[];
  location?: TaskLocation;
  recurrence?: Recurrence;
  archived?: boolean;
  createdAt?: string;
  completedAt?: string;
  updatedAt: string;
  syncPending: boolean;
};

export type TaskNote = { id: string; text: string; at: string };
// O conteúdo do arquivo fica no IndexedDB (utils/anexos.ts); aqui só os metadados
export type Attachment = { id: string; name: string; type: string; size: number; at: string };
// left: quantas repetições ainda faltam (sem valor = repete para sempre)
export type Recurrence = { freq: "Diária" | "Dias úteis" | "Semanal" | "Mensal"; left?: number; paused?: boolean };
export type Activity = { id: string; at: string; action: string; title: string };
export type TaskLocation = { label: string; lat: number; lng: number; radius: number };
export type Template = {
  id: string;
  name: string;
  data: Pick<AppTask, "title" | "description" | "project" | "priority" | "effort" | "subtasks" | "tags" | "notes" | "location" | "recurrence">;
};

// Tempo registrado numa tarefa (US16): cada play → pause vira uma sessão
export type TimeSession = { id: string; taskId: string; start: string; end: string };
export type Timer = { taskId: string; start: string };
// Metas pessoais (US24)
export type GoalKind = "saude" | "esporte" | "foco" | "leitura" | "estudo" | "financas" | "sono" | "agua" | "outros";
export type Goal = { id: string; metric: "tarefas" | "horas"; period: "dia" | "semana"; target: number; project?: string; kind?: GoalKind; name?: string };
// Automações "se-então" (US26)
export type RuleTrigger = "criar" | "concluir" | "atrasar";
export type RuleAction = { kind: "prioridade" | "status" | "tag" | "categoria"; value: string };
export type Rule = {
  id: string; active: boolean; trigger: RuleTrigger;
  project?: string; tag?: string;
  action: RuleAction;
  // tarefas em que a regra "atrasar" já rodou, para não repetir
  fired?: string[];
};

// ── Helpers ───────────────────────────────────────────────────────

export type Category = { name: string; desc: string; color: string; start?: string; end?: string };
export type StatusDef = { name: string; color: string };

// Não podem ser excluídas: recebem as tarefas de categorias/status removidos, e "Concluída" marca a tarefa como feita
export const FALLBACK_CATEGORY = "Pessoal";
export const FIXED_STATUSES = ["Pendente", "Concluída"];

const DEFAULT_DESCS: Record<string, string> = {
  Faculdade: "Disciplinas e trabalhos", Trabalho: "Projetos profissionais", Finanças: "Orçamento e contas",
  Saúde: "Rotina e bem-estar", Pessoal: "Metas pessoais", Lazer: "Entretenimento",
  Manutenção: "Casa e equipamentos", Projetos: "Iniciativas diversas",
};

const DEFAULT_STATUSES: StatusDef[] = [
  { name: "Pendente", color: "#94A3B8" },
  { name: "Em Andamento", color: "#60A5FA" },
  { name: "Em Revisão", color: "#A78BFA" },
  { name: "Bloqueada", color: "#FB7185" },
  { name: "Concluída", color: "#34D399" },
];

// Mapas lidos pelos componentes; o TaskProvider os mantém iguais às listas salvas
export const STATUS_COLORS: Record<string, string> = {};
export const PROJECT_COLORS: Record<Project, string> = {
  Faculdade: "#6366F1",
  Trabalho:  "#3B82F6",
  Finanças:  "#10B981",
  Saúde:     "#F43F5E",
  Pessoal:   "#F59E0B",
  Lazer:     "#D946EF",
  Manutenção:"#0EA5E9",
  Projetos:  "#8B5CF6",
};
const DEFAULT_CATEGORIES: Category[] = Object.entries(PROJECT_COLORS)
  .map(([name, color]) => ({ name, desc: DEFAULT_DESCS[name] ?? "", color }));

const load = <T,>(key: string, fallback: T): T => {
  try { return JSON.parse(localStorage.getItem(key) ?? "") as T; } catch { return fallback; }
};

// Ordem dentro do quadrante: atrasadas primeiro, depois prazo mais próximo, depois menor esforço; concluídas no fim
export const byUrgency = (a: AppTask, b: AppTask) =>
  Number(isDone(a)) - Number(isDone(b)) ||
  Number(isOverdue(b)) - Number(isOverdue(a)) ||
  a.dueDate.localeCompare(b.dueDate) ||
  parseEffort(a.effort) - parseEffort(b.effort);

// "Faculdade, prova" → ["faculdade", "prova"]
export const parseTags = (s: string) =>
  [...new Set(s.split(",").map(t => t.trim().toLowerCase()).filter(Boolean))];

export function deriveQuadrant(priority: Priority, dueDate: string): Quadrant {
  const now = new Date();
  const due = new Date(dueDate);
  const hoursUntil = (due.getTime() - now.getTime()) / 36e5;
  const important = priority !== "Baixa";
  const urgent = hoursUntil <= 24;
  if (important) return urgent ? "Q1" : "Q2";
  return urgent ? "Q3" : "Q4";
}

export const isDone = (t: AppTask) => t.status === "Concluída";
// Quando foi concluída; tarefas antigas (sem completedAt) usam a última alteração
export const completedAtOf = (t: AppTask) => t.completedAt ?? (isDone(t) ? t.updatedAt : undefined);

// Minutos registrados (sessões fechadas + o cronômetro rodando, se for desta tarefa)
export function minutesSpent(taskId: string, sessions: TimeSession[], timer: Timer | null, now = Date.now()) {
  let ms = 0;
  for (const s of sessions) if (s.taskId === taskId) ms += new Date(s.end).getTime() - new Date(s.start).getTime();
  if (timer?.taskId === taskId) ms += now - new Date(timer.start).getTime();
  return ms / 6e4;
}

// 96 → "1h36", 45 → "45m"
export function fmtMinutes(min: number) {
  const m = Math.round(min);
  const h = Math.floor(m / 60);
  return h ? `${h}h${m % 60 ? String(m % 60).padStart(2, "0") : ""}` : `${m}m`;
}

export const RULE_TRIGGERS: Record<RuleTrigger, string> = { criar: "Ao criar", concluir: "Ao concluir", atrasar: "Quando atrasar" };

const ruleMatches = (r: Rule, t: AppTask) =>
  r.active && (!r.project || t.project === r.project) && (!r.tag || (t.tags ?? []).includes(r.tag));

// Aplica as regras ativas do gatilho; devolve a tarefa alterada e as regras que rodaram
export function applyRules(rules: Rule[], trigger: RuleTrigger, task: AppTask): { task: AppTask; fired: Rule[] } {
  const fired: Rule[] = [];
  let t = task;
  for (const r of rules) {
    if (r.trigger !== trigger || !ruleMatches(r, t)) continue;
    const { kind, value } = r.action;
    if (kind === "prioridade") t = { ...t, priority: value as Priority, quadrant: deriveQuadrant(value as Priority, t.dueDate) };
    else if (kind === "status") t = { ...t, status: value };
    else if (kind === "categoria") t = { ...t, project: value };
    else if (kind === "tag" && !(t.tags ?? []).includes(value)) t = { ...t, tags: [...(t.tags ?? []), value] };
    fired.push(r);
  }
  return { task: t, fired };
}

export const describeRule = (r: Rule) => {
  const cond = [r.project && `em ${r.project}`, r.tag && `com #${r.tag}`].filter(Boolean).join(" e ");
  const act = r.action.kind === "prioridade" ? `prioridade ${r.action.value}`
    : r.action.kind === "status" ? `status ${r.action.value}`
    : r.action.kind === "categoria" ? `mover para ${r.action.value}` : `adicionar #${r.action.value}`;
  return { when: `${RULE_TRIGGERS[r.trigger]} tarefa${cond ? ` ${cond}` : ""}`, then: act };
};

const DEFAULT_RULES: Rule[] = [
  { id: "r1", active: true, trigger: "criar", tag: "prova", action: { kind: "prioridade", value: "Alta" } },
  { id: "r2", active: false, trigger: "atrasar", action: { kind: "tag", value: "atrasada" } },
  { id: "r3", active: false, trigger: "criar", project: "Trabalho", action: { kind: "status", value: "Em Andamento" } },
];
const DEFAULT_GOALS: Goal[] = [
  { id: "g1", metric: "tarefas", period: "dia", target: 3, kind: "outros" },
  { id: "g2", metric: "horas", period: "dia", target: 4, kind: "foco" },
  { id: "g3", metric: "tarefas", period: "semana", target: 5, project: "Saúde", kind: "saude" },
  { id: "g4", metric: "tarefas", period: "semana", target: 4, project: "Faculdade", kind: "estudo" },
];

// Dependências ainda abertas; ids de tarefas excluídas são ignorados (assim o "Desfazer" não perde nada)
export const blockersOf = (t: AppTask, all: AppTask[]) =>
  all.filter(x => t.dependsOn?.includes(x.id) && !isDone(x));

// true se "depId" já depende (direta ou indiretamente) de "taskId": a nova dependência fecharia um ciclo
export function wouldCycle(all: AppTask[], taskId: string, depId: string): boolean {
  const seen = new Set<string>();
  const stack = [depId];
  while (stack.length) {
    const id = stack.pop()!;
    if (id === taskId) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(all.find(x => x.id === id)?.dependsOn ?? []));
  }
  return false;
}

// Próximo prazo de uma tarefa recorrente: avança a partir do prazo atual até cair no futuro
function step(d: Date, freq: Recurrence["freq"]) {
  if (freq === "Diária") d.setDate(d.getDate() + 1);
  else if (freq === "Dias úteis") { do d.setDate(d.getDate() + 1); while (d.getDay() === 0 || d.getDay() === 6); }
  else if (freq === "Semanal") d.setDate(d.getDate() + 7);
  else d.setMonth(d.getMonth() + 1);
}
export function nextDue(dueDate: string, freq: Recurrence["freq"]): string {
  const d = new Date(dueDate);
  do step(d, freq); while (d.getTime() <= Date.now());
  return toLocalInput(d);
}

// Próximas ocorrências de uma rotina até "until" (sem contar a atual), para a agenda mostrar todas.
// Respeita "repetir mais N vezes" e rotina pausada.
export function futureOccurrences(t: AppTask, until: Date): Date[] {
  const rec = t.recurrence;
  if (!rec || rec.paused || isDone(t) || t.archived) return [];
  const out: Date[] = [];
  const d = new Date(t.dueDate);
  const max = rec.left ?? Infinity;
  while (out.length < max && out.length < 400) {
    step(d, rec.freq);
    if (d > until) break;
    out.push(new Date(d));
  }
  return out;
}

export const freshCopy = (nodes: AppSubtask[]): AppSubtask[] =>
  nodes.map(n => ({ ...n, id: genId(), completed: false, children: freshCopy(n.children) }));
export const isOverdue = (t: AppTask) => !isDone(t) && new Date(t.dueDate).getTime() < Date.now();
export const sameDay = (iso: string, d: Date) => new Date(iso).toDateString() === d.toDateString();

// "2h", "1h30", "45m" → horas
export function parseEffort(e: string): number {
  const m = e.trim().match(/^(?:(\d+)h)?\s*(\d+)?m?$/i);
  if (!m) return 0;
  const h = Number(m[1] ?? 0);
  const min = Number(m[2] ?? 0);
  return m[1] ? h + min / 60 : min / 60;
}

// ── Seed data ─────────────────────────────────────────────────────

// Formato do <input type="datetime-local"> no fuso local (toISOString usaria UTC)
export const toLocalInput = (d: Date) =>
  new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);

const TODAY = new Date();
const fmt = toLocalInput;
// Horário "de gente": hora cheia, entre 8h e 22h (fora disso vai para as 18h do mesmo dia)
const plausible = (d: Date) => {
  if (d.getMinutes()) d.setHours(d.getHours() + 1, 0, 0, 0);
  if (d.getHours() < 8 || d.getHours() > 22) d.setHours(18, 0, 0, 0);
  return fmt(d);
};
const addH = (h: number) => plausible(new Date(TODAY.getTime() + h * 36e5));
const addD = (d: number) => plausible(new Date(TODAY.getTime() + d * 864e5));

const SEED: AppTask[] = [
  {
    id: "t1",
    title: "Estudar Árvores AVL para a prova de quarta",
    description:
      "Revisar rotações e balanceamento. Resolver exercícios do Cormen capítulo 13.",
    project: "Faculdade",
    priority: "Alta",
    status: "Em Andamento",
    dueDate: addH(6),
    effort: "2h",
    quadrant: "Q1",
    updatedAt: new Date().toISOString(),
    syncPending: false,
    subtasks: [
      {
        id: "s1a",
        title: "Revisar conceito de fator de balanceamento",
        completed: true,
        children: [
          { id: "s1a1", title: "Entender os casos -1, 0 e +1", completed: true, children: [] },
          { id: "s1a2", title: "Anotar a fórmula de altura da subárvore", completed: true, children: [] },
        ],
      },
      {
        id: "s1b",
        title: "Implementar rotações no caderno",
        completed: true,
        children: [
          { id: "s1b1", title: "Rotação simples à esquerda (RR)", completed: true, children: [] },
          { id: "s1b2", title: "Rotação simples à direita (LL)", completed: true, children: [] },
          { id: "s1b3", title: "Rotação dupla LR e RL", completed: false, dueDate: addH(10), children: [] },
        ],
      },
      { id: "s1c", title: "Resolver 5 exercícios práticos da lista 4", completed: false, children: [] },
      { id: "s1d", title: "Refazer o exercício 3 da prova anterior como simulado", completed: false, children: [] },
    ],
  },
  {
    id: "t2",
    title: "Finalizar relatório de Estatística Aplicada",
    description:
      "Análise exploratória com Python/Pandas, gráficos com Matplotlib e conclusões.",
    project: "Faculdade",
    priority: "Média",
    status: "Em Revisão",
    dueDate: addD(1),
    effort: "3h",
    quadrant: "Q2",
    updatedAt: new Date().toISOString(),
    syncPending: false,
    subtasks: [
      { id: "s2a", title: "Coletar os dados da pesquisa no Google Forms", completed: true, children: [] },
      {
        id: "s2b",
        title: "Calcular as medidas descritivas",
        completed: true,
        children: [
          { id: "s2b1", title: "Média, mediana e moda", completed: true, children: [] },
          { id: "s2b2", title: "Desvio padrão e variância", completed: true, children: [] },
        ],
      },
      {
        id: "s2c",
        title: "Montar os gráficos no Excel",
        completed: false,
        children: [
          { id: "s2c1", title: "Gráfico de barras por faixa de idade", completed: false, children: [] },
          { id: "s2c2", title: "Boxplot comparativo", completed: false, dueDate: addD(1), children: [] },
        ],
      },
      { id: "s2d", title: "Redigir conclusão e formatar em ABNT", completed: false, children: [] },
      { id: "s2e", title: "Revisar ortografia e exportar o PDF final", completed: false, children: [] },
    ],
  },
  {
    id: "t3",
    title: "Pagar fatura do Nubank antes do vencimento",
    description: "Verificar o valor total e pagar via PIX ou débito automático.",
    project: "Finanças",
    priority: "Alta",
    status: "Pendente",
    dueDate: addH(18),
    effort: "10m",
    quadrant: "Q1",
    updatedAt: new Date().toISOString(),
    syncPending: false,
    subtasks: [
      { id: "s3a", title: "Abrir app Nubank e verificar fatura", completed: false, children: [] },
      { id: "s3b", title: "Conferir lançamentos desconhecidos", completed: false, children: [] },
      { id: "s3c", title: "Efetuar pagamento via PIX", completed: false, children: [] },
    ],
  },
  {
    id: "t4",
    title: "Comprar suplementos e vitaminas na farmácia",
    description: "Whey, vitamina D3+K2, ômega 3, creatina. Checar desconto do plano.",
    project: "Saúde",
    priority: "Alta",
    status: "Pendente",
    dueDate: addH(4),
    effort: "30m",
    quadrant: "Q1",
    updatedAt: new Date().toISOString(),
    syncPending: false,
    subtasks: [
      { id: "s4a", title: "Conferir lista de suplementos em falta", completed: false, children: [] },
      { id: "s4b", title: "Ir à Farmácia São João", completed: false, children: [] },
    ],
  },
  {
    id: "t5",
    title: "Treino de perna — Leg day completo",
    description: "Agachamento, leg press, cadeira extensora, flexão e panturrilha.",
    project: "Saúde",
    priority: "Média",
    status: "Pendente",
    dueDate: addH(8),
    effort: "1h30",
    quadrant: "Q2",
    updatedAt: new Date().toISOString(),
    syncPending: false,
    subtasks: [
      { id: "s5a", title: "Agachamento livre — 4x12", completed: false, children: [] },
      { id: "s5b", title: "Leg press 45° — 4x15", completed: false, children: [] },
      { id: "s5c", title: "Cadeira extensora — 3x15", completed: false, children: [] },
    ],
  },
  {
    id: "t6",
    title: "Agendar troca de óleo da moto na oficina",
    description: "Motor já com 4.000km desde a última troca. Verificar filtro de ar também.",
    project: "Manutenção",
    priority: "Baixa",
    status: "Pendente",
    dueDate: addD(5),
    effort: "20m",
    quadrant: "Q4",
    updatedAt: new Date().toISOString(),
    syncPending: false,
    subtasks: [],
  },
  {
    id: "t7",
    title: "Fechar o relatório semanal de horas",
    description: "Consolidar horas, resumo do que fiz e guardar as evidências antes das 9h.",
    project: "Trabalho",
    priority: "Alta",
    status: "Em Andamento",
    dueDate: addD(1),
    effort: "45m",
    quadrant: "Q1",
    updatedAt: new Date().toISOString(),
    syncPending: false,
    subtasks: [
      { id: "s7a", title: "Consolidar as horas trabalhadas da semana", completed: true,  children: [] },
      { id: "s7b", title: "Escrever o resumo das entregas",            completed: false, children: [] },
      { id: "s7c", title: "Guardar as evidências na pasta da semana",  completed: false, children: [] },
    ],
  },
  {
    id: "t8",
    title: "Sessão de cinema com os amigos no sábado",
    description: "Combinar o filme, confirmar presença e comprar ingressos com antecedência.",
    project: "Lazer",
    priority: "Baixa",
    status: "Pendente",
    dueDate: addD(6),
    effort: "3h",
    quadrant: "Q4",
    updatedAt: new Date().toISOString(),
    syncPending: false,
    subtasks: [
      { id: "s8a", title: "Confirmar presença no grupo do WhatsApp", completed: false, children: [] },
      { id: "s8b", title: "Comprar os ingressos pelo app do cinema",  completed: false, children: [] },
    ],
  },
];

// ── Context ───────────────────────────────────────────────────────

const HISTORY_MAX = 500;

type ToastMsg = { id: string; text: string; undoTask?: AppTask };

type TaskCtx = {
  // Só as tarefas ativas; as arquivadas ficam em archivedTasks
  tasks: AppTask[];
  archivedTasks: AppTask[];
  history: Activity[];
  toast: ToastMsg | null;
  createTask: (data: Omit<AppTask, "id" | "updatedAt" | "syncPending">) => string;
  updateTask: (id: string, patch: Partial<AppTask>) => void;
  deleteTask: (id: string) => void;
  restoreTask: (task: AppTask) => void;
  addSubtaskFn: (taskId: string, parentId: string | null, title: string) => void;
  updateSubtaskFn: (taskId: string, stId: string, patch: Partial<Omit<AppSubtask, "children">>) => void;
  removeSubtaskFn: (taskId: string, stId: string) => void;
  toggleSubtaskFn: (taskId: string, stId: string) => void;
  dismissToast: () => void;
  categories: Category[];
  saveCategory: (oldName: string | null, cat: Category) => void;
  removeCategory: (name: string) => void;
  statuses: StatusDef[];
  saveStatus: (oldName: string | null, st: StatusDef) => void;
  removeStatus: (name: string) => void;
  notify: (text: string) => void;
  duplicateTask: (id: string) => void;
  templates: Template[];
  saveTemplate: (task: AppTask, name: string) => void;
  removeTemplate: (id: string) => void;
  createFromTemplate: (id: string) => void;
  // Tarefa a abrir na tela Tarefas (toque numa notificação, por exemplo)
  focusTaskId: string | null;
  setFocusTaskId: (id: string | null) => void;
  // US16: cronômetro e sessões de tempo
  sessions: TimeSession[];
  timer: Timer | null;
  startTimer: (taskId: string) => void;
  stopTimer: () => void;
  addTime: (taskId: string, minutes: number) => void;
  removeSession: (id: string) => void;
  // US24
  goals: Goal[];
  setGoals: (g: Goal[]) => void;
  // Dados de exemplo (6 meses)
  hasMock: boolean;
  removeMock: () => void;
  // US26
  rules: Rule[];
  setRules: (r: Rule[]) => void;
};

const Ctx = createContext<TaskCtx | null>(null);

export function useTasks() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useTasks must be used inside TaskProvider");
  return ctx;
}

// Dados de exemplo de 6 meses: refeitos a cada abertura do app, sempre terminando ontem,
// para os gráficos (Painel, Bem-estar, Metas, Projeções) estarem sempre com os últimos 6 meses
let mockOnce: ReturnType<typeof buildMock> | undefined;
const pendingMock = () => (mockOnce ??= buildMock());

// Tarefas de exemplo em aberto que já venceram voltam para esta semana (mesmo deslocamento do exemplo
// original a partir de agora), para o Gantt, a agenda e os alertas mostrarem algo atual
function refreshSeed(t: AppTask): AppTask {
  const s = SEED.find(x => x.id === t.id);
  if (!s || isDone(t)) return t;
  // horários estranhos de versões anteriores (03:04, 21:04...) também são ajustados
  const due = new Date(t.dueDate);
  const odd = due.getMinutes() !== 0 || due.getHours() < 8 || due.getHours() > 22;
  if (!odd && due.getTime() > Date.now()) return t;
  return { ...t, dueDate: s.dueDate, quadrant: deriveQuadrant(t.priority, s.dueDate) };
}

export function TaskProvider({ children }: { children: ReactNode }) {
  const [allTasks, setTasks] = useState<AppTask[]>(() => {
    let list: AppTask[];
    try { list = JSON.parse(localStorage.getItem("ordena-tasks") ?? "") as AppTask[]; } catch { list = SEED; }
    list = [...list.filter(t => !isMock(t.id)).map(refreshSeed), ...pendingMock().tasks];
    // Tarefas de antes da data de criação: usa o "Criou" do histórico ou a última alteração
    const hist = load<Activity[]>("ordena-historico", []);
    return list.map(t => t.createdAt ? t : {
      ...t, createdAt: [...hist].reverse().find(h => h.action.startsWith("Criou") && h.title === t.title)?.at ?? t.updatedAt,
    });
  });
  useEffect(() => { localStorage.setItem("ordena-tasks", JSON.stringify(allTasks)); }, [allTasks]);
  const tasks = useMemo(() => allTasks.filter(t => !t.archived), [allTasks]);
  const archivedTasks = useMemo(() => allTasks.filter(t => t.archived), [allTasks]);
  const allRef = useRef(allTasks);
  allRef.current = allTasks;

  // Histórico de atividades (US12): as 200 mais recentes ficam salvas no aparelho
  const [history, setHistory] = useState<Activity[]>(() => {
    const real = load<Activity[]>("ordena-historico", []);
    return [...real.filter(h => !isMock(h.id)), ...pendingMock().history].sort((a, b) => b.at.localeCompare(a.at)).slice(0, HISTORY_MAX);
  });
  useEffect(() => { localStorage.setItem("ordena-historico", JSON.stringify(history)); }, [history]);
  const log = useCallback((action: string, title: string) =>
    setHistory(prev => [{ id: genId(), at: new Date().toISOString(), action, title }, ...prev].slice(0, HISTORY_MAX)), []);
  const [toast, setToast] = useState<ToastMsg | null>(null);
  const [categories, setCategories] = useState<Category[]>(() => load("ordena-categorias", DEFAULT_CATEGORIES));
  const [statuses, setStatuses] = useState<StatusDef[]>(() => load("ordena-status", DEFAULT_STATUSES));
  useEffect(() => { localStorage.setItem("ordena-categorias", JSON.stringify(categories)); }, [categories]);
  useEffect(() => { localStorage.setItem("ordena-status", JSON.stringify(statuses)); }, [statuses]);
  categories.forEach(c => { PROJECT_COLORS[c.name] = c.color; });
  statuses.forEach(st => { STATUS_COLORS[st.name] = st.color; });

  // Criar (oldName null) ou editar; renomear leva as tarefas junto
  const saveCategory = useCallback((oldName: string | null, cat: Category) => {
    setCategories(prev => oldName === null ? [...prev, cat] : prev.map(c => c.name === oldName ? cat : c));
    if (oldName && oldName !== cat.name) setTasks(prev => prev.map(t => t.project === oldName ? { ...t, project: cat.name } : t));
  }, []);
  const removeCategory = useCallback((name: string) => {
    if (name === FALLBACK_CATEGORY) return;
    setCategories(prev => prev.filter(c => c.name !== name));
    setTasks(prev => prev.map(t => t.project === name ? { ...t, project: FALLBACK_CATEGORY } : t));
  }, []);
  const saveStatus = useCallback((oldName: string | null, st: StatusDef) => {
    setStatuses(prev => oldName === null ? [...prev, st] : prev.map(x => x.name === oldName ? st : x));
    if (oldName && oldName !== st.name) setTasks(prev => prev.map(t => t.status === oldName ? { ...t, status: st.name } : t));
  }, []);
  const removeStatus = useCallback((name: string) => {
    if (FIXED_STATUSES.includes(name)) return;
    setStatuses(prev => prev.filter(x => x.name !== name));
    setTasks(prev => prev.map(t => t.status === name ? { ...t, status: "Pendente" } : t));
  }, []);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((text: string, undoTask?: AppTask) => {
    const id = genId();
    setToast({ id, text, undoTask });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 5000);
  }, []);

  const dismissToast = useCallback(() => {
    setToast(null);
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  const [templates, setTemplates] = useState<Template[]>(() => load("ordena-modelos", []));
  useEffect(() => { localStorage.setItem("ordena-modelos", JSON.stringify(templates)); }, [templates]);
  const [focusTaskId, setFocusTaskId] = useState<string | null>(null);

  // ── Tempo (US16) ──
  const [sessions, setSessions] = useState<TimeSession[]>(() => {
    const real = load<TimeSession[]>("ordena-tempo", []);
    return [...pendingMock().sessions, ...real.filter(s => !isMock(s.id))];
  });
  const hasMock = useMemo(() => allTasks.some(t => isMock(t.id)), [allTasks]);
  const removeMock = useCallback(() => {
    setTasks(prev => prev.filter(t => !isMock(t.id)));
    setSessions(prev => prev.filter(s => !isMock(s.id) && !isMock(s.taskId)));
    setHistory(prev => prev.filter(h => !isMock(h.id)));
  }, []);
  const [timer, setTimer] = useState<Timer | null>(() => load("ordena-cronometro", null));
  useEffect(() => { localStorage.setItem("ordena-tempo", JSON.stringify(sessions)); }, [sessions]);
  useEffect(() => { localStorage.setItem("ordena-cronometro", JSON.stringify(timer)); }, [timer]);
  const timerRef = useRef(timer);
  timerRef.current = timer;
  const closeTimer = useCallback(() => {
    const cur = timerRef.current;
    if (!cur) return;
    // Sessões de menos de 1 minuto não contam
    if (Date.now() - new Date(cur.start).getTime() >= 6e4)
      setSessions(prev => [...prev, { id: genId(), taskId: cur.taskId, start: cur.start, end: new Date().toISOString() }].slice(-4000));
    timerRef.current = null;
    setTimer(null);
  }, []);
  const startTimer = useCallback((taskId: string) => {
    closeTimer();
    const t = { taskId, start: new Date().toISOString() };
    timerRef.current = t;
    setTimer(t);
  }, [closeTimer]);
  const addTime = useCallback((taskId: string, minutes: number) => {
    const end = new Date();
    setSessions(prev => [...prev, { id: genId(), taskId, start: new Date(end.getTime() - minutes * 6e4).toISOString(), end: end.toISOString() }]);
  }, []);
  const removeSession = useCallback((id: string) => setSessions(prev => prev.filter(s => s.id !== id)), []);

  // ── Metas (US24) e automações (US26) ──
  const [goals, setGoals] = useState<Goal[]>(() => load("ordena-metas", DEFAULT_GOALS));
  useEffect(() => { localStorage.setItem("ordena-metas", JSON.stringify(goals)); }, [goals]);
  const [rules, setRules] = useState<Rule[]>(() => load("ordena-automacoes", DEFAULT_RULES));
  useEffect(() => { localStorage.setItem("ordena-automacoes", JSON.stringify(rules)); }, [rules]);
  const rulesRef = useRef(rules);
  rulesRef.current = rules;

  // "Quando atrasar": confere ao abrir e a cada minuto; cada regra roda uma vez por tarefa
  useEffect(() => {
    const check = () => {
      const late = allRef.current.filter(t => !t.archived && isOverdue(t));
      const pending = rulesRef.current.filter(r => r.active && r.trigger === "atrasar");
      if (!late.length || !pending.length) return;
      const changes = new Map<string, AppTask>();
      const firedBy = new Map<string, string[]>();
      for (const t of late) {
        const rs = pending.filter(r => !r.fired?.includes(t.id));
        if (!rs.length) continue;
        const { task, fired } = applyRules(rs, "atrasar", t);
        if (!fired.length) continue;
        changes.set(t.id, task);
        fired.forEach(r => firedBy.set(r.id, [...(firedBy.get(r.id) ?? []), t.id]));
      }
      if (!firedBy.size) return;
      setRules(prev => prev.map(r => firedBy.has(r.id) ? { ...r, fired: [...(r.fired ?? []), ...firedBy.get(r.id)!].slice(-500) } : r));
      if (changes.size) {
        setTasks(prev => prev.map(t => changes.has(t.id) ? { ...changes.get(t.id)!, syncPending: true, updatedAt: new Date().toISOString() } : t));
        changes.forEach(t => log("Automação", t.title));
      }
    };
    check();
    const iv = setInterval(check, 6e4);
    return () => clearInterval(iv);
  }, [log]);

  const saveTemplate = useCallback((t: AppTask, name: string) => {
    const { title, description, project, priority, effort, subtasks, tags, notes, location } = t;
    const { recurrence } = t;
    setTemplates(prev => [...prev, { id: genId(), name, data: { title, description, project, priority, effort, subtasks, tags, notes, location, recurrence } }]);
    showToast("✓ Modelo salvo");
  }, [showToast]);
  const removeTemplate = useCallback((id: string) => setTemplates(prev => prev.filter(x => x.id !== id)), []);

  const markSync = (id: string) =>
    setTasks(prev => prev.map(t => t.id === id ? { ...t, syncPending: true, updatedAt: new Date().toISOString() } : t));

  const createTask = useCallback((data: Omit<AppTask, "id" | "updatedAt" | "syncPending">) => {
    const id = `task-${genId()}`;
    const now = new Date().toISOString();
    const { task, fired } = applyRules(rulesRef.current, "criar", { ...data, id, createdAt: now, updatedAt: now, syncPending: true });
    setTasks(prev => [task, ...prev]);
    showToast(fired.length ? `✓ Tarefa criada · ${fired.length} automação${fired.length > 1 ? "ões" : ""} aplicada${fired.length > 1 ? "s" : ""}` : "✓ Tarefa criada");
    log("Criou", task.title);
    if (fired.length) log("Automação", task.title);
    return id;
  }, [showToast, log]);

  const updateTask = useCallback((id: string, patch: Partial<AppTask>) => {
    const old = allRef.current.find(t => t.id === id);
    if (!old) return;
    const now = new Date().toISOString();
    const concluding = patch.status === "Concluída" && !isDone(old);
    // Tarefa recorrente (US13): concluir cria a próxima ocorrência, sem anexos nem dependências
    const rec = old.recurrence;
    let next: AppTask | null = null;
    if (concluding && rec && !rec.paused && (rec.left ?? 1) > 0) {
      const dueDate = nextDue(old.dueDate, rec.freq);
      next = {
        ...old, id: `task-${genId()}`, status: "Pendente", dueDate, quadrant: deriveQuadrant(old.priority, dueDate),
        subtasks: freshCopy(old.subtasks), attachments: undefined, dependsOn: undefined,
        recurrence: rec.left === undefined ? rec : { ...rec, left: rec.left - 1 },
        createdAt: now, completedAt: undefined, updatedAt: now, syncPending: true,
      };
    }
    const reopening = patch.status !== undefined && patch.status !== "Concluída" && isDone(old);
    let merged: AppTask = { ...old, ...patch, syncPending: true, updatedAt: now };
    if (concluding) merged.completedAt = now;
    if (reopening) merged.completedAt = undefined;
    let fired: Rule[] = [];
    if (concluding) ({ task: merged, fired } = applyRules(rulesRef.current, "concluir", merged));
    // Concluir para o cronômetro da tarefa
    if (concluding && timerRef.current?.taskId === id) closeTimer();
    setTasks(prev => [...(next ? [next] : []), ...prev.map(t => t.id === id ? merged : t)]);
    if (fired.length) log("Automação", merged.title);

    const title = patch.title ?? old.title;
    if (concluding) log("Concluiu", title);
    else if (patch.status && patch.status !== old.status && isDone(old)) log("Reabriu", title);
    else if (patch.archived !== undefined && patch.archived !== !!old.archived) log(patch.archived ? "Arquivou" : "Desarquivou", title);
    else log("Editou", title);
    if (next) {
      log("Repetiu", next.title);
      showToast(`✓ Concluída. Próxima em ${new Date(next.dueDate).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}`);
    } else if (patch.archived !== undefined) showToast(patch.archived ? "✓ Tarefa arquivada" : "✓ Tarefa de volta à lista");
    else showToast("✓ Alterações salvas");
  }, [showToast, log, closeTimer]);

  const deleteTask = useCallback((id: string) => {
    const task = allRef.current.find(t => t.id === id);
    setTasks(prev => prev.filter(t => t.id !== id));
    if (task) log("Excluiu", task.title);
    showToast("✓ Tarefa excluída", task);
  }, [showToast, log]);

  // Cópias não levam anexos (o arquivo é do original) nem dependências
  const fromData = useCallback((data: Template["data"], title: string) => {
    const dueDate = toLocalInput(new Date(Date.now() + 7 * 864e5));
    const task: AppTask = {
      ...data, title, id: `task-${genId()}`, status: "Pendente", dueDate, attachments: undefined, dependsOn: undefined,
      createdAt: new Date().toISOString(), completedAt: undefined,
      quadrant: deriveQuadrant(data.priority, dueDate), subtasks: freshCopy(data.subtasks),
      updatedAt: new Date().toISOString(), syncPending: true,
    };
    setTasks(prev => [task, ...prev]);
  }, []);

  const duplicateTask = useCallback((id: string) => {
    const t = tasks.find(x => x.id === id);
    if (!t) return;
    fromData(t, `${t.title} (cópia)`);
    log("Duplicou", t.title);
    showToast("✓ Cópia criada com prazo daqui a 7 dias");
  }, [tasks, fromData, showToast, log]);

  const createFromTemplate = useCallback((id: string) => {
    const tpl = templates.find(x => x.id === id);
    if (!tpl) return;
    fromData(tpl.data, tpl.data.title);
    log("Criou do modelo", tpl.data.title);
    showToast(`✓ Tarefa criada do modelo "${tpl.name}"`);
  }, [templates, fromData, showToast, log]);

  const restoreTask = useCallback((task: AppTask) => {
    setTasks(prev => [task, ...prev.filter(t => t.id !== task.id)]);
    dismissToast();
    showToast("✓ Tarefa restaurada");
    log("Restaurou", task.title);
  }, [showToast, dismissToast, log]);

  const withSubtrees = useCallback((
    taskId: string,
    fn: (tree: AppSubtask[]) => AppSubtask[],
  ) => {
    setTasks(prev => prev.map(t =>
      t.id === taskId
        ? { ...t, subtasks: fn(t.subtasks), syncPending: true, updatedAt: new Date().toISOString() }
        : t,
    ));
    showToast("✓ Subtarefa atualizada");
  }, [showToast]);

  const addSubtaskFn = useCallback((taskId: string, parentId: string | null, title: string) => {
    withSubtrees(taskId, tree => treeAdd(tree, parentId, title));
  }, [withSubtrees]);

  const updateSubtaskFn = useCallback((taskId: string, stId: string, patch: Partial<Omit<AppSubtask, "children">>) => {
    withSubtrees(taskId, tree => treeUpdate(tree, stId, patch));
  }, [withSubtrees]);

  const removeSubtaskFn = useCallback((taskId: string, stId: string) => {
    withSubtrees(taskId, tree => treeRemove(tree, stId));
  }, [withSubtrees]);

  const toggleSubtaskFn = useCallback((taskId: string, stId: string) => {
    setTasks(prev => prev.map(t =>
      t.id === taskId
        ? { ...t, subtasks: treeToggle(t.subtasks, stId), syncPending: true, updatedAt: new Date().toISOString() }
        : t,
    ));
  }, []);

  return (
    <Ctx.Provider value={{
      tasks, archivedTasks, history, toast,
      createTask, updateTask, deleteTask, restoreTask,
      addSubtaskFn, updateSubtaskFn, removeSubtaskFn, toggleSubtaskFn,
      dismissToast,
      categories, saveCategory, removeCategory,
      statuses, saveStatus, removeStatus,
      notify: showToast, duplicateTask,
      templates, saveTemplate, removeTemplate, createFromTemplate,
      focusTaskId, setFocusTaskId,
      sessions, timer, startTimer, stopTimer: closeTimer, addTime, removeSession,
      goals, setGoals, rules, setRules, hasMock, removeMock,
    }}>
      {children}
    </Ctx.Provider>
  );
}
