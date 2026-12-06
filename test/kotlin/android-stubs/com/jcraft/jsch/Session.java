package com.jcraft.jsch;
public class Session {
  public void setPassword(byte[] password) {}
  public void setConfig(String key, String value) {}
  public void setServerAliveInterval(int value) {}
  public void setServerAliveCountMax(int value) {}
  public void setSocketFactory(SocketFactory factory) {}
  public void connect(int timeout) throws JSchException {}
  public int setPortForwardingL(String bind, int local, String remote, int port) throws JSchException { return 15054; }
  public boolean isConnected() { return true; }
  public Channel openChannel(String type) throws JSchException { return new ChannelDirectTCPIP(); }
  public void disconnect() {}
}
