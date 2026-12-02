FROM node:22-bookworm-slim AS base

ENV DEBIAN_FRONTEND=noninteractive \
    ANDROID_HOME=/opt/android-sdk \
    ANDROID_SDK_ROOT=/opt/android-sdk \
    JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64 \
    GRADLE_USER_HOME=/data/cache/gradle \
    npm_config_cache=/data/cache/npm

RUN apt-get update && apt-get install -y --no-install-recommends \
    openjdk-17-jdk-headless git curl unzip zip xz-utils bash ca-certificates \
    python3 make g++ libc6 libstdc++6 libgcc-s1 lib32stdc++6 lib32z1 \
    && rm -rf /var/lib/apt/lists/*

# Android command-line tools and the pinned SDK packages used by the first target.
RUN mkdir -p ${ANDROID_HOME}/cmdline-tools && \
    curl -fsSL https://dl.google.com/android/repository/commandlinetools-linux-13114758_latest.zip -o /tmp/android-tools.zip && \
    unzip -q /tmp/android-tools.zip -d /tmp/android-tools && \
    mv /tmp/android-tools/cmdline-tools ${ANDROID_HOME}/cmdline-tools/latest && \
    rm -rf /tmp/android-tools /tmp/android-tools.zip && \
    yes | ${ANDROID_HOME}/cmdline-tools/latest/bin/sdkmanager --licenses >/dev/null || true && \
    ${ANDROID_HOME}/cmdline-tools/latest/bin/sdkmanager \
      "platform-tools" "platforms;android-37.0" "build-tools;37.0.0" >/dev/null && \
    if [ -d "${ANDROID_HOME}/platforms/android-37.0" ] && [ ! -e "${ANDROID_HOME}/platforms/android-37" ]; then \
      ln -s android-37.0 "${ANDROID_HOME}/platforms/android-37"; \
    fi

ENV PATH=${PATH}:${ANDROID_HOME}/platform-tools:${ANDROID_HOME}/cmdline-tools/latest/bin

WORKDIR /app
# Match the first target monorepo's declared package manager version.
RUN npm install --global npm@11.6.2
COPY package*.json ./
RUN npm install --no-audit --no-fund

COPY . .
RUN npm run build

RUN groupadd --system apkdeploy && useradd --system --gid apkdeploy --home-dir /data --shell /usr/sbin/nologin apkdeploy && \
    mkdir -p /data/builds /data/workspaces /data/logs /data/cache/gradle /data/cache/npm /data/home && \
    chown -R apkdeploy:apkdeploy /app /data /opt/android-sdk

USER apkdeploy
EXPOSE 3000
VOLUME ["/data"]
CMD ["npm", "start"]
