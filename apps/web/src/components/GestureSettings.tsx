import { ACTIONS, type ActionDef, type ActionId } from '../gestures/actions';
import { DEFAULT_SETTINGS, GESTURE_INFO, type GestureId, type GestureSettings } from '../gestures/settings';

const BUILT_IN: { icon: string; name: string; does: string }[] = [
  { icon: '✋', name: 'Open hand', does: 'Move the cursor' },
  { icon: '☝️', name: 'Point (index only)', does: 'Slow, precise cursor' },
  { icon: '🤏', name: 'Pinch thumb + index', does: 'Click · pinch twice = double-click' },
  { icon: '🤏…', name: 'Pinch and hold / move', does: 'Drag (release to drop)' },
  { icon: '🫰', name: 'Pinch thumb + middle', does: 'Right-click' },
  { icon: '✌️', name: 'Two fingers up', does: 'Scroll — move hand up / down' },
  { icon: '✊', name: 'Fist', does: 'Pause — reposition your hand without moving the cursor' },
];

const GESTURE_ORDER: GestureId[] = ['spread', 'together', 'swipeLeft', 'swipeRight', 'thumbsUp', 'fistHold'];

export default function GestureSettingsPanel({
  settings,
  onChange,
  onClose,
}: {
  settings: GestureSettings;
  onChange: (s: GestureSettings) => void;
  onClose: () => void;
}) {
  const set = <K extends keyof GestureSettings>(k: K, v: GestureSettings[K]) => onChange({ ...settings, [k]: v });
  const setAction = (g: GestureId, a: ActionId) =>
    onChange({ ...settings, actions: { ...settings.actions, [g]: a } });

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Hand gesture settings">
        <div className="sheet-head">
          <h2>Hand gestures</h2>
          <button className="icon-btn" onClick={onClose}>
            Done
          </button>
        </div>

        <section>
          <h3>Pointer</h3>
          <div className="seg">
            <button
              className={settings.pointerMode === 'touchpad' ? 'on' : ''}
              onClick={() => set('pointerMode', 'touchpad')}
            >
              Touchpad
            </button>
            <button
              className={settings.pointerMode === 'relative' ? 'on' : ''}
              onClick={() => set('pointerMode', 'relative')}
            >
              Relative (trackpad)
            </button>
            <button
              className={settings.pointerMode === 'absolute' ? 'on' : ''}
              onClick={() => set('pointerMode', 'absolute')}
            >
              Absolute (point)
            </button>
          </div>
          {settings.pointerMode === 'touchpad' && (
            <label className="row">
              <span>Touch area</span>
              <input
                type="range"
                min={0.05}
                max={0.38}
                step={0.01}
                value={0.43 - settings.padMargin}
                onChange={(e) => set('padMargin', 0.43 - Number(e.target.value))}
              />
              <span className="val">{Math.round((1 - 2 * settings.padMargin) * 100)}%</span>
            </label>
          )}
          <label className="row">
            <span>Speed</span>
            <input
              type="range"
              min={0.3}
              max={3}
              step={0.1}
              value={settings.sensitivity}
              onChange={(e) => set('sensitivity', Number(e.target.value))}
            />
            <span className="val">{settings.sensitivity.toFixed(1)}×</span>
          </label>
          <label className="row">
            <span>Smoothing</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.smoothing}
              onChange={(e) => set('smoothing', Number(e.target.value))}
            />
            <span className="val">{Math.round(settings.smoothing * 100)}%</span>
          </label>
        </section>

        <section>
          <h3>Camera</h3>
          <div className="seg">
            <button
              className={settings.camera === 'user' ? 'on' : ''}
              onClick={() => onChange({ ...settings, camera: 'user', mirror: true })}
            >
              Front
            </button>
            <button
              className={settings.camera === 'environment' ? 'on' : ''}
              onClick={() => onChange({ ...settings, camera: 'environment', mirror: false })}
            >
              Back
            </button>
          </div>
          <label className="row toggle">
            <span>Mirror left / right</span>
            <input type="checkbox" checked={settings.mirror} onChange={(e) => set('mirror', e.target.checked)} />
          </label>
          <label className="row toggle">
            <span>Show camera preview</span>
            <input
              type="checkbox"
              checked={settings.showPreview}
              onChange={(e) => set('showPreview', e.target.checked)}
            />
          </label>
        </section>

        <section>
          <h3>Gesture actions</h3>
          {GESTURE_ORDER.map((g) => {
            const def = ACTIONS[settings.actions[g]] as ActionDef;
            return (
              <div key={g} className="gesture-row">
                <div className="gesture-name">
                  <span className="gesture-icon">{GESTURE_INFO[g].icon}</span>
                  <div>
                    <div>{GESTURE_INFO[g].label}</div>
                    <div className="hint">{GESTURE_INFO[g].hint}</div>
                  </div>
                </div>
                <select value={settings.actions[g]} onChange={(e) => setAction(g, e.target.value as ActionId)}>
                  {(Object.keys(ACTIONS) as ActionId[]).map((a) => (
                    <option key={a} value={a}>
                      {ACTIONS[a].label}
                    </option>
                  ))}
                </select>
                {def.danger && <div className="warn">⚠ {def.danger}</div>}
              </div>
            );
          })}
        </section>

        <section>
          <h3>Built-in gestures</h3>
          <ul className="guide">
            {BUILT_IN.map((b) => (
              <li key={b.name}>
                <span className="gesture-icon">{b.icon}</span>
                <span>
                  <b>{b.name}</b> — {b.does}
                </span>
              </li>
            ))}
          </ul>
          <p className="hint">
            Tip: prop the phone up so the camera sees your hand ~40–80 cm away in good light. Hand tracking runs
            entirely on this device — no video leaves the phone.
          </p>
        </section>

        <button className="btn btn-ghost" onClick={() => onChange(DEFAULT_SETTINGS)}>
          Reset to defaults
        </button>
      </div>
    </div>
  );
}
