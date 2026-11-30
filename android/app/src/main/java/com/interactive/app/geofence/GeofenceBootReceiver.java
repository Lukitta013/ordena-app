package com.interactive.app.geofence;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** O Android apaga as cercas ao reiniciar o celular ou atualizar o app: registra de novo. */
public class GeofenceBootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(action) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            try {
                GeofenceStore.register(context);
            } catch (Exception ignored) {
                // sem Play Services ou sem permissão: o aviso com o app aberto continua funcionando
            }
        }
    }
}
