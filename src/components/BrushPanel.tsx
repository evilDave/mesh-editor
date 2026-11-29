import { BRUSH_LIMITS, type BrushSettings } from '../lib/brush';

interface Props {
  brush: BrushSettings;
  onChange: (brush: BrushSettings) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const MODIFIER = isMac ? '⌘' : 'Ctrl';

export function BrushPanel({ brush, onChange, canUndo, canRedo, onUndo, onRedo }: Props) {
  const slider = (key: keyof BrushSettings, label: string) => (
    <label className="field">
      <span>{label}</span>
      <input
        type="range"
        {...BRUSH_LIMITS[key]}
        value={brush[key]}
        onChange={(event) => onChange({ ...brush, [key]: Number(event.target.value) })}
      />
    </label>
  );

  return (
    <section className="panel">
      <header className="panel-header">
        <h2>Brush</h2>
        <div className="button-row">
          <button type="button" disabled={!canUndo} title={`Undo (${MODIFIER}+Z)`} onClick={onUndo}>Undo</button>
          <button type="button" disabled={!canRedo} title={`Redo (${MODIFIER}+Shift+Z)`} onClick={onRedo}>Redo</button>
        </div>
      </header>

      {slider('radius', `Size: ${brush.radius} mm radius`)}
      {slider('strength', `Strength: ${brush.strength.toFixed(3)} mm/s`)}
      {slider('falloff', `Falloff: ${Math.round(brush.falloff * 100)}%`)}

      <p className="hint brush-hint">
        While the brush shows, hold the left button to push the mesh down or the right button to pull it up. Holding Ctrl
        (⌘ on macOS) swaps them, even mid-stroke. The brush works as soon as its edge touches the mesh and keeps going
        until released. Drag where no brush shows to orbit.
      </p>
    </section>
  );
}
