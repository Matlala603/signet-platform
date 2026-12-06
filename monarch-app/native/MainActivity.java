package com.kanairy.monarch;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import com.kanairy.monarch.vpn.MonarchVpnPlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MonarchVpnPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
