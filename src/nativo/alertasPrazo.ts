import { useEffect, useRef } from "react";
import { Capacitor } from "@capacitor/core";
import { LocalNotifications, type LocalNotificationSchema } from "@capacitor/local-notifications";
import { useTasks, isDone, sameDay, deriveQuadrant, toLocalInput, type AppTask } from "../telas/tarefas/context/TaskContext";

// Alertas progressivos de prazo e resumo diário (US11), com notificações agendadas no Android.
// Ficam agendadas no sistema, então chegam mesmo com o app fechado.

export type AlertConfig = { enabled: boolean; summary: boolean; summaryHour: number };
const CFG_KEY = "ordena-alertas";
const IDS_KEY = "ordena-alertas-ids";

const read = <T,>(key: string, fallback: T): T => {
  try { return JSON.parse(localStorage.getItem(key) ?? "") as T; } catch { return fallback; }
};
export const loadAlertConfig = () => read<AlertConfig>(CFG_KEY, { enabled: true, summary: true, summaryHour: 8 });
export const saveAlertConfig = (c: AlertConfig) => localStorage.setItem(CFG_KEY, JSON.stringify(c));

// Régua de avisos: quanto falta para o prazo em cada notificação
export const STEPS = [
  { h: 24, label: "Vence em 1 dia" },
  { h: 2, label: "Vence em 2 horas" },
  { h: 0.5, label: "Vence em 30 minutos" },
  { h: 0, label: "O prazo chegou" },
  { h: -1, label: "Prazo passou há 1 hora" },
];

// Botões na notificação de prazo: concluir ou adiar sem abrir o app; tocar no corpo abre a tarefa
const ACTION_TYPE = "ordena-prazo";
let actionsReady: Promise<unknown> | null = null;
const registerActions = () => actionsReady ??= LocalNotifications.registerActionTypes({
  types: [{ id: ACTION_TYPE, actions: [{ id: "concluir", title: "Concluir" }, { id: "adiar", title: "Adiar 1 dia" }] }],
}).catch(() => {});
const hhmm = (d: Date) => d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

// id numérico estável (o Android exige int); "salt" separa os avisos da mesma tarefa
const hashId = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 11) & 0x7fffffff;

export function summaryText(tasks: AppTask[], day: Date) {
  const open = tasks.filter(t => !isDone(t));
  const dueToday = open.filter(t => sameDay(t.dueDate, day)).length;
  const late = open.filter(t => new Date(t.dueDate) < new Date(day.toDateString())).length;
  const parts = [`${dueToday} vence${dueToday === 1 ? "" : "m"} hoje`];
  if (late) parts.push(`${late} atrasada${late === 1 ? "" : "s"}`);
  parts.push(`${open.length} em aberto`);
  return parts.join(" · ");
}

function buildNotifications(tasks: AppTask[], cfg: AlertConfig): LocalNotificationSchema[] {
  const now = Date.now();
  const list: LocalNotificationSchema[] = [];
  for (const t of tasks) {
    if (isDone(t)) continue;
    const due = new Date(t.dueDate).getTime();
    const base = { actionTypeId: ACTION_TYPE, extra: { taskId: t.id } };
    for (const s of STEPS) {
      const at = due - s.h * 36e5;
      if (at <= now) continue;
      list.push({ ...base, id: hashId(`${t.id}:${s.h}`), title: s.label, body: `${t.title} · prazo ${hhmm(new Date(due))}`, schedule: { at: new Date(at), allowWhileIdle: true } });
    }
    // No dia do prazo, de manhã (na hora do resumo): "vence hoje às HH:MM"
    const morning = new Date(due);
    morning.setHours(cfg.summaryHour, 0, 0, 0);
    if (morning.getTime() > now && due - morning.getTime() > 3 * 36e5)
      list.push({ ...base, id: hashId(`${t.id}:hoje`), title: `Vence hoje às ${hhmm(new Date(due))}`, body: t.title, schedule: { at: morning, allowWhileIdle: true } });
  }
  // shortcut: o resumo é calculado ao agendar (7 dias à frente) e refeito sempre que as tarefas mudam ou o app abre
  if (cfg.summary) {
    for (let i = 0; i < 7; i++) {
      const day = new Date();
      day.setDate(day.getDate() + i);
      day.setHours(cfg.summaryHour, 0, 0, 0);
      if (day.getTime() <= now) continue;
      list.push({ id: hashId(`resumo:${i}`), title: "Resumo do dia", body: summaryText(tasks, day), schedule: { at: day, allowWhileIdle: true } });
    }
  }
  return list;
}

