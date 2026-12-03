import { useState } from 'react';
import { isValidBed } from '../lib/bed';
import type { Rect } from '../lib/klipperConfig';
import { NumberField } from './NumberField';

interface Props {
  /** The bed in use, which editing starts from */
  bed: Rect;
  /** Whether the bed was set in the app, rather than taken from the travel limits */
  isSet: boolean;
  /** Null goes back to the travel limits */
  onSet: (bed: Rect | null) => void;
}

const FIELDS: { key: keyof Rect; label: string }[] = [
  { key: 'minX', label: 'X from' },
  { key: 'maxX', label: 'X to' },
  { key: 'minY', label: 'Y from' },
  { key: 'maxY', label: 'Y to' },
];

export function BedEditor({ bed, isSet, onSet }: Props) {
  const [draft, setDraft] = useState<Rect | null>(null);

  if (!draft) {
    return (
      <div className="bed-editor">
        <button type="button" onClick={() => setDraft(bed)}>
          {isSet ? 'Change bed…' : 'Set bed…'}
        </button>
        {isSet && (
          <button type="button" onClick={() => onSet(null)}>
            Use travel limits
          </button>
        )}
      </div>
    );
  }

  const valid = isValidBed(draft);
  return (
    <div className="bed-editor">
      <div className="bed-fields">
        {FIELDS.map(({ key, label }) => (
          <label key={key} className="field">
            <span>{label}</span>
            <NumberField
              value={draft[key]}
              digits={2}
              step={1}
              label={`Bed ${label}`}
              onChange={(value) => setDraft({ ...draft, [key]: value })}
            />
          </label>
        ))}
      </div>
      {!valid && <p className="warning">Each “to” must be larger than its “from”.</p>}
      <p className="hint">
        Klipper only knows how far the toolhead travels, not where the bed is. Loading a test print&apos;s G-code offers
        the bed your slicer uses.
      </p>
      <div className="bed-editor">
        <button
          type="button"
          disabled={!valid}
          onClick={() => {
            onSet(draft);
            setDraft(null);
          }}
        >
          Save
        </button>
        <button type="button" onClick={() => setDraft(null)}>
          Cancel
        </button>
      </div>
    </div>
  );
}
