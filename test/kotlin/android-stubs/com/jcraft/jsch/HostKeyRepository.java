package com.jcraft.jsch;
public interface HostKeyRepository {
  int CHANGED = 2, NOT_INCLUDED = 1, OK = 0;
  int check(String host, byte[] key);
  void add(HostKey hostkey, UserInfo ui);
  void remove(String host, String type);
  void remove(String host, String type, byte[] key);
  HostKey[] getHostKey();
  HostKey[] getHostKey(String host, String type);
  String getKnownHostsRepositoryID();
}
