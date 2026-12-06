package com.jcraft.jsch;
public class JSch {
  public void setHostKeyRepository(HostKeyRepository repo) {}
  public Session getSession(String username, String host, int port) throws JSchException { return new Session(); }
  public void addIdentity(String name, byte[] prv, byte[] pub, byte[] pass) throws JSchException {}
}
