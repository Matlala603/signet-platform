package com.jcraft.jsch;
import java.io.*;
public class Channel {
  public void setInputStream(InputStream in) throws IOException {}
  public void setOutputStream(OutputStream out) throws IOException {}
  public void connect(int timeout) throws JSchException {}
  public boolean isConnected() { return true; }
  public boolean isClosed() { return false; }
  public void disconnect() {}
}
