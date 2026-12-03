import { useEffect, useRef, useState } from 'react';
import type { BedMeshProfile, MachineInfo, Rect } from '../lib/klipperConfig';
import { applyBrush, brushTouches, type BrushSettings } from '../lib/brush';
import {
  EMPTY_HISTORY,
  clearEdits,
  createEditable,
  editCounts,
  editableKey,
  expandEditable,
  importEditables,
  isExpanded,
  loadEditables,
  parseEditablesFile,
  recordEdit,
  reextendEditable,
  restoreSnapshot,
  retiltEditable,
  revertToMeasured,
  saveEditables,
  snapshotOf,
  stepHistory,
  type EditHistory,
  type EditScope,
  type EditSnapshot,
  type EditableMesh,
  type MeshTracking,
} from '../lib/editable';
import { planExpansion } from '../lib/expand';
import type { ExtensionSettings } from '../lib/extrapolate';
import { fitTilt, type TiltSettings } from '../lib/tilt';
import type { ExtensionChoice } from '../components/ExtensionControls';

// Extension or tilt changes this close together, such as one slider or handle drag, undo as a single step
const SETTINGS_UNDO_GAP_MS = 1000;

/**
 * The editable meshes, kept in browser storage, with an undo history for each (not kept across reloads). Actions that
 * add a mesh return its key, so the caller can show it.
 */