// Uma reprogramação por vez, para não cancelar o que a anterior acabou de agendar
let queue: Promise<unknown> = Promise.resolve();
export function rescheduleAlerts(tasks: AppTask[]) {
  const run = queue.then(async () => {
    const old = read<number[]>(IDS_KEY, []);
    if (old.length) await LocalNotifications.cancel({ notifications: old.map(id => ({ id })) });
    const cfg = loadAlertConfig();
    // O Android limita os alarmes agendados por app: ficam os 60 mais próximos
    const list = cfg.enabled ? buildNotifications(tasks, cfg).sort((a, b) => a.schedule!.at!.getTime() - b.schedule!.at!.getTime()).slice(0, 60) : [];
    if (list.length) { await registerActions(); await LocalNotifications.schedule({ notifications: list }); }
    localStorage.setItem(IDS_KEY, JSON.stringify(list.map(n => n.id)));
    return list.length;
  });
  queue = run.catch(() => {});
  return run;
}

export async function requestNotificationAccess() {
  if (!Capacitor.isNativePlatform()) return false;
  return (await LocalNotifications.requestPermissions()).display === "granted";
}

// Resumo na hora (botão "Enviar resumo agora")
export async function sendSummaryNow(tasks: AppTask[]) {
  const body = summaryText(tasks, new Date());
  if (await requestNotificationAccess())
    await LocalNotifications.schedule({ notifications: [{ id: hashId("resumo:agora"), title: "Resumo do dia", body }] });
  return body;
}

// Com os alertas ligados, cada mudança nas tarefas reprograma as notificações alguns segundos depois.
// Na primeira vez pede a permissão de notificação do Android.
export function useDeadlineAlerts() {
  const { tasks } = useTasks();
  const asked = useRef(false);
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || !loadAlertConfig().enabled) return;
    const timer = setTimeout(async () => {
      if (!asked.current) { asked.current = true; await requestNotificationAccess().catch(() => false); }
      rescheduleAlerts(tasks).catch(() => {});
    }, 3000);
    return () => clearTimeout(timer);
  }, [tasks]);
}

// Toque numa notificação (prazo, cronômetro, local): abre a tarefa no detalhe, onde dá para editar.
// Os botões "Concluir" e "Adiar 1 dia" resolvem direto, sem abrir a tarefa.
export function useNotificationActions(onOpenTask: (id: string) => void) {
  const { tasks, updateTask, notify } = useTasks();
  const ref = useRef({ onOpenTask, tasks, updateTask, notify });
  ref.current = { onOpenTask, tasks, updateTask, notify };
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const sub = LocalNotifications.addListener("localNotificationActionPerformed", e => {
      const id = e.notification.extra?.taskId as string | undefined;
      const { onOpenTask, tasks, updateTask, notify } = ref.current;
      const t = tasks.find(x => x.id === id);
      if (!id) return;
      if (e.actionId === "concluir" && t) {
        updateTask(id, { status: "Concluída" });
        notify(`✓ Concluída: ${t.title}`);
      } else if (e.actionId === "adiar" && t) {
        // Mesmo horário, um dia depois do prazo (e nunca antes de amanhã)
        const d = new Date(t.dueDate);
        d.setDate(d.getDate() + 1);
        while (d.getTime() < Date.now() + 36e5) d.setDate(d.getDate() + 1);
        const dueDate = toLocalInput(d);
        updateTask(id, { dueDate, quadrant: deriveQuadrant(t.priority, dueDate) });
        notify(`✓ "${t.title}" adiada para ${d.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" })}`);
      } else onOpenTask(id);
    });
    return () => { sub.then(s => s.remove()); };
  }, []);
}
