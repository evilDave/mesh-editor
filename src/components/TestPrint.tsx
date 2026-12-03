import { useRef } from 'react';
import type { FirstLayer } from '../lib/gcode';
import type { Rect } from '../lib/klipperConfig';

export interface LoadedPrint {
  name: string;
  layer: FirstLayer;
}

interface Props {
  print: LoadedPrint | null;
  /** Reading a file can take a moment for large prints */
  loading: boolean;
  /** Area of the mesh the print is laid over, when one is shown */
  meshArea: Rect | null;
  /** Share of the print's path length outside meshArea, from 0 to 1 */
  outside: number | null;
  onLoad: (file: File) => void;
  onRemove: () => void;
}

const range = (min: number, max: number) => `${min.toFixed(0)}–${max.toFixed(0)}`;

// Any amount that shows as at least 1% is worth pointing out
const OUTSIDE_NOTICE = 0.005;

export function TestPrint({ print, loading, meshArea, outside, onLoad, onRemove }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <section className="panel">
      <header className="panel-header">
        <h2>Test print</h2>
        <button
          type="button"
          title="Show the first layer of a sliced G-code file on the mesh"
          disabled={loading}
          onClick={() => inputRef.current?.click()}
        >
          {print ? 'Replace…' : 'Load G-code…'}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept=".gcode,.gco,.g,.nc,text/x-gcode"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) onLoad(file);
            event.target.value = '';
          }}
        />
      </header>

      {loading && <p className="hint">Reading the first layer…</p>}
      {!loading && !print && (
        <p className="hint">
          Load the G-code a test print was sliced to, to see where its first layer lay on the mesh and compare it with
          the print itself.
        </p>
      )}
      {print && (
        <>
          <div className="file-heading">
            <span className="file-name">{print.name}</span>
            <button type="button" className="icon-button" title="Remove test print" onClick={onRemove}>
              ×
            </button>
          </div>
          <p className="file-meta">
            First layer at Z {print.layer.z.toFixed(2)} · X {range(print.layer.bounds.minX, print.layer.bounds.maxX)} ·
            Y {range(print.layer.bounds.minY, print.layer.bounds.maxY)} · {(print.layer.length / 1000).toFixed(1)} m of
            lines
          </p>
          {meshArea && outside !== null && outside >= OUTSIDE_NOTICE && (
            <p className="warning">
              {outside >= 1 - OUTSIDE_NOTICE ? 'All' : `${Math.round(outside * 100)}%`} of it lies outside this mesh (X{' '}
              {range(meshArea.minX, meshArea.maxX)}, Y {range(meshArea.minY, meshArea.maxY)}), where Klipper uses the
              height at the mesh&apos;s nearest edge.
            </p>
          )}
        </>
      )}
    </section>
  );
}
