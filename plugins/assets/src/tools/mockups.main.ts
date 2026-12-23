// Mockups, sandbox side: draws a device shell as native layers and puts the selected frame in its screen.
import { emit, placeOnPage, solidPaint } from '@ofp/sandbox';
import { hexToRgb } from '@ofp/shared';
import { deviceGeometry, fitCover, mockupName, screenSize, shellPalette, snapshotScale, type DeviceKind, type FitMode, type Part, type ShellPalette } from '../lib/devices';
import type { Radii } from '../lib/svg';
import { clampTilt, placeTilted, tiltedBounds } from '../lib/tilt';

export interface SourceInfo {
  ok: boolean;
  id: string;
  name: string;
  width: number;
  height: number;
  /** What to select instead, when ok is false. */
  reason: string;
}

export interface BuildParams {
  device: DeviceKind;
  /** Shell colour as hex. */
  shell: string;
  fit: FitMode;
  /** True: a live copy of the frame's layers. False: a PNG snapshot. */
  live: boolean;
  /** Backdrop colour as hex, or null for none. */
  backdrop: string | null;
  /** Degrees, -30 to 30. */
  tilt: number;
}

export interface BuildResult {
  id: string;
  name: string;
  width: number;
  height: number;
  /** Export scale of the snapshot, or 0 for a live copy. */
  snapshotScale: number;
}

/** Longest side, in px, of the small picture the panel shows inside the device. */
const THUMB_SIDE = 720;

type Source = FrameNode | ComponentNode | InstanceNode | GroupNode;

const SOURCE_TYPES = ['FRAME', 'COMPONENT', 'INSTANCE', 'GROUP'];
const WHITE = { r: 1, g: 1, b: 1 };

function readSource(): { node: Source | null; reason: string } {
  const selection = figma.currentPage.selection;
  if (selection.length === 0) return { node: null, reason: 'Select the frame to put in the device.' };
  if (selection.length > 1) return { node: null, reason: 'Select one frame at a time.' };
  const node = selection[0];
  if (SOURCE_TYPES.indexOf(node.type) === -1) return { node: null, reason: 'Select a frame, component, instance or group.' };
  if (node.width < 1 || node.height < 1) return { node: null, reason: 'That layer is too small to put in a device.' };
  return { node: node as Source, reason: '' };
}

function setRadii(node: RectangleNode | FrameNode, radii: Radii): void {
  node.topLeftRadius = radii[0];
  node.topRightRadius = radii[1];
  node.bottomRightRadius = radii[2];
  node.bottomLeftRadius = radii[3];
}

const SCALE: Constraints = { horizontal: 'SCALE', vertical: 'SCALE' };

function drawPart(parent: FrameNode, part: Part, palette: ShellPalette): void {
  const node = part.shape === 'ellipse' ? figma.createEllipse() : figma.createRectangle();
  parent.appendChild(node);
  node.name = part.name;
  node.x = part.x;
  node.y = part.y;
  node.resize(part.width, part.height);
  if (node.type === 'RECTANGLE') setRadii(node, part.radii);
  node.fills = [solidPaint(palette[part.role])];
  if (part.outline > 0) {
    node.strokes = [solidPaint(palette.line)];
    node.strokeWeight = part.outline;
    node.strokeAlign = 'INSIDE';
  }
  node.constraints = SCALE;
}

/** A copy of the source that can live inside the screen: an instance for a component, a clone for everything else. */
function liveCopy(source: Source): SceneNode {
  return source.type === 'COMPONENT' ? source.createInstance() : source.clone();
}

