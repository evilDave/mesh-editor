import { useMemo, useState } from 'react';
import { formatMeshProfile, type BedMeshProfile } from '../lib/klipperConfig';
import { Dialog } from './Dialog';

interface Props {
  profile: BedMeshProfile;
  /** Describes points added around the measured ones, when there are any */
  expansionNote?: string | null;
  onClose: () => void;
}

export function DataTable({ profile, expansionNote = null, onClose }: Props) {
  const text = useMemo(() => formatMeshProfile(profile), [profile]);
  // Remembers which text the result was for, so it disappears once the text changes
  const [copyResult, setCopyResult] = useState<{ text: string; copied: boolean } | null>(null);
  const copied = copyResult?.text === text ? copyResult.copied : null;

  const copy = () => {
    navigator.clipboard.writeText(`${text}\n`).then(
      () => setCopyResult({ text, copied: true }),
      () => setCopyResult({ text, copied: false }),
    );
  };

  return (
    <Dialog
      title={`[bed_mesh ${profile.name}]`}
      label={`Data table for ${profile.name}`}
      onClose={onClose}
      headerActions={
        <>
          {copied !== null && <span className="note">{copied ? 'Copied' : 'Copy failed'}</span>}
          <button type="button" onClick={copy}>
            Copy
          </button>
        </>
      }
    >
      <p className="hint">
        Paste into the SAVE_CONFIG block at the end of printer.cfg, replacing any existing section with the same name.
      </p>
      {expansionNote && <p className="hint">{expansionNote}</p>}
      <pre className="data-table">{text}</pre>
    </Dialog>
  );
}
