FROM emscripten/emsdk:3.1.74
RUN apt-get update && apt-get install -y --no-install-recommends m4 flex bison texinfo && rm -rf /var/lib/apt/lists/*
