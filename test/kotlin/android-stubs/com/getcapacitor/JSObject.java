package com.getcapacitor;
public class JSObject extends org.json.JSONObject {
public JSObject(){} @Override public JSObject put(String k,Object v){return this;} @Override public JSObject put(String k,int v){return this;} @Override public JSObject put(String k,boolean v){return this;} public JSObject put(String k,long v){return this;}
}
