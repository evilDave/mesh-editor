import {
  MIN_TILT_LINE_MM,
  TILT_DIGITS,
  TILT_ENTRY_STEP,
  TILT_LIMITS,
  TILT_PRESETS,
  amountIn,
  lineLength,
  risingSide,
  withAmount,
  withUnit,
  type TiltLine,
  type TiltPreset,
  type TiltSettings,
  type TiltUnit,
} from '../lib/tilt';
import { NumberField } from './NumberField';

interface Props {
  settings: TiltSettings;
  onChange: (settings: TiltSettings) => void;
  /** The view can only adjust the tilt while the mesh is shown on its own */
  canAdjust: boolean;
}

const UNIT_LABELS: Record<TiltUnit, string> = { mm: 'mm', degrees: '°' };

const ADJUST_HELP =
  'Drag the ends of the yellow line to move them, or the line itself to shift it. Drag the handle at the bed’s far edge up or down to set the amount; Shift gives finer steps. Drag across the bed to draw a new line; in 3D hold Shift to draw, as a plain drag orbits. The grey ghost shows the mesh before tilting. Open Modify to brush instead.';
const DIRECTION_HELP =
  'Clockwise or anticlockwise as seen looking along the line from its start (white end) to its end (arrow).';
const AWAY_HELP = 'Show the mesh on its own, without A, B or + meshes, to adjust the axis in the view.';
const ORDER_HELP =
  'The rise is measured at the part of the bed furthest from the line. Tilting comes before extending and hand edits, which ride along on the tilted surface.';

export function TiltPanel({ settings, onChange, canAdjust }: Props) {
  const { enabled, line, direction, unit } = settings;
  const limits = TILT_LIMITS[unit];
  const side = risingSide(settings);
  const tooShort = lineLength(line) < MIN_TILT_LINE_MM;

  const setLine = (key: keyof TiltLine, value: number) =>
    onChange({ ...settings, preset: 'custom', line: { ...line, [key]: value } });
  const coordinate = (key: keyof TiltLine, label: string) => (
    <NumberField value={line[key]} digits={1} step={1} label={label} onChange={(value) => setLine(key, value)} />
  );

  return (
    <>
      <label className="toggle">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) => onChange({ ...settings, enabled: event.target.checked })}
        />
        Tilt mesh
      </label>

      <fieldset className="step-controls" disabled={!enabled}>
        <label className="field">
          <span>Tilt about</span>
          <select
            value={settings.preset}
            onChange={(event) => onChange({ ...settings, preset: event.target.value as TiltPreset })}
          >
            {TILT_PRESETS.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>

        <div className="line-entry">
          <span>Start</span>
          {coordinate('x0', 'Start X (mm)')}
          {coordinate('y0', 'Start Y (mm)')}
          <span>End</span>
          {coordinate('x1', 'End X (mm)')}
          {coordinate('y1', 'End Y (mm)')}
        </div>
        {enabled && tooShort && (
          <p className="warning">The line needs to be at least {MIN_TILT_LINE_MM} mm long to tilt about.</p>
        )}

        <div className="field" title={DIRECTION_HELP}>
          <span className="has-detail">Direction</span>
          <div className="segmented">
            {(['anticlockwise', 'clockwise'] as const).map((value) => (
              <button
                key={value}
                type="button"
                className={direction === value ? 'active' : ''}
                onClick={() => onChange({ ...settings, direction: value })}
              >
                {value === 'anticlockwise' ? 'Anticlockwise' : 'Clockwise'}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <span>{unit === 'mm' ? 'Rise at the bed’s far edge' : 'Angle'}</span>
          <div className="amount-entry">
            <NumberField
              value={settings.amount}
              digits={TILT_DIGITS[unit]}
              step={TILT_ENTRY_STEP[unit]}
              min={limits.min}
              max={limits.max}
              label={`Tilt amount (${UNIT_LABELS[unit]})`}
              onChange={(value) => onChange(withAmount(settings, value))}
            />
            <div className="segmented">
              {(['mm', 'degrees'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  className={unit === value ? 'active' : ''}
                  onClick={() => onChange(withUnit(settings, value))}
                >
                  {UNIT_LABELS[value]}
                </button>
              ))}
            </div>
          </div>
          <input
            type="range"
            {...limits}
            value={settings.amount}
            aria-label="Tilt amount"
            onChange={(event) => onChange(withAmount(settings, Number(event.target.value)))}
          />
        </div>

        <p className="hint step-hint has-detail" title={ORDER_HELP}>
          {side
            ? `The ${side} side rises ${amountIn(settings, 'mm').toFixed(TILT_DIGITS.mm)} mm (${amountIn(settings, 'degrees').toFixed(TILT_DIGITS.degrees)}°).`
            : 'Level, so nothing is tilted yet.'}
        </p>
        <p className="hint step-hint has-detail" title={canAdjust ? ADJUST_HELP : AWAY_HELP}>
          {canAdjust
            ? 'Drag the line, its ends or the handle in the view.'
            : 'Show the mesh on its own to adjust the axis.'}
        </p>
      </fieldset>
    </>
  );
}
