/** Raw YouTube iframe events put state in `info`; wrappers may use `data`. */
export function hasTrailerEnded(message: {
  event?: string;
  data?: unknown;
  info?: unknown;
} | null): boolean {
  if (message?.event === "onStateChange") {
    return message.info === 0 || message.data === 0;
  }
  if (message?.event !== "infoDelivery" || !message.info || typeof message.info !== "object") {
    return false;
  }
  return "playerState" in message.info && message.info.playerState === 0;
}