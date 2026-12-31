let pending: { link: string; playback: string; token: string; expires: number } | undefined;

export function prepareReelShare(link: string, playback: string, token: string) {
  pending = { link, playback, token, expires: Date.now() + 600000 };
}

// Only count the selected reel after Telegram acknowledges this particular DM draft.
export function confirmReelShare(text?: string) {
  if (!pending || pending.expires < Date.now() || text !== pending.link) return;
  const { token, playback } = pending;
  pending = undefined;
  void fetch('https://kiwigram-bot.onrender.com/v1/reels?signal', {
    method: 'POST', keepalive: true, credentials: 'omit', referrerPolicy: 'no-referrer',
    body: JSON.stringify({ token, playback, action: 'share' }),
  }).catch(() => undefined);
}
