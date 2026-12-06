package com.jcraft.jsch;
import java.io.*; import java.net.*;
public interface SocketFactory {
  Socket createSocket(String host, int port) throws IOException, UnknownHostException;
  InputStream getInputStream(Socket socket) throws IOException;
  OutputStream getOutputStream(Socket socket) throws IOException;
}
