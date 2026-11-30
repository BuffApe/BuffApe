# The coding agent's image, written by ape agents write from buffcore.config.ts's agents list
#: change the list and run it again, never this file.
FROM node:24.20.0@sha256:be23f54a88d34e8824c741b19b91064094f92c1c97b194144bfc8b50d67258e2
# Codex reads the repository's .codex/config.toml only in a folder it trusts.
RUN npm install --global --no-fund --no-audit pnpm@9.15.4 @anthropic-ai/claude-code@2.1.293 @openai/codex@0.161.0 opencode-ai@1.18.35 \
 && mkdir -p /home/node/.codex \
 && printf '[projects."/work"]\ntrust_level = "trusted"\n' > /home/node/.codex/config.toml \
 && chown -R node:node /home/node
USER node
WORKDIR /work
