// A sample: every piece of prune's UI on top of the real app, in both themes.
// Opened with window.__prune.sample(); it renders nothing of the app and changes nothing in it.
import { useState } from 'react';
import { t } from './i18n';
import type { Host, ThemeChoice } from './host';
import { CommentPin, Composer, Dock, Panel, TopBar, batteryStyles as b } from './components/Battery';
import type { Tool } from './components/Battery';
import { ElementLabel, GateOutline, GatePanel } from './components/Gate';
import { Button } from './components/controls';

export function Sample({ host, onClose }: { host: Host; onClose: () => void }) {
  const [tool, setTool] = useState<Tool>('select');
  const [theme, setTheme] = useState<ThemeChoice>(host.theme());
  const [composer, setComposer] = useState(true);
  const [comments, setComments] = useState([{ id: 'a', n: 1, text: 'The title wraps under the menu button at this width.', caseLabel: t('case.width') + ' 375', status: 'open' as const }]);
  const gateRect = { x: 560, y: 560, width: 420, height: 56 };
  return (
    <div className={b.screen} data-prune-sample="" data-panel="">
      <TopBar name="BookingListItem" file="apps/web/modules/bookings/components/BookingListItem.tsx" onClose={onClose} />
      <div className={b.viewport} data-tool={tool}>
        <div className={b.frameTitle} style={{ left: 40, top: 76 }}><span className={b.frameTitleText}>{t('case.text3')}</span></div>
        <div className={b.frame} data-selected="" style={{ left: 40, top: 100, width: 420, height: 120 }} />
        <div className={b.frameTitle} style={{ left: 492, top: 76 }}><span className={b.frameTitleText}>{t('case.width')}</span><span className={b.frameMeta}>375</span></div>
        <div className={b.frame} data-state="building" style={{ left: 492, top: 100, width: 375, height: 120 }}>
          <div className={b.frameState}><span className={b.spinner} aria-label={t('battery.building')} /></div>
        </div>
        <div className={b.frameTitle} style={{ left: 40, top: 252 }}><span className={b.frameTitleText}>{t('case.count0', { field: 'Bookings' })}</span></div>
        <div className={b.frame} style={{ left: 40, top: 276, width: 420, height: 96 }}>
          <div className={b.frameState}><span className={b.spinner} aria-label={t('battery.building')} /></div>
        </div>
        <div className={b.identical} style={{ left: 492, top: 276 }}>
          <Button variant="secondary" size="xs">{t('battery.show')}</Button>
        </div>
        <CommentPin n={1} x={180} y={160} active={composer} onClick={() => setComposer(true)} />
        <CommentPin n={2} x={300} y={190} status="read" />
        <CommentPin n={3} x={560} y={160} status="resolved" />
        {composer && <Composer keep="sample" x={212} y={136} destination={'BookingListItem › span · "Tue, 2 Dec"'}
          scopes={[{ value: 'spot', label: t('composer.thisSpot') }, { value: 'screen', label: t('composer.wholeScreen') }]} scope="spot" onScope={() => {}} onCancel={() => setComposer(false)}
          onAdd={(text) => { setComments((c) => [...c, { id: String(c.length + 1), n: c.length + 1, text, caseLabel: t('case.text3'), status: 'open' as const }]); setComposer(false); }} />}
        <Dock tool={tool} onTool={setTool} dark={theme === 'dark'} onDark={(x) => { const next = x ? 'dark' : 'light'; setTheme(next); host.setTheme(next); }} />
      </div>
      <Panel selectedCase={{ name: t('case.text3'), detail: 'title, description', chain: 'BookingListItem › BookingItem' }} comments={comments} activeComment="a" onComment={() => {}} onCopy={() => {}} />
      <div style={{ position: 'fixed', inset: 0, pointerEvents: 'none' }}>
        <GateOutline rect={gateRect} pinned />
        <ElementLabel rect={gateRect} name="BookingListItem" pinned />
        <GatePanel rect={gateRect} name="BookingListItem" parent="BookingListInner" viewport={{ width: innerWidth, height: innerHeight }} onOpen={() => {}} onSelectParent={() => {}} onClose={() => {}} />
      </div>
    </div>
  );
}
