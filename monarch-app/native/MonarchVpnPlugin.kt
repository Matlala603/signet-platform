package com.kanairy.monarch.vpn

import android.app.Activity
import android.net.VpnService
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "MonarchVpn")
class MonarchVpnPlugin : Plugin() {

    @PluginMethod
    fun connect(call: PluginCall) {
        val raw = call.getString("config")
        if (raw.isNullOrBlank()) { call.reject("No server config"); return }
        try {
            XrayConfigFactory.parse(raw, call.getString("label") ?: "")
        } catch (t: Throwable) {
            call.reject(t.message ?: "This server config is not valid"); return
        }
        val ask = VpnService.prepare(context)
        if (ask != null) startActivityForResult(call, ask, "permissionResult") else begin(call)
    }

    @ActivityCallback
    private fun permissionResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        if (result.resultCode == Activity.RESULT_OK) begin(call) else call.reject("VPN permission was declined")
    }

    private fun begin(call: PluginCall) {
        try {
            val parsed = XrayConfigFactory.parse(call.getString("config") ?: "", call.getString("label") ?: "")
            MonarchVpnService.start(context, parsed.configJson, call.getString("label") ?: parsed.label)
            call.resolve()
        } catch (t: Throwable) {
            call.reject(t.message ?: "Could not start the VPN")
        }
    }

    @PluginMethod
    fun disconnect(call: PluginCall) {
        MonarchVpnService.stop(context)
        call.resolve()
    }

    @PluginMethod
    fun status(call: PluginCall) {
        val o = JSObject()
        o.put("state", MonarchVpnService.state)
        o.put("message", MonarchVpnService.message)
        o.put("uptimeMs", MonarchVpnService.uptimeMs())
        o.put("label", MonarchVpnService.label)
        call.resolve(o)
    }

    @PluginMethod
    fun logs(call: PluginCall) {
        val arr = JSArray()
        MonarchVpnService.logs().forEach { arr.put(it) }
        val o = JSObject()
        o.put("lines", arr)
        call.resolve(o)
    }
}
