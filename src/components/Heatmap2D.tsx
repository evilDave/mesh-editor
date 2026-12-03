import { useEffect, useMemo, useRef, useState } from 'react';
import { gridX, gridY, nearestGridPoint, type MeshGrid } from '../lib/interpolate';
import { colourForValue, cssColour, type ColourRange } from '../lib/colourMap';
import type { Rect } from '../lib/klipperConfig';
import type { PointValue } from '../lib/meshStats';
import { MULTI_TINT, ROLE_TINT, type CompareRole } from '../lib/compare';
import { BRUSH_TINT, RIM_DASH_PERIOD_MM, RIM_OPACITY, SPOT_OPACITY, brushReaches, brushWeight } from '../lib/brush';
import type { BrushPoint } from '../hooks/useAirbrush';
import type { SceneBrush, SceneTilt } from './MeshScene';
import type { ViewOptions } from '../viewOptions';
import { MEASURED_OUTLINE, POINT_TINT, type PointMark } from '../lib/editable';
import { BED_OVERLAY_COLOUR, BED_OVERLAY_OPACITY, bedOverlayLines } from '../lib/bedOverlay';
import { PRINT_OPACITY, PRINT_TINT, tintedRaster, type PrintRaster } from '../printRaster';
import {
  MIN_TILT_LINE_MM,
  TILT_COLOUR,
  TILT_DIGITS,
  TILT_FINE_FACTOR,
  TILT_RISE_PER_PX,
  draggedLine,
  lineAcross,
  lineLength,
  tiltAt,
  tiltCursor,
  tiltHandle,
  tiltSlope,
  tiltTargetAt,
  type TiltTarget,
} from '../lib/tilt';
import {
  FITTED_VIEW,
  clampView,
  isFitted,
  layoutFor,
  panBy,
  tickStep,
  ticks,
  toBed as bedPointAt,
  visibleArea,
  zoomAt,
  type PlotBox,
  type View2D,
} from '../lib/view2d';
import { HomeButton } from './ViewCube';

export interface RoleOutline {
  role: CompareRole;
  rect: Rect;
}

export interface MultiOutline {
  rect: Rect;
  latest: boolean;
}

interface Props {
  surface: MeshGrid;
  probed: MeshGrid;
  bed: Rect;
  probeArea: Rect | null;
  colourRange: ColourRange;
  options: ViewOptions;
  outlines?: RoleOutline[];
  multiOutlines?: MultiOutline[];
  /** Present when the shown mesh is editable */
  brush?: SceneBrush | null;
  /** Present while adjusting the tilt, in place of the brush */
  tilt?: SceneTilt | null;
  /** An editable mesh is shown on its own, whichever editing step is open */
  editing?: boolean;
  /** Measured, added and edited state of each probe point, matching probed */
  pointMarks?: PointMark[][] | null;
  /** Where the mesh was actually measured, once points have been added around it */
  measuredArea?: Rect | null;
  /** A test print's first layer, drawn over the map */
  print?: PrintRaster | null;
  onHover: (point: PointValue | null) => void;
}

const ADDED_MARKER_PX = 3.5;

// Right padding leaves room for the colour legend overlay
const PADDING = { left: 56, right: 110, top: 24, bottom: 48 };
const MIN_CELL_FOR_VALUES = 38;
const SPOT_GRADIENT_STOPS = 24;
const TILT_END_PX = 5;
const TILT_HANDLE_PX = 6;
const TILT_ARROW_PX = 12;
const TILT_SIDE_PX = 18;
/** Gap between the plot area and the axis labels. The map may run into it, as far as the tilt line's end circles do */
const AXIS_GAP_PX = 6;
/** One notch of a mouse wheel (100 px of deltaY) zooms by about 1.2× */
const WHEEL_ZOOM_RATE = 0.002;
const WHEEL_LINE_PX = 16;

