import { useT } from '@buffcore/i18n/react';
import { captionText } from '../../../components/styles.ts';
import { TextField } from '../../../components/TextField.tsx';
import type { PrototypeComment } from '../../app/prototype.ts';
import { row } from './parts.tsx';

type Area = PrototypeComment['area'];

export function AreaSummary({ area }: { area: Area }) {
  const t = useT();
  const whole = area.x === 0 && area.y === 0 && area.w === 100 && area.h === 100;
  return (
    <p style={{ ...captionText, margin: 0 }}>
      {t(whole ? 'studio.drawn.areaWhole' : 'studio.drawn.areaDrawn')}
    </p>
  );
}

export function AreaFields({ area, onChange }: { area: Area; onChange: (area: Area) => void }) {
  const t = useT();
  return (
    <div style={row}>
      {(['x', 'y', 'w', 'h'] as const).map((key) => (
        <TextField
          key={key}
          label={t(`studio.loop.proto.area.${key}`)}
          type="number"
          min={0}
          max={100}
          value={String(area[key])}
          onChange={(value) =>
            onChange({ ...area, [key]: Math.min(100, Math.max(0, Number(value) || 0)) })
          }
        />
      ))}
    </div>
  );
}