export function useEditableMeshes() {
  const [editables, setEditables] = useState<EditableMesh[]>(loadEditables);
  // Set while the last save to browser storage failed; cleared by the next one that works
  const [saveFailed, setSaveFailed] = useState(false);
  const [histories, setHistories] = useState<Record<string, EditHistory<EditSnapshot>>>({});
  const [pendingExtension, setPendingExtension] = useState<{ id: string; settings: ExtensionSettings } | null>(null);
  // Mesh whose edited added points the user chose to keep, so further changes stop asking until it is edited again
  const [keepExtendedEditsFor, setKeepExtendedEditsFor] = useState<string | null>(null);
  const settingsEditRef = useRef<{ id: string; kind: 'extension' | 'tilt'; at: number } | null>(null);
  const strokeRef = useRef<{ recorded: boolean } | null>(null);

  // Strokes change the mesh every frame, so storage is written once things settle and again as the page closes
  const editablesRef = useRef(editables);
  useEffect(() => {
    editablesRef.current = editables;
    const timer = setTimeout(() => setSaveFailed(!saveEditables(editables)), 300);
    return () => clearTimeout(timer);
  }, [editables]);
  useEffect(() => {
    const flush = () => saveEditables(editablesRef.current);
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, []);

  const find = (id: string) => editables.find((mesh) => mesh.id === id);

  const updateEditable = (id: string, change: (mesh: EditableMesh) => EditableMesh) =>
    setEditables((previous) => previous.map((mesh) => (mesh.id === id ? change(mesh) : mesh)));

  // Saves the mesh as it is now as an undo step, so call it before making the change
  const pushUndo = (target: EditableMesh) =>
    setHistories((previous) => ({
      ...previous,
      [target.id]: recordEdit(previous[target.id] ?? EMPTY_HISTORY, snapshotOf(target)),
    }));

  const historyOf = (id: string) => histories[id] ?? EMPTY_HISTORY;

  const stepEdit = (target: EditableMesh, direction: 'undo' | 'redo') => {
    const step = stepHistory(historyOf(target.id), snapshotOf(target), direction);
    if (!step) return;
    settingsEditRef.current = null;
    setHistories((previous) => ({ ...previous, [target.id]: step.history }));
    updateEditable(target.id, (mesh) => restoreSnapshot(mesh, step.points));
  };

  const startStroke = () => {
    strokeRef.current = { recorded: false };
    settingsEditRef.current = null;
    setKeepExtendedEditsFor(null);
  };

  // Undo is recorded at the first dab that reaches a probe point, so strokes between points leave no empty steps
  const dab = (target: EditableMesh, x: number, y: number, amount: number, brush: BrushSettings) => {
    if (!brushTouches(target.profile, x, y, brush)) return;
    const stroke = strokeRef.current;
    if (stroke && !stroke.recorded) {
      stroke.recorded = true;
      pushUndo(target);
    }
    updateEditable(target.id, (mesh) => ({
      ...mesh,
      profile: { ...mesh.profile, points: applyBrush(mesh.profile, x, y, amount, brush) },
      modifiedAt: Date.now(),
    }));
  };

  const add = (profile: BedMeshProfile, origin: string, machine: MachineInfo, tracking?: MeshTracking) => {
    const mesh = createEditable(
      profile,
      origin,
      machine,
      editables.map((m) => m.profile.name),
      tracking,
    );
    setEditables((previous) => [...previous, mesh]);
    return editableKey(mesh.id);
  };

  /** Adds the meshes in an exported file, resolving to the key of the first */
  const importFile = (file: File) =>
    file.text().then((text) => {
      const imported = importEditables(parseEditablesFile(text), editablesRef.current);
      setEditables((previous) => [...previous, ...imported]);
      return editableKey(imported[0].id);
    });

  const rename = (id: string, name: string) =>
    updateEditable(id, (mesh) => ({ ...mesh, profile: { ...mesh.profile, name }, modifiedAt: Date.now() }));

  const remove = (id: string) => {
    setEditables((previous) => previous.filter((mesh) => mesh.id !== id));
    setHistories((previous) => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
  };

  /** Adds points out to the bed's edges */
  const expand = (id: string, bed: Rect, switchToBicubic: boolean) => {
    const target = find(id);
    const added = target ? planExpansion(target.profile, bed) : null;
    if (!target || !added) return;
    settingsEditRef.current = null;
    pushUndo(target);
    updateEditable(id, (mesh) => expandEditable(mesh, added, switchToBicubic ? 'bicubic' : undefined));
  };

  const recordSettingsEdit = (target: EditableMesh, kind: 'extension' | 'tilt') => {
    const now = Date.now();
    const last = settingsEditRef.current;
    if (!last || last.id !== target.id || last.kind !== kind || now - last.at > SETTINGS_UNDO_GAP_MS) {
      pushUndo(target);
    }
    settingsEditRef.current = { id: target.id, kind, at: now };
  };

  const applyExtension = (target: EditableMesh, settings: ExtensionSettings, keepEdits: boolean) => {
    recordSettingsEdit(target, 'extension');
    updateEditable(target.id, (mesh) => reextendEditable(mesh, settings, keepEdits));
  };

  /** The bed is where a mm amount is measured */
  const changeTilt = (id: string, settings: TiltSettings, bed: Rect) => {
    const target = find(id);
    if (!target) return;
    const next = fitTilt(settings, bed);
    recordSettingsEdit(target, 'tilt');
    updateEditable(id, (mesh) => retiltEditable(mesh, next));
  };

  // Before expanding there is nothing to fill, so the settings are simply kept for when it happens
  const changeExtension = (id: string, settings: ExtensionSettings) => {
    const target = find(id);
    if (!target) return;
    if (!isExpanded(target)) {
      updateEditable(id, (mesh) => ({ ...mesh, extension: settings }));
      return;
    }
    const keep = keepExtendedEditsFor === id;
    if (pendingExtension?.id === id || (!keep && editCounts(target).extended > 0)) {
      setPendingExtension({ id, settings });
      return;
    }
    applyExtension(target, settings, keep);
  };

  const resolveExtension = (choice: ExtensionChoice) => {
    const pending = pendingExtension;
    const target = pending && find(pending.id);
    setPendingExtension(null);
    if (!pending || !target || choice === 'cancel') return;
    if (choice === 'keep') setKeepExtendedEditsFor(target.id);
    applyExtension(target, pending.settings, choice === 'keep');
  };

  const clear = (id: string, scope: EditScope) => {
    const target = find(id);
    if (!target) return;
    settingsEditRef.current = null;
    setKeepExtendedEditsFor(null);
    pushUndo(target);
    updateEditable(id, (mesh) => clearEdits(mesh, scope));
  };

  const revert = (id: string) => {
    const target = find(id);
    if (!target || !isExpanded(target)) return;
    settingsEditRef.current = null;
    setKeepExtendedEditsFor(null);
    setPendingExtension((pending) => (pending?.id === id ? null : pending));
    pushUndo(target);
    updateEditable(id, revertToMeasured);
  };

  return {
    editables,
    saveFailed,
    pendingExtension,
    historyOf,
    stepEdit,
    startStroke,
    dab,
    add,
    importFile,
    rename,
    remove,
    expand,
    changeTilt,
    changeExtension,
    resolveExtension,
    clearEdits: clear,
    revertToMeasured: revert,
  };
}
