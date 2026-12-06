import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Bell, BellOff, Send } from 'lucide-react';

import { Button } from './components/ui/button';

type Settings = { fxAbove: number | null; fxBelow: number | null; rainEnabled: boolean; rainThreshold: number; rainHour: number };
type PushConfig = { publicKey: string; settings: Settings; devices: number; thisDevice: boolean };

function keyBytes(value: string) {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

async function request(path: string, init?: RequestInit) {
  const response = await fetch(path, { cache: 'no-store', ...init, headers: { 'Content-Type': 'application/json', ...init?.headers } });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(typeof body?.detail === 'string' ? body.detail : `요청에 실패했습니다 (HTTP ${response.status}).`);
  return body;
}

export function NotificationsPanel() {
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const [config, setConfig] = useState<PushConfig | null>(null);
  const [permission, setPermission] = useState<NotificationPermission>(supported ? Notification.permission : 'denied');
  const [thisDevice, setThisDevice] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [rate, setRate] = useState<number | null>(null);
  const [form, setForm] = useState({ fxAbove: '', fxBelow: '', rainEnabled: false, rainThreshold: '60', rainHour: '7' });

  const load = useCallback(async () => {
    try {
      const registration = supported ? await navigator.serviceWorker.ready : null;
      const subscription = await registration?.pushManager.getSubscription();
      const next: PushConfig = await request(`/api/push/config${subscription ? `?endpoint=${encodeURIComponent(subscription.endpoint)}` : ''}`);
      setConfig(next);
      setThisDevice(Boolean(subscription) && next.thisDevice);
      const { settings } = next;
      setForm({ fxAbove: settings.fxAbove?.toString() ?? '', fxBelow: settings.fxBelow?.toString() ?? '', rainEnabled: settings.rainEnabled,
        rainThreshold: String(settings.rainThreshold), rainHour: String(settings.rainHour) });
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : '불러오지 못했습니다.');
    }
  }, [supported]);

  useEffect(() => {
    void load();
    fetch('/api/market', { cache: 'no-store' }).then((response) => (response.ok ? response.json() : null))
      .then((body) => { if (body?.usdkrw) setRate(body.usdkrw.value); }).catch(() => undefined);
  }, [load]);

  async function run(action: () => Promise<string | void>) {
    setBusy(true);
    setMessage('');
    try {
      const done = await action();
      if (done) setMessage(done);
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : '실패했습니다.');
    } finally {
      setBusy(false);
    }
  }

  const enable = () => run(async () => {
    if (!config) return;
    const result = await Notification.requestPermission();
    setPermission(result);
    if (result !== 'granted') throw new Error('브라우저에서 알림 권한이 허용되지 않았습니다. 주소창의 사이트 설정에서 알림을 허용해 주세요.');
    const registration = await navigator.serviceWorker.ready;
    const subscription = (await registration.pushManager.getSubscription())
      ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(config.publicKey) });
    await request('/api/push/subscribe', { method: 'POST', body: JSON.stringify(subscription.toJSON()) });
    await load();
    return '이 기기의 알림을 켰습니다.';
  });

  const disable = () => run(async () => {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (subscription) {
      await request('/api/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint: subscription.endpoint }) });
      await subscription.unsubscribe();
    }
    await load();
    return '이 기기의 알림을 껐습니다.';
  });

  const test = () => run(async () => {
    const result = await request('/api/push/test', { method: 'POST' });
    return result.sent > 0 ? `${result.sent}대에 테스트 알림을 보냈습니다.` : '구독한 기기가 없어 보내지 못했습니다.';
  });

  const save = (event: FormEvent) => {
    event.preventDefault();
    return run(async () => {
      const number = (value: string) => (value.trim() === '' ? null : Number(value));
      const body = { fxAbove: number(form.fxAbove), fxBelow: number(form.fxBelow), rainEnabled: form.rainEnabled,
        rainThreshold: Number(form.rainThreshold), rainHour: Number(form.rainHour) };
      await request('/api/push/settings', { method: 'PUT', body: JSON.stringify(body) });
      await load();
      return '설정을 저장했습니다.';
    });
  };

  return <article className="manual-panel notifications">
    <header>
      <h2>푸시 알림</h2>
      <p>브라우저 알림으로 환율 임계값과 비·눈 예보를 알려 드립니다. 관리자 인증 후에만 켜고 끌 수 있습니다.</p>
    </header>

    {!supported && <p className="resource-error" role="status">이 브라우저는 푸시 알림을 지원하지 않습니다. iPhone은 사이트를 홈 화면에 추가한 앱에서 열어야 합니다(iOS 16.4 이상).</p>}

    <section aria-label="이 기기">
      <h3>이 기기</h3>
      <p>알림 권한: {permission === 'granted' ? '허용됨' : permission === 'denied' ? '차단됨' : '아직 묻지 않음'} · 이 기기 구독: {thisDevice ? '켜짐' : '꺼짐'} · 전체 구독 기기 {config?.devices ?? 0}대</p>
      <div className="notifications-actions">
        {thisDevice
          ? <Button type="button" variant="outline" disabled={busy} onClick={disable}><BellOff size={14} aria-hidden="true" />이 기기 알림 끄기</Button>
          : <Button type="button" disabled={busy || !supported || !config} onClick={enable}><Bell size={14} aria-hidden="true" />이 기기 알림 켜기</Button>}
        <Button type="button" variant="outline" disabled={busy || !config || config.devices === 0} onClick={test}><Send size={14} aria-hidden="true" />테스트 알림 보내기</Button>
      </div>
    </section>

    <form onSubmit={save} aria-label="알림 설정">
      <h3>환율 임계값</h3>
      <p className="notifications-note">USD/KRW{rate ? ` 현재 ${rate.toLocaleString('ko-KR', { minimumFractionDigits: 2 })}원` : ''}. 비워 두면 해당 알림을 끕니다. 값을 넘을 때 한 번만 알리고, 범위 안으로 돌아오면 다시 대기합니다. 환율은 하루 한 번 고시되므로 알림도 하루 한 번 이하입니다.</p>
      <div className="notifications-row">
        <label>이상이면 알림(원)<input type="number" step="0.01" min="0" inputMode="decimal" value={form.fxAbove} onChange={(event) => setForm({ ...form, fxAbove: event.target.value })} /></label>
        <label>이하이면 알림(원)<input type="number" step="0.01" min="0" inputMode="decimal" value={form.fxBelow} onChange={(event) => setForm({ ...form, fxBelow: event.target.value })} /></label>
      </div>

      <h3>비·눈 예보</h3>
      <p className="notifications-note">설정한 시각 이후 하루 한 번, 서울의 오늘 강수확률이 기준 이상이면 알립니다.</p>
      <label className="notifications-check"><input type="checkbox" checked={form.rainEnabled} onChange={(event) => setForm({ ...form, rainEnabled: event.target.checked })} />비·눈 예보 알림 사용</label>
      <div className="notifications-row">
        <label>강수확률 기준(%)<input type="number" min="10" max="100" step="5" value={form.rainThreshold} onChange={(event) => setForm({ ...form, rainThreshold: event.target.value })} /></label>
        <label>알림 시각(시, 한국시간)<input type="number" min="0" max="21" value={form.rainHour} onChange={(event) => setForm({ ...form, rainHour: event.target.value })} /></label>
      </div>
      <Button type="submit" disabled={busy || !config}>설정 저장</Button>
    </form>

    {message && <p role="status" className="notifications-message">{message}</p>}
  </article>;
}
