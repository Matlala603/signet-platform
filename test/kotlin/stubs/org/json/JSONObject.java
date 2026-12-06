package org.json;
import java.util.*;
/** Small test stand-in for org.json (JVM only, never packaged). */
public class JSONObject {
  final Map<String, Object> map = new LinkedHashMap<>();
  public JSONObject() {}
  public JSONObject(String s) { Object o = new Parser(s).value(); if (!(o instanceof JSONObject)) throw new IllegalArgumentException("Not a JSON object"); map.putAll(((JSONObject) o).map); }
  public JSONObject put(String k, Object v) { map.put(k, v); return this; }
  public JSONObject put(String k, int v) { map.put(k, v); return this; }
  public JSONObject put(String k, boolean v) { map.put(k, v); return this; }
  public boolean has(String k) { return map.containsKey(k); }
  public String optString(String k) { return optString(k, ""); }
  public String optString(String k, String d) { Object v = map.get(k); return v == null ? d : v.toString(); }
  public String getString(String k) { if (!has(k)) throw new IllegalArgumentException("No value for " + k); return optString(k); }
  public int getInt(String k) { if (!has(k)) throw new IllegalArgumentException("No value for " + k); return optInt(k, 0); }
  public int optInt(String k) { return optInt(k, 0); }
  public int optInt(String k, int d) { try { return (int) Double.parseDouble(map.get(k).toString()); } catch (Exception e) { return d; } }
  public JSONObject optJSONObject(String k) { Object v = map.get(k); return v instanceof JSONObject ? (JSONObject) v : null; }
  public JSONArray optJSONArray(String k) { Object v = map.get(k); return v instanceof JSONArray ? (JSONArray) v : null; }
  @Override public String toString() { return write(this); }
  static String write(Object o) {
    if (o instanceof JSONObject) { StringJoiner j = new StringJoiner(",", "{", "}"); ((JSONObject) o).map.forEach((k, v) -> j.add(write(k) + ":" + write(v))); return j.toString(); }
    if (o instanceof JSONArray) { StringJoiner j = new StringJoiner(",", "[", "]"); ((JSONArray) o).list.forEach(v -> j.add(write(v))); return j.toString(); }
    if (o instanceof String) { StringBuilder b = new StringBuilder("\""); for (char c : ((String) o).toCharArray()) { if (c == '"' || c == '\\') b.append('\\').append(c); else if (c < 32) b.append(String.format("\\u%04x", (int) c)); else b.append(c); } return b.append('"').toString(); }
    return String.valueOf(o);
  }
  static class Parser {
    final String s; int i; Parser(String s) { this.s = s; }
    void ws() { while (i < s.length() && Character.isWhitespace(s.charAt(i))) i++; }
    char next() { ws(); return s.charAt(i++); }
    Object value() { ws(); char c = s.charAt(i);
      if (c == '{') { i++; JSONObject o = new JSONObject(); ws(); if (s.charAt(i) == '}') { i++; return o; } while (true) { String k = (String) value(); if (next() != ':') throw new IllegalArgumentException("bad JSON"); o.map.put(k, value()); char d = next(); if (d == '}') return o; if (d != ',') throw new IllegalArgumentException("bad JSON"); } }
      if (c == '[') { i++; JSONArray a = new JSONArray(); ws(); if (s.charAt(i) == ']') { i++; return a; } while (true) { a.list.add(value()); char d = next(); if (d == ']') return a; if (d != ',') throw new IllegalArgumentException("bad JSON"); } }
      if (c == '"') { i++; StringBuilder b = new StringBuilder(); while (true) { char d = s.charAt(i++); if (d == '"') return b.toString(); if (d == '\\') { char e = s.charAt(i++); if (e == 'u') { b.append((char) Integer.parseInt(s.substring(i, i + 4), 16)); i += 4; } else b.append(e == 'n' ? '\n' : e == 't' ? '\t' : e == 'r' ? '\r' : e); } else b.append(d); } }
      int j = i; while (i < s.length() && ",]}".indexOf(s.charAt(i)) < 0 && !Character.isWhitespace(s.charAt(i))) i++; String t = s.substring(j, i);
      if (t.equals("true")) return true; if (t.equals("false")) return false; if (t.equals("null")) return null; if (t.matches("-?\\d+")) return Long.parseLong(t); return Double.parseDouble(t); }
  }
}
