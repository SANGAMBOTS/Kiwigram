import { useEffect, useMemo, useState } from '@teact';
import { getGlobal } from '../../../global';

import options from './kiwiOptions.json';

export const webOptions = options.filter(({ key }) => key !== 'av_pulse').sort((a, b) => Number(b.key === 'enabled') - Number(a.key === 'enabled'));
export type ProfileOptions = Record<string, number>;
const changed = 'kiwi-profile-changed';
const sessions = new Map<string, ProfileOptions>();

export function readOptions(viewer = getGlobal().currentUserId): ProfileOptions {
  let saved: ProfileOptions = {};
  if (viewer) {
    try { saved = JSON.parse(localStorage.getItem('kiwi-profile-v2:' + viewer) || '{}') || {}; }
    catch { /* Storage disabled. */ }
    saved = sessions.get(viewer) || saved;
  }
  return Object.fromEntries(webOptions.map(({ key, choices, default: initial }) => {
    const v = saved[key];
    return [key, Number.isInteger(v) && v >= 0 && v < (choices.length || 2) ? v : initial];
  }));
}

export function useProfileOptions(viewer = getGlobal().currentUserId) {
  const [revision, refresh] = useState(0);
  useEffect(() => {
    const reload = () => refresh((v) => v + 1);
    function sync(e: StorageEvent) {
      if (e.key === 'kiwi-profile-v2:' + viewer || e.key === null) reload();
    }
    window.addEventListener(changed, reload);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(changed, reload);
      window.removeEventListener('storage', sync);
    };
  }, [viewer]);
  const config = useMemo(() => readOptions(viewer), [viewer, revision]);
  function update(key: string, value: number) {
    if (!viewer || viewer !== getGlobal().currentUserId) return;
    const next = { ...readOptions(viewer), [key]: value };
    try {
      localStorage.setItem('kiwi-profile-v2:' + viewer, JSON.stringify(next));
      sessions.delete(viewer);
    } catch { sessions.set(viewer, next); }
    window.dispatchEvent(new Event(changed));
  }
  return { config, update };
}

export function useGlass(viewer?: string) {
  const { config: c } = useProfileOptions(viewer);
  useEffect(() => {
    const root = document.documentElement;
    const glass = viewer && c.enabled && c.liquid_glass;
    root.dataset.kiwi = glass ? ['glass', c.glass_cards && 'cards', c.nav_pills && 'nav',
      c.press_swell && 'press', c.gpu_glass && 'blur'].filter(Boolean).join(' ') : '';
    root.style.setProperty('--k-light', ['10%', '5%', '17%'][c.glass_str]);
    root.style.setProperty('--k-rim', ['#ffffff40', '#ffffff88', 'transparent'][c.rim_style]);
    return () => { delete root.dataset.kiwi; };
  }, [viewer, c.enabled, c.liquid_glass, c.glass_cards, c.nav_pills, c.press_swell, c.gpu_glass, c.glass_str, c.rim_style]);
}