export const mockupsHandlers = {
  /** What is selected, so the panel can preview the right proportions. */
  'mockups.source': (): SourceInfo => {
    const { node, reason } = readSource();
    if (!node) return { ok: false, id: '', name: '', width: 0, height: 0, reason };
    return { ok: true, id: node.id, name: node.name, width: Math.round(node.width), height: Math.round(node.height), reason: '' };
  },

  /** A small PNG of the selected frame for the panel's preview, or null when there is nothing to draw. Changes nothing. */
  'mockups.thumb': async (): Promise<{ id: string; bytes: Uint8Array } | null> => {
    const { node } = readSource();
    if (!node) return null;
    const value = Math.min(1, THUMB_SIDE / Math.max(node.width, node.height));
    try {
      return { id: node.id, bytes: await node.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value }, useAbsoluteBounds: true }) };
    } catch (_err) {
      // Figma cannot export an empty or fully hidden layer. The panel then shows the device with an empty screen.
      return null;
    }
  },

  'mockups.build': async (p: BuildParams): Promise<BuildResult> => {
    const { node: source, reason } = readSource();
    if (!source) throw new Error(reason);
    const tilt = clampTilt(p.tilt);

    // A snapshot shows the layer as it renders, so it is measured by its box on the page. A live copy is laid in unrotated.
    const box = p.live ? null : source.absoluteBoundingBox;
    const content = box ? { width: box.width, height: box.height } : { width: source.width, height: source.height };
    const screenBox = screenSize(p.device, content.width, content.height, p.fit);
    const geometry = deviceGeometry(p.device, screenBox.width, screenBox.height);
    const palette = shellPalette(p.shell);
    const fit = fitCover(content, geometry.screen);

    const device = figma.createFrame();
    device.name = 'Device';
    device.fills = [];
    device.clipsContent = false;
    device.resize(geometry.width, geometry.height);
    for (const part of geometry.parts) drawPart(device, part, palette);

    const screen = figma.createFrame();
    device.appendChild(screen);
    screen.name = 'Screen';
    screen.x = geometry.screen.x;
    screen.y = geometry.screen.y;
    screen.resize(geometry.screen.width, geometry.screen.height);
    setRadii(screen, geometry.screen.radii);
    screen.fills = [solidPaint(WHITE)];
    screen.clipsContent = true;
    screen.constraints = SCALE;
    emit('mockups.progress', { value: 0.25 });

    let exportScale = 0;
    try {
      if (p.live) {
        const copy = liveCopy(source);
        screen.appendChild(copy);
        copy.locked = false;
        if ('rescale' in copy && Math.abs(fit.scale - 1) > 0.0001) copy.rescale(Math.max(0.01, fit.scale));
        copy.relativeTransform = [[1, 0, fit.x], [0, 1, fit.y]];
      } else {
        exportScale = snapshotScale(content.width, content.height);
        const bytes = await source.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value: exportScale }, useAbsoluteBounds: true });
        emit('mockups.progress', { value: 0.8 });
        const image = figma.createImage(bytes);
        const shot = figma.createRectangle();
        screen.appendChild(shot);
        shot.name = 'Snapshot';
        shot.x = fit.x;
        shot.y = fit.y;
        shot.resize(fit.width, fit.height);
        shot.fills = [{ type: 'IMAGE', imageHash: image.hash, scaleMode: 'FILL' }];
        shot.constraints = SCALE;
      }
    } catch (err) {
      device.remove();
      throw new Error(p.live ? 'Figma could not copy that frame into the device.' : `Figma could not take a snapshot of that frame. ${err instanceof Error ? err.message : ''}`.trim());
    }

    // The outer frame holds the backdrop and gives the tilted device a plain, upright bounding box.
    const backdrop = p.backdrop ? hexToRgb(p.backdrop) : null;
    const bounds = tiltedBounds(geometry.width, geometry.height, tilt);
    const pad = backdrop ? Math.round(Math.max(bounds.width, bounds.height) * 0.1) : 0;
    const root = figma.createFrame();
    root.name = mockupName(p.device, source.name);
    root.fills = backdrop ? [solidPaint(backdrop)] : [];
    root.clipsContent = !!backdrop;
    root.resize(Math.ceil(bounds.width) + pad * 2, Math.ceil(bounds.height) + pad * 2);
    root.appendChild(device);
    device.relativeTransform = placeTilted(geometry.width, geometry.height, tilt, pad, pad);

    placeOnPage(root);
    figma.currentPage.selection = [root];
    figma.commitUndo();
    emit('mockups.progress', { value: 1 });
    return { id: root.id, name: root.name, width: Math.round(root.width), height: Math.round(root.height), snapshotScale: exportScale };
  },
};
