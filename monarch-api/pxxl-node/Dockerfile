FROM node:20-alpine
ARG XRAY_VERSION=v26.6.27
RUN apk add --no-cache unzip ca-certificates \
 && cd /tmp \
 && base=https://github.com/XTLS/Xray-core/releases/download/${XRAY_VERSION} \
 && wget -q $base/Xray-linux-64.zip $base/Xray-linux-64.zip.dgst \
 && want=$(grep -i '256' Xray-linux-64.zip.dgst | head -1 | awk '{print $NF}') \
 && echo "$want  Xray-linux-64.zip" | sha256sum -c - \
 && unzip -q Xray-linux-64.zip -d x \
 && install -m 755 x/xray /usr/local/bin/xray \
 && mkdir -p /usr/local/share/xray && cp x/*.dat /usr/local/share/xray/ \
 && rm -rf /tmp/*
ENV XRAY_LOCATION_ASSET=/usr/local/share/xray PORT=8080
WORKDIR /app
COPY package.json server.js ./
USER node
EXPOSE 8080
CMD ["node","server.js"]
