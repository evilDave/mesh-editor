import { useEffect, useMemo, useState } from 'react';
import { formatMeshProfile, type BedMeshProfile } from '../lib/klipperConfig';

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

  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [onClose]);

  const copy = () => {
    navigator.clipboard.writeText(`${text}\n`).then(
      () => setCopyResult({ text, copied: true }),
      () => setCopyResult({ text, copied: false }),
    );
  };

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div
        className="dialog"
        role="dialog"
        aria-label={`Data table for ${profile.name}`}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="panel-header">
          <h2>[bed_mesh {profile.name}]</h2>
          <div className="button-row">
            {copied !== null && <span className="note">{copied ? 'Copied' : 'Copy failed'}</span>}
            <button type="button" onClick={copy}>
              Copy
            </button>
            <button type="button" className="icon-button" title="Close" onClick={onClose}>
              ×
            </button>
          </div>
        </header>
        <p className="hint">
          Paste into the SAVE_CONFIG block at the end of printer.cfg, replacing any existing section with the same name.
        </p>
        {expansionNote && <p className="hint">{expansionNote}</p>}
        <pre className="data-table">{text}</pre>
      </div>
    </div>
  );
}
