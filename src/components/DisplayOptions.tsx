import { effectiveFlatAt, type ViewOptions } from '../viewOptions';

interface Props {
  options: ViewOptions;
  onChange: (options: ViewOptions) => void;
  hasProbeArea: boolean;
  hasComparison: boolean;
  hasAverage?: boolean;
  /** The bed overlay only helps while brushing an editable mesh */
  isEditing?: boolean;
  hasTestPrint?: boolean;
  /** Where the probe sits with the nozzle at the home position, when the home position and probe are both known */
  homeProbe?: { x: number; y: number } | null;
  /** [bed_mesh] zero_reference_position, when the config sets one */
  zeroReference?: { x: number; y: number } | null;
}

export function DisplayOptions({
  options,
  onChange,
  hasProbeArea,
  hasComparison,
  hasAverage = false,
  isEditing = false,
  hasTestPrint = false,
  homeProbe = null,
  zeroReference = null,
}: Props) {
  const flatAt = effectiveFlatAt(options.flatAt, Boolean(zeroReference));
  const set = <K extends keyof ViewOptions>(key: K, value: ViewOptions[K]) => onChange({ ...options, [key]: value });

  const toggle = (key: keyof ViewOptions, label: string, disabled = false) => (
    <label className={disabled ? 'toggle disabled' : 'toggle'}>
      <input
        type="checkbox"
        checked={Boolean(options[key])}
        disabled={disabled}
        onChange={(event) => set(key, event.target.checked as never)}
      />
      {label}
    </label>
  );

  return (
    <section className="panel">
      <header className="panel-header">
        <h2>Display</h2>
      </header>

      <div className="segmented">
        <button
          type="button"
          className={options.surface === 'mesh' ? 'active' : ''}
          onClick={() => set('surface', 'mesh')}
        >
          Mesh
        </button>
        <button
          type="button"
          className={options.surface === 'probed' ? 'active' : ''}
          onClick={() => set('surface', 'probed')}
        >
          Probed
        </button>
      </div>

      <div className="toggles">
        {toggle('showProbePoints', 'Probe points')}
        {toggle('wireframe', 'Wireframe')}
        {toggle('scaleGradient', 'Scale gradient')}
        {toggle('showFlat', 'Flat plane')}
        {toggle('showMeshBounds', 'Mesh area')}
        {toggle('showBedOverlay', 'Bed overlay', !isEditing)}
        {toggle('showTestPrint', 'Test print', !hasTestPrint)}
        {toggle('showProbeArea', 'Probe reachable area', !hasProbeArea)}
        {toggle('showEquality', hasAverage ? 'Zero plane' : 'Plane of equality', !hasComparison && !hasAverage)}
      </div>

      <label className="field">
        <span>Flat plane at</span>
        <select value={flatAt} onChange={(event) => set('flatAt', event.target.value as ViewOptions['flatAt'])}>
          <option value="reference" disabled={!zeroReference}>
            Zero reference{zeroReference ? ` (${zeroReference.x.toFixed(1)}, ${zeroReference.y.toFixed(1)})` : ''}
          </option>
          <option value="home" disabled={!homeProbe}>
            Probe at home{homeProbe ? ` (${homeProbe.x.toFixed(1)}, ${homeProbe.y.toFixed(1)})` : ''}
          </option>
          <option value="zero">Z = 0</option>
          <option value="mean">Mesh mean</option>
        </select>
      </label>
      {flatAt === 'home' && !homeProbe && (
        <p
          className="hint step-hint has-detail"
          title="Needs [safe_z_home] home_xy_position, or the X and Y position_endstop, plus a probe section with its offsets."
        >
          No home position or probe offsets found, so the plane is at Z = 0.
        </p>
      )}

      <label className="field">
        <span>Z exaggeration ×{options.zScale}</span>
        <input
          type="range"
          min={10}
          max={600}
          step={10}
          value={options.zScale}
          onChange={(event) => set('zScale', Number(event.target.value))}
        />
      </label>
    </section>
  );
}
