import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Bell, BellOff, Send } from 'lucide-react';

import { Button } from './components/ui/button';

type Settings = { forecastEnabled: boolean; forecastHour: number; fxEnabled: boolean; fxThreshold: number; fxHour: number };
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
  const [form, setForm] = useState({ forecastEnabled: true, forecastHour: '8', fxEnabled: true, fxThreshold: '0.5', fxHour: '9' })
  const [rate, setRate] = useState<{ value: number; changePercent: number | null } | null>(null);

  const load = useCallback(async () => {
    try {
      const registration = supported ? await navigator.serviceWorker.ready : null;
      const subscription = await registration?.pushManager.getSubscription();
      const next: PushConfig = await request(`/api/push/config${subscription ? `?endpoint=${encodeURIComponent(subscription.endpoint)}` : ''}`);
      setConfig(next);
      setThisDevice(Boolean(subscription) && next.thisDevice);
      const { settings } = next;
      setForm({ forecastEnabled: settings.forecastEnabled, forecastHour: String(settings.forecastHour),
        fxEnabled: settings.fxEnabled, fxThreshold: String(settings.fxThreshold), fxHour: String(settings.fxHour) });
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : '불러오지 못했습니다.');
    }
  }, [supported]);

  useEffect(() => {
    void load();
    fetch('/api/market', { cache: 'no-store' }).then((response) => (response.ok ? response.json() : null))
      .then((body) => { if (body?.usdkrw) setRate(body.usdkrw); }).catch(() => undefined);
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
      const body = { forecastEnabled: form.forecastEnabled, forecastHour: Number(form.forecastHour),
        fxEnabled: form.fxEnabled, fxThreshold: Number(form.fxThreshold), fxHour: Number(form.fxHour) };
      await request('/api/push/settings', { method: 'PUT', body: JSON.stringify(body) });
      await load();
      return '설정을 저장했습니다.';
    });
  };

  return <article className="manual-panel notifications">
    <header>
      <h2>푸시 알림</h2>
      <p>브라우저 알림으로 환율 변동률과 매일 아침 일기예보를 알려 드립니다. 관리자 인증 후에만 켜고 끌 수 있습니다.</p>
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
      <h3>환율 변동률</h3>
      <p className="notifications-note">USD/KRW{rate ? ` 현재 ${rate.value.toLocaleString('ko-KR', { minimumFractionDigits: 2 })}원${rate.changePercent === null ? '' : `(직전 고시 대비 ${rate.changePercent > 0 ? '+' : ''}${rate.changePercent}%)`}` : ''}. 설정한 시각(기본 오전 9시, 한국시간) 이후 새 고시값이 나왔으면 한 번 확인해, 직전 고시값보다 기준 % 이상 오르거나 내렸을 때만 알립니다. 환율은 유럽중앙은행이 영업일마다 한 번 고시하는 값이라 같은 값으로는 다시 알리지 않습니다.</p>
      <label className="notifications-check"><input type="checkbox" checked={form.fxEnabled} onChange={(event) => setForm({ ...form, fxEnabled: event.target.checked })} />환율 변동률 알림 사용</label>
      <div className="notifications-row">
        <label>변동률 기준(%, 오르거나 내림)<input type="number" min="0.1" max="20" step="0.1" value={form.fxThreshold} onChange={(event) => setForm({ ...form, fxThreshold: event.target.value })} /></label>
        <label>확인 시각(시, 한국시간)<input type="number" min="0" max="21" value={form.fxHour} onChange={(event) => setForm({ ...form, fxHour: event.target.value })} /></label>
      </div>

      <h3>일기예보</h3>
      <p className="notifications-note">설정한 시각(기본 오전 8시, 한국시간)에 하루 한 번, 서울의 오늘 오전·오후 날씨와 기온(최저~최고), 강수확률을 보내 드립니다.</p>
      <label className="notifications-check"><input type="checkbox" checked={form.forecastEnabled} onChange={(event) => setForm({ ...form, forecastEnabled: event.target.checked })} />매일 일기예보 알림 사용</label>
      <div className="notifications-row">
        <label>알림 시각(시, 한국시간)<input type="number" min="0" max="21" value={form.forecastHour} onChange={(event) => setForm({ ...form, forecastHour: event.target.value })} /></label>
      </div>
      <Button type="submit" disabled={busy || !config}>설정 저장</Button>
    </form>

    {message && <p role="status" className="notifications-message">{message}</p>}
  </article>;
}
