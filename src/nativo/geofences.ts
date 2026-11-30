import { useEffect, useState } from "react";
import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";

// Plugin nativo do próprio app (android/app/src/main/java/com/interactive/app/geofence):
// registra cercas no Google Play Services para avisar ao chegar num lugar mesmo com o app fechado (US06).
export type Region = { id: string; lat: number; lng: number; radius: number; title: string; label: string };
type GeoStatus = { fine: boolean; background: boolean; registered?: number };
interface GeofencesPlugin {
  sync(o: { regions: Region[] }): Promise<GeoStatus>;
  getStatus(): Promise<GeoStatus>;
  requestBackground(): Promise<GeoStatus>;
  openSettings(): Promise<void>;
  addListener(e: "openTask", f: (d: { taskId: string }) => void): Promise<PluginListenerHandle>;
}
export const Geofences = registerPlugin<GeofencesPlugin>("Geofences");
export const isAndroid = () => Capacitor.getPlatform() === "android";

// Estado da permissão "o tempo todo", atualizado ao voltar para o app (depois de mexer nas configurações)
export function useBackgroundStatus() {
  const [status, setStatus] = useState<GeoStatus | null>(null);
  useEffect(() => {
    if (!isAndroid()) return;
    const check = () => Geofences.getStatus().then(setStatus).catch(() => setStatus(null));
    check();
    const onVis = () => { if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);
  return status;
}