export function Heatmap2D({
  surface,
  probed,
  bed,
  probeArea,
  colourRange,
  options,
  outlines = [],
  multiOutlines = [],
  brush = null,
  tilt = null,
  editing = false,
  pointMarks = null,
  measuredArea = null,
  print = null,
  onHover,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [brushPoint, setBrushPoint] = useState<BrushPoint | null>(null);
  const [tiltHover, setTiltHover] = useState<TiltTarget | null>(null);
  const [tiltDragging, setTiltDragging] = useState(false);
  // Kept when switching meshes so the same area can be compared, and clamped to whatever is shown
  const [view, setView] = useState<View2D>(FITTED_VIEW);
  const [panning, setPanning] = useState(false);
  const printImages = useMemo(
    () => print && { mesh: tintedRaster(print, PRINT_TINT.mesh), bed: tintedRaster(print, PRINT_TINT.bed) },
    [print],
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const observer = new ResizeObserver(([entry]) => {
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  // An expanded mesh can reach past the bed, so the view takes in both
  const extent: Rect = {
    minX: Math.min(bed.minX, surface.minX),
    maxX: Math.max(bed.maxX, surface.maxX),
    minY: Math.min(bed.minY, surface.minY),
    maxY: Math.max(bed.maxY, surface.maxY),
  };
  const plot: PlotBox = {
    left: PADDING.left,
    top: PADDING.top,
    width: size.width - PADDING.left - PADDING.right,
    height: size.height - PADDING.top - PADDING.bottom,
  };
  const layout = layoutFor(extent, plot, view);
  const px = (x: number) => layout.left + (x - extent.minX) * layout.scale;
  const py = (y: number) => layout.top + (extent.maxY - y) * layout.scale;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.width === 0) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = size.width * ratio;
    canvas.height = size.height * ratio;
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, size.width, size.height);

    // Zoomed in, the map stops short of the axis labels on the left and below. Above and to the right it may run to the
    // canvas edges, under the home button and legends
    ctx.save();
    ctx.beginPath();
    ctx.rect(plot.left - AXIS_GAP_PX, 0, size.width - plot.left + AXIS_GAP_PX, plot.top + plot.height + AXIS_GAP_PX);
    ctx.clip();

    ctx.fillStyle = '#2b2f36';
    ctx.fillRect(
      px(bed.minX),
      py(bed.maxY),
      (bed.maxX - bed.minX) * layout.scale,
      (bed.maxY - bed.minY) * layout.scale,
    );

    const cellW = surface.xCount > 1 ? (surface.maxX - surface.minX) / (surface.xCount - 1) : 1;
    const cellH = surface.yCount > 1 ? (surface.maxY - surface.minY) / (surface.yCount - 1) : 1;
    for (let j = 0; j < surface.yCount; j++) {
      for (let i = 0; i < surface.xCount; i++) {
        const x0 = Math.max(surface.minX, gridX(surface, i) - cellW / 2);
        const x1 = Math.min(surface.maxX, gridX(surface, i) + cellW / 2);
        const y0 = Math.max(surface.minY, gridY(surface, j) - cellH / 2);
        const y1 = Math.min(surface.maxY, gridY(surface, j) + cellH / 2);
        ctx.fillStyle = cssColour(colourForValue(surface.values[j][i], colourRange));
        ctx.fillRect(
          Math.floor(px(x0)),
          Math.floor(py(y1)),
          Math.ceil((x1 - x0) * layout.scale) + 1,
          Math.ceil((y1 - y0) * layout.scale) + 1,
        );
      }
    }

    if (options.wireframe) {
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.25)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i < probed.xCount; i++) {
        ctx.moveTo(px(gridX(probed, i)), py(probed.minY));
        ctx.lineTo(px(gridX(probed, i)), py(probed.maxY));
      }
      for (let j = 0; j < probed.yCount; j++) {
        ctx.moveTo(px(probed.minX), py(gridY(probed, j)));
        ctx.lineTo(px(probed.maxX), py(gridY(probed, j)));
      }
      ctx.stroke();
    }

    const strokeRect = (rect: Rect, colour: string, dash: number[]) => {
      ctx.strokeStyle = colour;
      ctx.lineWidth = 1.5;
      ctx.setLineDash(dash);
      ctx.strokeRect(
        px(rect.minX),
        py(rect.maxY),
        (rect.maxX - rect.minX) * layout.scale,
        (rect.maxY - rect.minY) * layout.scale,
      );
      ctx.setLineDash([]);
    };
    strokeRect(bed, '#8a919c', []);
    if (options.showBedOverlay && editing) {
      ctx.save();
      ctx.strokeStyle = BED_OVERLAY_COLOUR;
      for (const { x0, y0, x1, y1, edge } of bedOverlayLines(bed, surface)) {
        ctx.globalAlpha = edge ? BED_OVERLAY_OPACITY.edge : BED_OVERLAY_OPACITY.grid;
        ctx.lineWidth = edge ? 2.5 : 1;
        ctx.beginPath();
        ctx.moveTo(px(x0), py(y0));
        ctx.lineTo(px(x1), py(y1));
        ctx.stroke();
      }
      ctx.restore();
    }
    if (print && printImages) {
      const drawPrint = (image: HTMLCanvasElement, opacity: number, onMesh: boolean) => {
        ctx.save();
        ctx.beginPath();
        if (!onMesh) ctx.rect(0, 0, size.width, size.height);
        ctx.rect(
          px(surface.minX),
          py(surface.maxY),
          (surface.maxX - surface.minX) * layout.scale,
          (surface.maxY - surface.minY) * layout.scale,
        );
        ctx.clip('evenodd');
        ctx.globalAlpha = opacity;
        ctx.drawImage(
          image,
          px(print.rect.minX),
          py(print.rect.maxY),
          (print.rect.maxX - print.rect.minX) * layout.scale,
          (print.rect.maxY - print.rect.minY) * layout.scale,
        );
        ctx.restore();
      };
      drawPrint(printImages.mesh, PRINT_OPACITY.mesh, true);
      drawPrint(printImages.bed, PRINT_OPACITY.bed, false);
    }
    if (options.showProbeArea && probeArea) strokeRect(probeArea, '#f0a030', [6, 4]);
    if (options.showMeshBounds) strokeRect(surface, '#e8e8e8', []);
    if (measuredArea) strokeRect(measuredArea, MEASURED_OUTLINE, [4, 4]);

    // A is tagged at its top-left corner and B at its top-right so tags stay apart when the meshes coincide
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    for (const { role, rect } of outlines) {
      strokeRect(rect, ROLE_TINT[role], [5, 3]);
      const label = role.toUpperCase();
      const tagW = 16;
      const tagH = 15;
      const tagX = role === 'a' ? px(rect.minX) : px(rect.maxX) - tagW;
      const tagY = py(rect.maxY) - tagH - 3;
      ctx.fillStyle = ROLE_TINT[role];
      ctx.fillRect(tagX, tagY, tagW, tagH);
      ctx.fillStyle = '#111';
      ctx.textAlign = 'center';
      ctx.fillText(label, tagX + tagW / 2, tagY + tagH / 2 + 0.5);
    }

    for (const { rect, latest } of multiOutlines) {
      const tint = latest ? MULTI_TINT.latest : MULTI_TINT.other;
      strokeRect(rect, tint, [5, 3]);
      if (!latest) continue;
      const tagW = 16;
      const tagH = 15;
      const tagX = px(rect.minX);
      const tagY = py(rect.maxY) - tagH - 3;
      ctx.fillStyle = tint;
      ctx.fillRect(tagX, tagY, tagW, tagH);
      ctx.fillStyle = '#111';
      ctx.textAlign = 'center';
      ctx.fillText('+', tagX + tagW / 2, tagY + tagH / 2 + 0.5);
    }

    const probedCellPx = (probed.xCount > 1 ? (probed.maxX - probed.minX) / (probed.xCount - 1) : 0) * layout.scale;
    const showValues = probedCellPx >= MIN_CELL_FOR_VALUES;
    if (options.showProbePoints || showValues) {
      ctx.font = '10px system-ui, sans-serif';
      for (let j = 0; j < probed.yCount; j++) {
        for (let i = 0; i < probed.xCount; i++) {
          const x = px(gridX(probed, i));
          const y = py(gridY(probed, j));
          if (options.showProbePoints) {
            const mark = pointMarks?.[j]?.[i];
            const tint = mark?.edited ? POINT_TINT.edited : POINT_TINT.unedited;
            ctx.beginPath();
            if (mark?.added) {
              ctx.moveTo(x, y - ADDED_MARKER_PX);
              ctx.lineTo(x + ADDED_MARKER_PX, y);
              ctx.lineTo(x, y + ADDED_MARKER_PX);
              ctx.lineTo(x - ADDED_MARKER_PX, y);
              ctx.closePath();
              ctx.strokeStyle = tint;
              ctx.lineWidth = 1.5;
              ctx.stroke();
            } else {
              ctx.fillStyle = tint;
              ctx.arc(x, y, 2, 0, Math.PI * 2);
              ctx.fill();
            }
          }
          if (showValues) {
            // Keep edge labels inside the coloured mesh area so they stay legible
            const firstRow = j === 0 && probed.yCount > 1;
            ctx.textAlign = i === 0 ? 'left' : i === probed.xCount - 1 ? 'right' : 'center';
            ctx.textBaseline = firstRow ? 'bottom' : 'top';
            ctx.fillStyle = '#111';
            ctx.fillText(
              probed.values[j][i].toFixed(3),
              x + (i === 0 ? 2 : i === probed.xCount - 1 ? -2 : 0),
              firstRow ? y - 4 : y + 4,
            );
          }
        }
      }
    }

    if (tilt) {
      const { line } = tilt.settings;
      const [sx, sy, ex, ey] = [px(line.x0), py(line.y0), px(line.x1), py(line.y1)];
      ctx.save();
      ctx.strokeStyle = TILT_COLOUR;
      ctx.fillStyle = TILT_COLOUR;
      const across = lineAcross(line, extent);
      if (across) {
        ctx.globalAlpha = 0.6;
        ctx.lineWidth = 1;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(px(across.x0), py(across.y0));
        ctx.lineTo(px(across.x1), py(across.y1));
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.stroke();

      const angle = Math.atan2(ey - sy, ex - sx);
      const tipX = ex - TILT_END_PX * Math.cos(angle);
      const tipY = ey - TILT_END_PX * Math.sin(angle);
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(tipX - TILT_ARROW_PX * Math.cos(angle - 0.4), tipY - TILT_ARROW_PX * Math.sin(angle - 0.4));
      ctx.lineTo(tipX - TILT_ARROW_PX * Math.cos(angle + 0.4), tipY - TILT_ARROW_PX * Math.sin(angle + 0.4));
      ctx.closePath();
      ctx.fill();

      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sx, sy, TILT_END_PX, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(ex, ey, TILT_END_PX, 0, Math.PI * 2);
      ctx.fillStyle = TILT_COLOUR;
      ctx.fill();

      // + marks the side that rises and − the side that falls, either side of the middle of the line
      const slope = tiltSlope(tilt.settings);
      const length = Math.hypot(ex - sx, ey - sy);
      if (slope !== 0 && length > 0) {
        const sense = Math.sign(slope);
        const nx = (-(ey - sy) / length) * sense;
        const ny = ((ex - sx) / length) * sense;
        const [mx, my] = [(sx + ex) / 2, (sy + ey) / 2];
        ctx.font = 'bold 16px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
        ctx.fillStyle = TILT_COLOUR;
        for (const [sign, text] of [
          [1, '+'],
          [-1, '−'],
        ] as const) {
          const [tx, ty] = [mx + nx * TILT_SIDE_PX * sign, my + ny * TILT_SIDE_PX * sign];
          ctx.strokeText(text, tx, ty);
          ctx.fillText(text, tx, ty);
        }
      }

      const handle = tiltHandle(line, tilt.bed);
      if (handle) {
        const [hx, hy] = [px(handle.x), py(handle.y)];
        ctx.fillStyle = TILT_COLOUR;
        ctx.strokeStyle = '#111';
        ctx.lineWidth = 1.5;
        ctx.fillRect(hx - TILT_HANDLE_PX, hy - TILT_HANDLE_PX, TILT_HANDLE_PX * 2, TILT_HANDLE_PX * 2);
        ctx.strokeRect(hx - TILT_HANDLE_PX, hy - TILT_HANDLE_PX, TILT_HANDLE_PX * 2, TILT_HANDLE_PX * 2);
        const rise = tiltAt(tilt.settings, handle.x, handle.y);
        const label = `${rise >= 0 ? '+' : ''}${rise.toFixed(TILT_DIGITS.mm)} mm`;
        ctx.font = '11px system-ui, sans-serif';
        // Toward the middle of the bed, so the label stays on the canvas at the bed's edge
        const leftward = handle.x > (tilt.bed.minX + tilt.bed.maxX) / 2;
        const labelW = ctx.measureText(label).width + 8;
        const labelX = leftward ? hx - TILT_HANDLE_PX - 6 - labelW : hx + TILT_HANDLE_PX + 6;
        ctx.fillStyle = 'rgba(18, 20, 23, 0.85)';
        ctx.fillRect(labelX, hy - 9, labelW, 18);
        ctx.fillStyle = TILT_COLOUR;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, labelX + 4, hy);
      }
      ctx.restore();
    }

    // Clipped to the mesh to match the 3D spot, which is drawn on the surface itself
    if (brush && brushPoint) {
      const [r, g, b] = BRUSH_TINT[brush.pull ? 'pull' : 'push'].map((c) => Math.round(c * 255));
      const cx = px(brushPoint.x);
      const cy = py(brushPoint.y);
      const radius = brush.settings.radius * layout.scale;
      const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
      for (let k = 0; k <= SPOT_GRADIENT_STOPS; k++) {
        const t = k / SPOT_GRADIENT_STOPS;
        const alpha = brushWeight(t * brush.settings.radius, brush.settings) * SPOT_OPACITY;
        gradient.addColorStop(t, `rgba(${r}, ${g}, ${b}, ${alpha})`);
      }
      ctx.save();
      ctx.beginPath();
      ctx.rect(
        px(surface.minX),
        py(surface.maxY),
        (surface.maxX - surface.minX) * layout.scale,
        (surface.maxY - surface.minY) * layout.scale,
      );
      ctx.clip();
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();
      const dashes = Math.max(8, Math.floor((2 * Math.PI * brush.settings.radius) / RIM_DASH_PERIOD_MM));
      const dash = (2 * Math.PI * radius) / (2 * dashes);
      ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${RIM_OPACITY})`;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([dash, dash]);
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(0, radius - 0.75), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    // Beside the extent's left and bottom edges, or along the plot area's once those are scrolled out of view
    const visible = visibleArea(extent, plot, view);
    const xLabelsY = Math.min(py(extent.minY), plot.top + plot.height) + AXIS_GAP_PX;
    const yLabelsX = Math.max(px(extent.minX), plot.left) - AXIS_GAP_PX;
    const fittedStep = Math.max(bed.maxX - bed.minX, bed.maxY - bed.minY) > 400 ? 100 : 50;
    const step = tickStep(fittedStep, clampView(extent, plot, view).zoom);
    const [fromX, toX] = [Math.max(bed.minX, visible.minX), Math.min(bed.maxX, visible.maxX)];
    const [fromY, toY] = [Math.max(bed.minY, visible.minY), Math.min(bed.maxY, visible.maxY)];
    ctx.fillStyle = '#b8bec8';
    ctx.font = '11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const x of ticks(fromX, toX, step)) ctx.fillText(String(x), px(x), xLabelsY);
    if (fromX < toX) ctx.fillText('X (mm)', px((fromX + toX) / 2), xLabelsY + 18);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const y of ticks(fromY, toY, step)) ctx.fillText(String(y), yLabelsX, py(y));
    if (fromY < toY) {
      ctx.save();
      ctx.translate(yLabelsX - 34, py((fromY + toY) / 2));
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.fillText('Y (mm)', 0, 0);
      ctx.restore();
    }
  });

  const toBed = (clientX: number, clientY: number): BrushPoint => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return bedPointAt(extent, layout, { x: clientX - rect.left, y: clientY - rect.top });
  };

  // Tracked on the window so a held stroke keeps following the pointer off the mesh and outside the canvas
  const hasBrush = Boolean(brush);
  const latestRef = useRef({ toBed, surface, brush, tilt, extent, plot });
  useEffect(() => {
    latestRef.current = { toBed, surface, brush, tilt, extent, plot };
  });

  // Added by hand because React's onWheel is passive, so it can't stop the page scrolling
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const { extent: area, plot: box } = latestRef.current;
      const rect = canvas.getBoundingClientRect();
      const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      const delta = event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? 1 : WHEEL_LINE_PX);
      const factor = Math.exp(-delta * WHEEL_ZOOM_RATE);
      setView((current) => zoomAt(area, box, current, point, factor));
    };
    canvas.addEventListener('wheel', wheel, { passive: false });
    return () => canvas.removeEventListener('wheel', wheel);
  }, []);
  useEffect(() => {
    if (!hasBrush) return;
    const update = (event: PointerEvent) => {
      const { toBed: locate, surface: area, brush: current } = latestRef.current;
      if (!current || !canvasRef.current) return;
      const over = event.target === canvasRef.current;
      const active = current.airbrush.active();
      const point = over || active ? locate(event.clientX, event.clientY) : null;
      const reaches = Boolean(point && over && brushReaches(point.x, point.y, area, current.settings));
      current.airbrush.hover(point);
      setBrushPoint(point && (reaches || active) ? point : null);
    };
    // The airbrush ends the stroke in its own pointerup handler, so re-check once that has run
    let recheck: ReturnType<typeof setTimeout> | undefined;
    const release = (event: PointerEvent) => {
      clearTimeout(recheck);
      recheck = setTimeout(() => update(event), 0);
    };
    window.addEventListener('pointermove', update);
    window.addEventListener('pointerup', release);
    return () => {
      window.removeEventListener('pointermove', update);
      window.removeEventListener('pointerup', release);
      clearTimeout(recheck);
      latestRef.current.brush?.airbrush.hover(null);
      setBrushPoint(null);
    };
  }, [hasBrush]);

  const tiltTargetUnder = (clientX: number, clientY: number): TiltTarget | null => {
    if (!tilt || !canvasRef.current) return null;
    const rect = canvasRef.current.getBoundingClientRect();
    const { line } = tilt.settings;
    const handle = tiltHandle(line, tilt.bed);
    return tiltTargetAt(
      { x: clientX - rect.left, y: clientY - rect.top },
      { x: px(line.x0), y: py(line.y0) },
      { x: px(line.x1), y: py(line.y1) },
      handle && { x: px(handle.x), y: py(handle.y) },
    );
  };

  // Dragging anywhere away from the line and its handles draws a new line, since 2D has no camera to move
  const startTiltDrag = (event: React.MouseEvent<HTMLCanvasElement>) => {
    if (!tilt) return;
    event.preventDefault();
    const target = tiltTargetUnder(event.clientX, event.clientY) ?? 'draw';
    const from = toBed(event.clientX, event.clientY);
    const startLine = tilt.settings.line;
    const handle = tiltHandle(startLine, tilt.bed);
    let rise = handle ? tiltAt(tilt.settings, handle.x, handle.y) : 0;
    let lastY = event.clientY;
    setTiltDragging(true);

    const move = (moved: PointerEvent) => {
      const { tilt: current, toBed: locate } = latestRef.current;
      if (!current) return;
      if (target === 'handle') {
        rise += (lastY - moved.clientY) * TILT_RISE_PER_PX * (moved.shiftKey ? TILT_FINE_FACTOR : 1);
        lastY = moved.clientY;
        current.onRise(rise);
        return;
      }
      const line = draggedLine(target, startLine, from, locate(moved.clientX, moved.clientY), current.area);
      if (lineLength(line) >= MIN_TILT_LINE_MM) current.onLine(line);
    };
    const release = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('blur', release);
      setTiltDragging(false);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', release);
    window.addEventListener('blur', release);
  };

  // The middle button always pans. The left and right buttons pan when no tool uses them, as they do in 3D
  const pansWith = (button: number) => button === 1 || (button === 0 && !tilt && !brush) || (button === 2 && !brush);

  const startPan = (event: React.MouseEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    let last = { x: event.clientX, y: event.clientY };
    setPanning(true);
    const move = (moved: PointerEvent) => {
      const [dx, dy] = [moved.clientX - last.x, moved.clientY - last.y];
      last = { x: moved.clientX, y: moved.clientY };
      const { extent: area, plot: box } = latestRef.current;
      setView((current) => panBy(area, box, current, dx, dy));
    };
    const release = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('blur', release);
      setPanning(false);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', release);
    window.addEventListener('blur', release);
  };

  const handleMove = (event: React.MouseEvent<HTMLCanvasElement>) => {
    if (tilt && !tiltDragging) setTiltHover(tiltTargetUnder(event.clientX, event.clientY));
    const { x, y } = toBed(event.clientX, event.clientY);
    const inside = x >= surface.minX && x <= surface.maxX && y >= surface.minY && y <= surface.maxY;
    if (!inside) {
      onHover(null);
      return;
    }
    const nearest = nearestGridPoint(surface, x, y);
    onHover({ x: nearest.x, y: nearest.y, z: nearest.z });
  };

  const handleDown = (event: React.MouseEvent<HTMLCanvasElement>) => {
    if (pansWith(event.button)) {
      startPan(event);
      return;
    }
    if (tilt && event.button === 0) {
      startTiltDrag(event);
      return;
    }
    if (!brush || (event.button !== 0 && event.button !== 2)) return;
    const point = toBed(event.clientX, event.clientY);
    if (!brushReaches(point.x, point.y, surface, brush.settings)) return;
    event.preventDefault();
    brush.airbrush.hover(point);
    brush.airbrush.press(event.button === 2, event.ctrlKey || event.metaKey);
  };

  return (
    <div ref={containerRef} className="heatmap">
      <canvas
        ref={canvasRef}
        style={{
          width: size.width,
          height: size.height,
          cursor: panning
            ? 'grabbing'
            : tilt
              ? tiltCursor(tiltHover, tiltDragging, true)
              : brush && brushPoint
                ? 'crosshair'
                : undefined,
        }}
        onMouseMove={handleMove}
        onMouseLeave={() => {
          onHover(null);
          if (brush && !brush.airbrush.active()) setBrushPoint(null);
        }}
        onMouseDown={handleDown}
        // The right button pans or brushes, so it never opens the browser's menu
        onContextMenu={(event) => event.preventDefault()}
      />
      <div className="heatmap-home">
        <HomeButton onClick={() => setView(FITTED_VIEW)} disabled={isFitted(extent, plot, view)} />
      </div>
    </div>
  );
}
