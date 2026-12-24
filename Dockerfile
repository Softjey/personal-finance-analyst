# Node 24 LTS, multi-stage. The app keeps everything in /data: mount a persistent disk there.
FROM node:24-alpine AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Link to the source code in the footer; built into the pages.
ARG NEXT_PUBLIC_REPO_URL
ENV NEXT_PUBLIC_REPO_URL=$NEXT_PUBLIC_REPO_URL BUILD_STANDALONE=1
# sharp is only for next/image, which the app does not use.
RUN npm run build && rm -rf .next/standalone/node_modules/sharp .next/standalone/node_modules/@img

FROM node:24-alpine
LABEL org.opencontainers.image.title="Personal Finance Analyst" \
  org.opencontainers.image.description="Upload your bank statements. AI shows where your money goes." \
  org.opencontainers.image.source="https://github.com/Softjey/personal-finance-analyst" \
  org.opencontainers.image.licenses="MIT"
RUN apk add --no-cache su-exec
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 DATA_DIR=/data
# The server, with its worker threads and WASM, and only the packages it loads.
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY LICENSE ./
COPY --chmod=755 docker/entrypoint.sh /usr/local/bin/entrypoint.sh
RUN mkdir /data && chown node:node /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD wget -q -O /dev/null "http://127.0.0.1:$PORT/api/health" || exit 1
# No USER here on purpose: the entrypoint takes ownership of the mounted disk and then drops to "node".
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
CMD ["node", "server.js"]
