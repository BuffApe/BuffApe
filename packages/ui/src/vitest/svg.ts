/** Stand-in for react-native-svg in tests (by alias): plain DOM `svg` elements. */
import { createElement, type ReactNode } from 'react';

const element =
  (tag: string) =>
  ({
    children,
    accessible: _accessible,
    accessibilityLabel,
    style,
    ...props
  }: Record<string, unknown> & { children?: ReactNode }) =>
    createElement(
      tag,
      {
        ...props,
        ...(accessibilityLabel ? { 'aria-label': accessibilityLabel } : {}),
        ...(style ? { 'data-style': JSON.stringify(style) } : {}),
      },
      children,
    );

export default element('svg');
export const Svg = element('svg');
export const Path = element('path');
export const Circle = element('circle');
export const Rect = element('rect');
export const Line = element('line');
export const Polyline = element('polyline');
export const Polygon = element('polygon');
export const Ellipse = element('ellipse');
