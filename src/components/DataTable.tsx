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
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);

  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [onClose]);

  useEffect(() => setCopied(null), [text]);

  const copy = () => {
    navigator.clipboard.writeText(`${text}\n`).then(
      () => setCopied('yes'),
      () => setCopied('failed'),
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
            {copied && <span className="note">{copied === 'yes' ? 'Copied' : 'Copy failed'}</span>}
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
