import {
  EXTENSION_EASINGS,
  EXTENSION_LIMITS,
  EXTENSION_METHODS,
  describeExtension,
  type ExtensionEasing,
  type ExtensionMethod,
  type ExtensionSettings,
} from '../lib/extrapolate';

export type ExtensionChoice = 'keep' | 'overwrite' | 'cancel';

interface Props {
  settings: ExtensionSettings;
  onChange: (settings: ExtensionSettings) => void;
  /** Shown but unusable while there are no points to fill and none to add */
  disabled?: boolean;
  /** Changes fill the added points again straight away once the mesh has been expanded */
  expanded: boolean;
  /** Edited added points a pending change would affect, while waiting for the user to say what to do with them */
  pendingEdits: number | null;
  onResolve: (choice: ExtensionChoice) => void;
}

export function ExtensionControls({ settings, onChange, disabled = false, expanded, pendingEdits, onResolve }: Props) {
  const set = <K extends keyof ExtensionSettings>(key: K, value: ExtensionSettings[K]) =>
    onChange({ ...settings, [key]: value });
  const { method, easing } = settings;

  return (
    <fieldset className="extension-controls" disabled={disabled}>
      <label className="field">
        <span>Extend added points</span>
        <select value={method} onChange={(event) => set('method', event.target.value as ExtensionMethod)}>
          {EXTENSION_METHODS.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>

      {method !== 'flat' && (
        <>
          <label className="field">
            <span>Fit to {settings.fitPoints[method]} edge points</span>
            <input
              type="range"
              {...EXTENSION_LIMITS.fitPoints[method]}
              value={settings.fitPoints[method]}
              onChange={(event) => set('fitPoints', { ...settings.fitPoints, [method]: Number(event.target.value) })}
            />
          </label>
          {method === 'curvature' && (
            <label className="field">
              <span>
                {settings.smoothing === 0
                  ? 'Curvature not smoothed'
                  : `Smooth curvature over ${settings.smoothing} ${settings.smoothing === 1 ? 'line' : 'lines'} either side`}
              </span>
              <input
                type="range"
                {...EXTENSION_LIMITS.smoothing}
                value={settings.smoothing}
                onChange={(event) => set('smoothing', Number(event.target.value))}
              />
            </label>
          )}
          <label className="field">
            <span>Easing</span>
            <select value={easing} onChange={(event) => set('easing', event.target.value as ExtensionEasing)}>
              {EXTENSION_EASINGS.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {easing !== 'none' && (
            <label className="field">
              <span>
                {easing === 'fade'
                  ? `Flat beyond ${settings.easeDistance.fade} mm`
                  : `Slope halves every ${settings.easeDistance.exponential} mm`}
              </span>
              <input
                type="range"
                {...EXTENSION_LIMITS.easeDistance}
                value={settings.easeDistance[easing]}
                onChange={(event) =>
                  set('easeDistance', { ...settings.easeDistance, [easing]: Number(event.target.value) })
                }
              />
            </label>
          )}
        </>
      )}

      <p className="hint extension-hint">
        Added points {describeExtension(settings)}.{expanded && ' Changes fill them again straight away.'}
      </p>

      {pendingEdits !== null && (
        <div className="extension-prompt">
          <p className="warning">
            {pendingEdits} edited {pendingEdits === 1 ? 'point' : 'points'} in the extended area. Keep your edits, or
            overwrite them with the new extension?
          </p>
          <div className="button-row">
            <button type="button" onClick={() => onResolve('keep')}>
              Keep edits
            </button>
            <button type="button" onClick={() => onResolve('overwrite')}>
              Overwrite
            </button>
            <button type="button" onClick={() => onResolve('cancel')}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </fieldset>
  );
}
