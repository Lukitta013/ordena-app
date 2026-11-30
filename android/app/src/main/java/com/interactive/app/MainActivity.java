package com.interactive.app;

import android.content.Intent;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;
import com.interactive.app.geofence.GeofencePlugin;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // US06: lembretes por local com o app fechado (plugin local, ver geofence/)
        registerPlugin(GeofencePlugin.class);
        super.onCreate(savedInstanceState);
        GeofencePlugin.handleIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        GeofencePlugin.handleIntent(intent);
    }
}
