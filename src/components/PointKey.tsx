import { MEASURED_OUTLINE, POINT_TINT } from '../lib/editable';

const Dot = ({ colour }: { colour: string }) => (
  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
    <circle cx="5" cy="5" r="3" fill={colour} />
  </svg>
);

const Diamond = ({ colour }: { colour: string }) => (
  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
    <path d="M5 1 L9 5 L5 9 L1 5 Z" fill="none" stroke={colour} strokeWidth="1.5" />
  </svg>
);

export function PointKey({ expanded, ghosts = false }: { expanded: boolean; ghosts?: boolean }) {
  return (
    <div className="point-key">
      <span>
        <Dot colour={POINT_TINT.unedited} /> measured
      </span>
      <span>
        <Diamond colour={POINT_TINT.unedited} /> added
      </span>
      <span>
        <Dot colour={POINT_TINT.edited} />
        <Diamond colour={POINT_TINT.edited} /> edited
      </span>
      {ghosts && (
        <span>
          <Dot colour={POINT_TINT.ghost} /> original
        </span>
      )}
      {expanded && (
        <span>
          <svg width="18" height="10" viewBox="0 0 18 10" aria-hidden>
            <line x1="0" y1="5" x2="18" y2="5" stroke={MEASURED_OUTLINE} strokeWidth="1.5" strokeDasharray="4 3" />
          </svg>{' '}
          measured area
        </span>
      )}
    </div>
  );
}
