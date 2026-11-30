import { useEffect, useRef } from "react";
import { Capacitor } from "@capacitor/core";
import { Geolocation } from "@capacitor/geolocation";
import { LocalNotifications } from "@capacitor/local-notifications";
import { useTasks, isDone, type AppTask } from "../telas/tarefas/context/TaskContext";
import { Geofences, isAndroid, type Region } from "./geofences";

// Distância em metros entre dois pontos (fórmula de haversine)
export function distanceM(a: { latitude: number; longitude: number }, b: { lat: number; lng: number }) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.latitude) * rad;
  const dLng = (b.lng - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371e3 * Math.asin(Math.sqrt(h));
}

export const fmtDist = (m: number) => m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`;

// id numérico estável para a notificação (o Android exige int)
const notifId = (taskId: string) => [...taskId].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7) & 0x7fffffff;

async function notifyNative(t: AppTask) {
  if (!Capacitor.isNativePlatform()) return;
  if ((await LocalNotifications.requestPermissions()).display !== "granted") return;
  await LocalNotifications.schedule({
    notifications: [{ id: notifId(t.id), title: `Você está perto de ${t.location!.label}`, body: t.title, extra: { taskId: t.id } }],
  });
}

// Dois caminhos (US06):
//  - com o app fechado: cercas nativas do Android (plugin Geofences), que mostram a notificação sozinhas;
//  - com o app aberto: acompanha o GPS e mostra um aviso na tela (e a notificação, se as cercas não estão ativas).
// O toque na notificação abre a tarefa (evento "openTask" do plugin, ou useNotificationActions para as locais).
export function useLocationReminders(onOpenTask: (id: string) => void) {
  const { tasks, notify } = useTasks();
  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;
  const active = tasks.some(t => t.location && !isDone(t));
  const nativeFences = useRef(false);

  // Mantém as cercas iguais às tarefas abertas com local; refaz ao voltar para o app (permissão pode ter mudado)
  const regionsKey = JSON.stringify(tasks.filter(t => t.location && !isDone(t) && !t.archived).map(t => ({
    id: t.id, lat: t.location!.lat, lng: t.location!.lng, radius: t.location!.radius, title: t.title, label: t.location!.label,
  })));
  useEffect(() => {
    if (!isAndroid()) return;
    const sync = () => Geofences.sync({ regions: JSON.parse(regionsKey) as Region[] })
      .then(s => { nativeFences.current = s.background && (s.registered ?? 0) > 0; })
      .catch(() => { nativeFences.current = false; });
    sync();
    const onVis = () => { if (document.visibilityState === "visible") sync(); };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [regionsKey]);

  const openRef = useRef(onOpenTask);
  openRef.current = onOpenTask;
  useEffect(() => {
    if (!isAndroid()) return;
    const sub = Geofences.addListener("openTask", d => openRef.current(d.taskId));
    return () => { sub.then(s => s.remove()); };
  }, []);

  useEffect(() => {
    if (!active) return;
    const inside = new Set<string>();
    let watchId: string | null = null;
    let cancelled = false;
    Geolocation.watchPosition({ enableHighAccuracy: true }, pos => {
      if (!pos) return;
      for (const t of tasksRef.current) {
        if (!t.location || isDone(t)) continue;
        const d = distanceM(pos.coords, t.location);
        if (d <= t.location.radius && !inside.has(t.id)) {
          inside.add(t.id);
          notify(`📍 Perto de ${t.location.label}: ${t.title}`);
          // com as cercas nativas ativas, a notificação já vem delas (evita aviso duplicado)
          if (!nativeFences.current) notifyNative(t).catch(() => {});
        } else if (d > t.location.radius * 1.5) {
          inside.delete(t.id); // saiu da área: avisa de novo na próxima vez que chegar
        }
      }
    }).then(id => { if (cancelled) Geolocation.clearWatch({ id }); else watchId = id; }).catch(() => {});
    return () => { cancelled = true; if (watchId) Geolocation.clearWatch({ id: watchId }); };
  }, [active, notify]);
}
