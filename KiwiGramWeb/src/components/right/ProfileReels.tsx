import { memo, useEffect, useState } from '../../lib/teact/teact';

import './ProfileReels.scss';

const API = 'https://kiwigram-bot.onrender.com/v1/reels';
type Tile = { id: string; views: number; caption: string };

function ProfileReels({ creator }: { creator: string }) {
  const [items, setItems] = useState<Tile[]>([]);
  const [after, setAfter] = useState('');
  const [more, setMore] = useState(false);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(false);
    void fetch(API + '?' + new URLSearchParams({ creator, after }).toString(), {
      signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer',
    }).then(async (response) => {
      if (!response.ok) throw new Error();
      const page = await response.json();
      if (!Array.isArray(page.items)) throw new Error();
      if (!controller.signal.aborted) {
        setItems((prev) => (after ? [...prev, ...page.items] : page.items));
        setMore(Boolean(page.more));
      }
    }).catch(() => {
      if (!controller.signal.aborted) setError(true);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [creator, after, attempt]);

  return (
    <div className="ProfileReels">
      {items.map((tile) => (
        <button
          type="button"
          key={tile.id}
          className="ProfileReelCover"
          aria-label={tile.caption + ' - ' + tile.views + ' views'}
          onClick={() => window.dispatchEvent(new CustomEvent('kiwi-open-reel', { detail: tile.id }))}
        >
          <img src={'https://reels.kiwiapi.net/media?cover=1&video=' + tile.id} alt={tile.caption} loading="lazy" />
          <span>
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 12Q12 0 20 12Q12 24 4 12Z" fill="none" stroke="currentColor" stroke-width="2" />
              <circle cx="12" cy="12" r="3" fill="currentColor" />
            </svg>
            {tile.views.toLocaleString()}
          </span>
        </button>
      ))}
      {loading && <small>Loading reels...</small>}
      {!loading && !items.length && !error && <small>No public reels yet</small>}
      {!loading && (more || error) && (
        <button
          className="ProfileReelsMore"
          type="button"
          onClick={() => (error ? setAttempt(attempt + 1) : setAfter(items[items.length - 1].id))}
        >
          {error ? 'Retry' : 'Load more'}
        </button>
      )}
    </div>
  );
}

export default memo(ProfileReels);
