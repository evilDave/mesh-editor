import { PALETTE, type ColourRange } from '../lib/colourMap';

export function ColourLegend({ range, title }: { range: ColourRange; title?: string }) {
  const mid = (range.min + range.max) / 2;
  return (
    <div className="legend">
      {title && <div className="legend-title">{title}</div>}
      <div className="legend-body">
        <div className="legend-bar" style={{ background: `linear-gradient(to top, ${PALETTE.join(', ')})` }} />
        <div className="legend-labels">
          <span>{range.max.toFixed(3)}</span>
          <span>{mid.toFixed(3)}</span>
          <span>{range.min.toFixed(3)}</span>
        </div>
      </div>
    </div>
  );
}
