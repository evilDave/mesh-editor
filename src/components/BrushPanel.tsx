import { useEffect, useRef, useState } from 'react';
import { BRUSH_LIMITS, type BrushSettings } from '../lib/brush';
import type { EditScope } from '../lib/editable';

export type BrushPause = 'comparing';

interface Props {
  brush: BrushSettings;
  onChange: (brush: BrushSettings) => void;
  /** Hand edits within each scope, for clearing them */
  counts: Record<EditScope, number>;
  onClearEdits: (scope: EditScope) => void;
  /** Why the brush can't be used on the view right now, if it can't */
  paused: BrushPause | null;
}

const CLEAR_LABELS: Record<EditScope, string> = {
  all: 'Clear all edits',
  extended: 'Clear extended edits',
  measured: 'Clear measured edits',
};

const PAUSE_NOTES: Record<BrushPause, { note: string; detail: string }> = {
  comparing: {
    note: 'Show the mesh on its own to brush.',
    detail: 'Brushing works on the mesh shown on its own, without A, B or + meshes.',
  },
};

const MODIFIER = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

const BRUSH_HELP =
  'While the brush shows, hold the left button to push the mesh down or the right button to pull it up. Holding Ctrl (⌘ on macOS) swaps them, even mid-stroke. The brush works as soon as its edge touches the mesh and keeps going until released. Drag where no brush shows to orbit.';

function ClearEditsButton({
  counts,
  onClear,
}: {
  counts: Record<EditScope, number>;
  onClear: (scope: EditScope) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);
  const clear = (scope: EditScope) => {
    setOpen(false);
    onClear(scope);
  };
  const none = counts.all === 0;

  return (
    <div className="split-button" ref={ref}>
      <button
        type="button"
        disabled={none}
        title="Returns every edited point to its measured or added value"
        onClick={() => clear('all')}
      >
        Clear edits
      </button>
      <button
        type="button"
        className="split-toggle"
        disabled={none}
        aria-label="Choose which edits to clear"
        onClick={() => setOpen(!open)}
      >
        ▾
      </button>
      {open && (
        <div className="menu" role="menu">
          {(Object.keys(CLEAR_LABELS) as EditScope[]).map((scope) => (
            <button
              key={scope}
              type="button"
              role="menuitem"
              disabled={counts[scope] === 0}
              onClick={() => clear(scope)}
            >
              {CLEAR_LABELS[scope]} ({counts[scope]})
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function BrushPanel({ brush, onChange, counts, onClearEdits, paused }: Props) {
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
    <>
      {paused && (
        <p className="warning has-detail" title={PAUSE_NOTES[paused].detail}>
          {PAUSE_NOTES[paused].note}
        </p>
      )}

      {slider('radius', `Size: ${brush.radius} mm radius`)}
      {slider('strength', `Strength: ${brush.strength.toFixed(3)} mm/s`)}
      {slider('falloff', `Falloff: ${Math.round(brush.falloff * 100)}%`)}

      <p className="hint brush-hint has-detail" title={BRUSH_HELP}>
        Left button pushes down, right pulls up; {MODIFIER} swaps them.
      </p>

      <div className="button-row edit-actions">
        <ClearEditsButton counts={counts} onClear={onClearEdits} />
      </div>
    </>
  );
}
