package org.json;
import java.util.*;
/** Small test stand-in for org.json (JVM only, never packaged). */
public class JSONArray {
  final List<Object> list = new ArrayList<>();
  public JSONArray() {}
  public JSONArray(Collection<?> c) { list.addAll(c); }
  public JSONArray put(Object o) { list.add(o); return this; }
  public int length() { return list.size(); }
  public JSONObject optJSONObject(int i) { Object o = i < list.size() ? list.get(i) : null; return o instanceof JSONObject ? (JSONObject) o : null; }
  public String optString(int i) { return i < list.size() ? String.valueOf(list.get(i)) : ""; }
  @Override public String toString() { return JSONObject.write(this); }
}
