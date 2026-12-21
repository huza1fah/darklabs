FROM node:24-slim AS dependencies
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --no-fund --no-audit

FROM dependencies AS build
COPY . .
RUN npm run build && npm prune --omit=dev --no-audit --no-fund --ignore-scripts

FROM node:24-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 DARKLABS_DEMO=0
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY --from=build /app/src ./src
COPY --from=build /app/package.json /app/tsconfig.json /app/next.config.ts ./
COPY deploy/start.sh ./start.sh
USER node
EXPOSE 3000
ENTRYPOINT ["sh","./start.sh"]
CMD ["node","node_modules/next/dist/bin/next","start","-H","0.0.0.0","-p","3000"]
