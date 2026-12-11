/**
 * Loaded into the ACP bridge's process on Windows (`node --import`), where no POSIX signal reaches
 * a child: the studio's `stop` message over the IPC channel, or the channel closing with the
 * studio, becomes the SIGTERM the bridge's stop sequence listens for (`acp/bridge.ts`). The channel
 * never keeps the bridge alive. Plain Node only.
 */
export {};

const stop = () => {
  process.emit('SIGTERM', 'SIGTERM');
};
process.on('message', (message) => {
  if (message === 'stop') stop();
});
process.on('disconnect', stop);
process.channel?.unref();
