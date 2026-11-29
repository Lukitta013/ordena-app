import { useEffect } from "react";
import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import { useTasks, minutesSpent, parseEffort, fmtMinutes } from "../telas/tarefas/context/TaskContext";

// Aviso de "tempo estimado acabou" (US16): ao iniciar o cronômetro, agenda uma notificação para o momento
// em que o tempo gasto alcança o esforço estimado da tarefa. Pausar, trocar de tarefa ou mudar a estimativa
// cancela e reagenda. Com o app aberto aparece também um aviso na tela.
const TIMER_NOTIF = 808080;

export function useTimerAlert() {
  const { tasks, sessions, timer, notify } = useTasks();
  const task = timer ? tasks.find(t => t.id === timer.taskId) : undefined;
  const effort = task?.effort ?? "";

  useEffect(() => {
    if (!timer || !task) return;
    const est = parseEffort(effort) * 60;
    const left = (est - minutesSpent(task.id, sessions, timer)) * 6e4;
    if (est <= 0 || left <= 0) return;
    const title = "⏰ Tempo estimado acabou";
    const body = `${task.title} · estimado ${fmtMinutes(est)}`;
    const fireAt = Date.now() + left;
    const t = setTimeout(() => notify(`${title}: ${task.title}`), left);
    const native = Capacitor.isNativePlatform();
    if (native) {
      LocalNotifications.requestPermissions()
        .then(p => { if (p.display === "granted") return LocalNotifications.schedule({
          notifications: [{ id: TIMER_NOTIF, title, body, schedule: { at: new Date(fireAt), allowWhileIdle: true }, extra: { taskId: task.id } }],
        }); })
        .catch(() => {});
    }
    return () => {
      clearTimeout(t);
      // Só cancela se ainda não tocou (assim a notificação entregue fica na bandeja)
      if (native && Date.now() < fireAt) LocalNotifications.cancel({ notifications: [{ id: TIMER_NOTIF }] }).catch(() => {});
    };
    // sessions fica de fora: com o cronômetro rodando, só muda quando ele para (e aí timer muda junto)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timer?.taskId, timer?.start, effort, task?.id]);
}
